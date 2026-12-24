import { randomUUID } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { IdentityRepository, PrismaService } from '@hub/database';
import { describeDb, newTestPrisma } from '../../../libs/database/test/support/test-db';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthRateLimiter, RateLimitRedis } from '../src/modules/auth/rate-limit';
import { loadAuthConfig } from '../src/modules/auth/auth-config';
import { GoogleOAuthService } from '../src/modules/auth/google-oauth.service';
import { GithubOAuthService } from '../src/modules/auth/github-oauth.service';

/**
 * ADR-289 trên Postgres THẬT, hai transaction CHẠY ĐỒNG THỜI: thăng cấp admin không để lọt phiên của lượt refresh hay
 * đăng nhập Google/GitHub đang dở.
 */
describeDb('ADR-289 thăng cấp admin đua với tạo phiên (Postgres)', () => {
  const owner = newTestPrisma('owner');
  const app = newTestPrisma('app');
  const watcher = newTestPrisma('owner');
  const svc = new PrismaService();
  const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });
  const noRedis: RateLimitRedis = { eval: async (s: string) => (s.includes('INCR') ? [1, 60] : [0, -2]) };
  const run = randomUUID().slice(0, 8);
  const ids: string[] = [];
  const ctx = { ip: '10.1.1.2', userAgent: 'jest' };
  const mail = { send: async () => undefined } as any;

  const gate = () => {
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    return { open, wait };
  };
  const makeUser = async (k: string) => {
    const email = `adr289-${k}-${run}@t.vn`;
    const id = (await owner.user.create({ data: { email, name: k, passwordHash: 'x', emailVerifiedAt: new Date() } })).id;
    ids.push(id);
    return { id, email };
  };
  const live = (userId: string) => owner.authSession.count({ where: { userId, revokedAt: null } });
  /** Chờ tới khi có phiên DB đang đợi khoá (bên kia đã thật sự chạy vào chỗ tranh chấp) hoặc `done` đã xong. */
  const untilBlockedOr = async (done: () => boolean) => {
    for (let i = 0; i < 100 && !done(); i++) {
      const [{ n }] = await watcher.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND (query ILIKE '%users%' OR query ILIKE '%auth_sessions%')`;
      if (n > 0) return;
      await new Promise((r) => setTimeout(r, 50));
    }
  };

  afterAll(async () => {
    await owner.authAudit.deleteMany({ where: { userId: { in: ids } } });
    await owner.user.deleteMany({ where: { id: { in: ids } } }); // CASCADE sessions
    await Promise.all([owner.$disconnect(), app.$disconnect(), watcher.$disconnect(), svc.$disconnect()]);
  });

  it('refresh đang dở (phiên mới đã chèn, CHƯA commit) lúc thăng cấp -> phiên mới vẫn bị thu hồi', async () => {
    const u = await makeUser('refresh');
    const inserted = gate();
    const release = gate();
    let pause = false;
    const store: any = {
      $transaction: (fn: any) => svc.$transaction(fn),
      identity: (tx?: any) => {
        const repo = svc.identity(tx);
        const rotate = repo.markRotated.bind(repo);
        repo.markRotated = (async (...a: Parameters<typeof rotate>) => {
          if (pause) {
            inserted.open();
            await release.wait;
          }
          return rotate(...a);
        }) as any;
        return repo;
      },
    };
    const auth = new AuthService(store, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    pause = true;
    const refreshing = auth.refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx);
    await inserted.wait;
    let done = false;
    const promoting = new IdentityRepository(app).promoteOperator(u.email).finally(() => (done = true));
    await untilBlockedOr(() => done);
    release.open();
    await refreshing;
    expect(await promoting).toBe('promoted');
    expect(await owner.authSession.count({ where: { userId: u.id } })).toBe(2);
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it('refresh tới SAU khi thăng cấp đã cập nhật user (chưa commit) -> chờ rồi bị từ chối, không sinh phiên mới', async () => {
    const u = await makeUser('late');
    const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    const promoted = gate();
    const release = gate();
    const holding = app.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).promoteOperator(u.email);
        promoted.open();
        await release.wait;
      },
      { timeout: 20_000 },
    );
    await promoted.wait;
    let done = false;
    const refreshing = auth
      .refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx)
      .then(() => 'ok', (e) => e.getStatus())
      .finally(() => (done = true));
    await untilBlockedOr(() => done);
    release.open();
    await holding;
    expect(await refreshing).toBe(401);
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it.each(['google', 'github'] as const)('đăng nhập %s đã qua bước kiểm isOperator khi thăng cấp chưa commit -> không có phiên, trả lỗi operator_*_forbidden', async (provider) => {
    const u = await makeUser(provider);
    const sub = `sub-289-${run}`;
    const ghId = `289${Math.floor(Math.random() * 1e9)}`;
    await owner.user.update({ where: { id: u.id }, data: provider === 'google' ? { googleSub: sub } : { githubId: ghId } });
    const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    const oauth: any =
      provider === 'google'
        ? new GoogleOAuthService(auth, svc, cfg, { jwksUrl: 'http://x' } as any, mail)
        : new GithubOAuthService(auth, svc, cfg, {} as any, mail);
    const profile = provider === 'google' ? { sub, email: u.email, name: 'x', emailVerified: true } : { id: ghId, email: u.email, name: 'x' };
    const promoted = gate();
    const release = gate();
    const holding = app.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).promoteOperator(u.email);
        promoted.open();
        await release.wait;
      },
      { timeout: 20_000 },
    );
    await promoted.wait;
    let done = false;
    const signing: Promise<any> = (provider === 'google' ? oauth.match(profile, undefined, ctx, true) : oauth.match(profile, ctx, true)).finally(() => (done = true));
    await untilBlockedOr(() => done);
    release.open();
    await holding;
    const r = await signing;
    expect(r.redirect).toContain(`operator_${provider}_forbidden`);
    expect(r.session).toBeUndefined();
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it('ensureOperator (OPERATOR_EMAIL) thăng cấp user có sẵn -> thu hồi phiên; chạy lại không thu hồi', async () => {
    const u = await makeUser('seed');
    const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    await auth.issueSession(u.id, null, null, ctx);
    const idn = new IdentityRepository(app);
    const data = { email: u.email, name: 'Operator', passwordHash: 'khac' };
    expect(await idn.ensureOperator(data)).toMatchObject({ isOperator: true, passwordHash: 'x' });
    expect(await owner.authSession.findFirst({ where: { userId: u.id } })).toMatchObject({ revokeReason: 'operator_promoted', revokedAt: expect.any(Date) });
    await auth.issueSession(u.id, null, null, ctx);
    await idn.ensureOperator(data);
    expect(await idn.promoteOperator(u.email)).toBe('already');
    expect(await live(u.id)).toBe(1);
  });
});
