import { createHash, randomUUID } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { IdentityRepository, PrismaService } from '@hub/database';
import { backendPid, describeDb, newTestPrisma, untilBlockedBy } from '../../../libs/database/test/support/test-db';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthRateLimiter, RateLimitRedis } from '../src/modules/auth/rate-limit';
import { loadAuthConfig } from '../src/modules/auth/auth-config';
import { GoogleOAuthService } from '../src/modules/auth/google-oauth.service';
import { GithubOAuthService } from '../src/modules/auth/github-oauth.service';
import { PersonalTokensController } from '../src/modules/console/personal-tokens.controller';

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

  const token = (userId: string) =>
    owner.personalAccessToken.create({ data: { userId, name: 't', tokenPrefix: 'whp_test', tokenHash: createHash('sha256').update(randomUUID()).digest('hex'), access: 'full' } });
  const liveTokens = (userId: string) => owner.personalAccessToken.count({ where: { userId, revokedAt: null } });

  afterAll(async () => {
    await owner.authAudit.deleteMany({ where: { userId: { in: ids } } });
    await owner.user.deleteMany({ where: { id: { in: ids } } }); // CASCADE sessions
    await Promise.all([owner.$disconnect(), app.$disconnect(), watcher.$disconnect(), svc.$disconnect()]);
  });

  it('refresh đang dở (phiên mới đã chèn, CHƯA commit) lúc thăng cấp -> phiên mới vẫn bị thu hồi', async () => {
    const u = await makeUser('refresh');
    let insertedBy!: (pid: number) => void;
    /** Xong khi lượt refresh đã chèn phiên mới (chưa commit); giá trị = PID transaction đang giữ khoá dòng user. */
    const inserted = new Promise<number>((r) => (insertedBy = r));
    const release = gate();
    let pause = false;
    const store: any = {
      $transaction: (fn: any) => svc.$transaction(fn),
      identity: (tx?: any) => {
        const repo = svc.identity(tx);
        const rotate = repo.markRotated.bind(repo);
        repo.markRotated = (async (...a: Parameters<typeof rotate>) => {
          if (pause) {
            insertedBy(await backendPid(tx));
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
    const holder = await inserted;
    let done = false;
    const promoting = new IdentityRepository(app).promoteOperator(u.email).finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    release.open();
    await refreshing;
    expect(await promoting).toBe('promoted');
    expect(blocked).toBe(true); // lượt thăng cấp PHẢI đã đứng chờ đúng transaction refresh, không thì chưa kiểm gì
    expect(await owner.authSession.count({ where: { userId: u.id } })).toBe(2);
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it('refresh tới SAU khi thăng cấp đã cập nhật user (chưa commit) -> chờ rồi bị từ chối, không sinh phiên mới', async () => {
    const u = await makeUser('late');
    const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    let promotedBy!: (pid: number) => void;
    const promoted = new Promise<number>((r) => (promotedBy = r));
    const release = gate();
    const holding = app.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).promoteOperator(u.email);
        promotedBy(await backendPid(tx));
        await release.wait;
      },
      { timeout: 20_000 },
    );
    const holder = await promoted;
    let done = false;
    const refreshing = auth
      .refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx)
      .then(() => 'ok', (e) => e.getStatus())
      .finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    release.open();
    await holding;
    expect(await refreshing).toBe(401);
    expect(blocked).toBe(true);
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
    let promotedBy!: (pid: number) => void;
    const promoted = new Promise<number>((r) => (promotedBy = r));
    const release = gate();
    const holding = app.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).promoteOperator(u.email);
        promotedBy(await backendPid(tx));
        await release.wait;
      },
      { timeout: 20_000 },
    );
    const holder = await promoted;
    let done = false;
    const signing: Promise<any> = (provider === 'google' ? oauth.match(profile, undefined, ctx, true) : oauth.match(profile, ctx, true)).finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    release.open();
    await holding;
    const r = await signing;
    expect(blocked).toBe(true);
    expect(r.redirect).toContain(`operator_${provider}_forbidden`);
    expect(r.session).toBeUndefined();
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it.each(['promoteOperator', 'ensureOperator'] as const)('ADR-308: %s thu hồi mọi token cá nhân của người được thăng cấp, không đụng người khác; chạy lại không thu hồi', async (how) => {
    const u = await makeUser(`tok-${how}`.toLowerCase());
    const other = await makeUser(`other-${how}`.toLowerCase());
    await token(u.id);
    await token(u.id);
    await token(other.id);
    const idn = new IdentityRepository(app);
    const promote = () => (how === 'promoteOperator' ? idn.promoteOperator(u.email) : idn.ensureOperator({ email: u.email, name: 'Operator', passwordHash: 'khac' }));
    await promote();
    expect(await liveTokens(u.id)).toBe(0);
    expect(await liveTokens(other.id)).toBe(1);
    await token(u.id); // token tạo SAU khi đã là admin (phiên đăng nhập bằng mật khẩu): lượt khởi động sau không đụng
    await promote();
    expect(await liveTokens(u.id)).toBe(1);
  });

  it('ADR-308: tạo token đang dở lúc thăng cấp chưa commit -> chờ rồi 401, không token nào sống sót', async () => {
    const u = await makeUser('tokrace');
    const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    const sessionId = (await owner.authSession.findFirstOrThrow({ where: { userId: u.id } })).id;
    expect(s1.refreshToken).toBeTruthy();
    let promotedBy!: (pid: number) => void;
    const promoted = new Promise<number>((r) => (promotedBy = r));
    const release = gate();
    const holding = app.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).promoteOperator(u.email);
        promotedBy(await backendPid(tx));
        await release.wait;
      },
      { timeout: 20_000 },
    );
    const holder = await promoted;
    let done = false;
    const creating = new PersonalTokensController(svc)
      .create({ principal: { sessionId }, headers: {}, socket: {} } as any, u.id, { name: 'x', access: 'full', expiresInDays: null })
      .then(() => 201, (e) => e.getStatus())
      .finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    release.open();
    await holding;
    expect(await creating).toBe(401);
    expect(blocked).toBe(true);
    expect(await liveTokens(u.id)).toBe(0);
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
