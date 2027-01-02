import { randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IdentityRepository, PrismaService } from '@hub/database';
import { backendPid, describeDb, newTestPrisma, untilBlockedBy } from '../../../libs/database/test/support/test-db';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthRateLimiter, RateLimitRedis } from '../src/modules/auth/rate-limit';
import { loadAuthConfig } from '../src/modules/auth/auth-config';
import { hashPassword } from '../src/modules/auth/password-hasher';

/**
 * ADR-0298 trên Postgres THẬT: thu hồi phiên (đăng xuất mọi thiết bị, đăng xuất, thu hồi thiết bị, phát hiện dùng lại)
 * không để lọt phiên của lượt refresh đang dở. Thứ tự hai transaction được điều khiển bằng khoá, không bằng `sleep`.
 */
describeDb('ADR-0298 thu hồi phiên đua với refresh (Postgres)', () => {
  const owner = newTestPrisma('owner');
  const watcher = newTestPrisma('owner');
  const svc = new PrismaService();
  const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });
  const noRedis: RateLimitRedis = { eval: async (s: string) => (s.includes('INCR') ? [1, 60] : [0, -2]) };
  const run = randomUUID().slice(0, 8);
  const ids: string[] = [];
  const ctx = { ip: '10.1.1.3', userAgent: 'jest' };
  const password = 'ca-phe-sua-da-2026';

  const gate = () => {
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    return { open, wait };
  };
  const makeUser = async (k: string) => {
    const email = `adr298-${k}-${run}@t.vn`;
    const passwordHash = await hashPassword(password);
    const id = (await owner.user.create({ data: { email, name: k, passwordHash, emailVerifiedAt: new Date() } })).id;
    ids.push(id);
    return { id, email };
  };
  const live = (userId: string) => owner.authSession.count({ where: { userId, revokedAt: null } });
  const status = (p: Promise<unknown>) =>
    p.then(
      () => 200,
      (e) => {
        if (e instanceof HttpException) return e.getStatus();
        throw e;
      },
    );

  /** AuthService mà lượt refresh kế tiếp (sau `arm`) dừng lại khi đã chèn phiên mới nhưng CHƯA commit. */
  const pausable = () => {
    let insertedBy!: (pid: number) => void;
    /** Xong khi lượt refresh đã chèn phiên mới (chưa commit); giá trị = PID transaction đang giữ khoá dòng user. */
    const inserted = new Promise<number>((r) => (insertedBy = r));
    const release = gate();
    let armed = false;
    const store: any = {
      $transaction: (fn: any) => svc.$transaction(fn, { timeout: 20_000 }),
      identity: (tx?: any) => {
        const repo = svc.identity(tx);
        const rotate = repo.markRotated.bind(repo);
        repo.markRotated = (async (...a: Parameters<typeof rotate>) => {
          if (armed) {
            armed = false;
            insertedBy(await backendPid(tx));
            await release.wait;
          }
          return rotate(...a);
        }) as any;
        return repo;
      },
    };
    const clock = { skewMs: 0 };
    const auth = new AuthService(store, new JwtService({}), cfg, new AuthRateLimiter(noRedis), () => new Date(Date.now() + clock.skewMs));
    return { auth, inserted, release, clock, arm: () => (armed = true) };
  };

  afterAll(async () => {
    await owner.authAudit.deleteMany({ where: { userId: { in: ids } } });
    await owner.user.deleteMany({ where: { id: { in: ids } } }); // CASCADE sessions
    await Promise.all([owner.$disconnect(), watcher.$disconnect(), svc.$disconnect()]);
  });

  it.each(['logoutAll', 'logout', 'revokeSession'] as const)('refresh đang dở (CHƯA commit) lúc %s -> phiên mới vẫn bị thu hồi, token không dùng được', async (op) => {
    const u = await makeUser(op);
    const p = pausable();
    const s1 = await p.auth.issueSession(u.id, null, null, ctx);
    p.arm();
    const refreshing = p.auth.refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx);
    const holder = await p.inserted;
    let done = false;
    const me = { id: u.id, sessionId: s1.sessionId } as any;
    const revoking = (op === 'logoutAll' ? p.auth.logoutAll(me, ctx) : op === 'logout' ? p.auth.logout(me, ctx) : p.auth.revokeSession(me, s1.sessionId, ctx)).finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    p.release.open();
    const s2 = await refreshing;
    await revoking;
    expect(blocked).toBe(true); // lượt thu hồi PHẢI đã đứng chờ đúng transaction refresh, không thì chưa kiểm gì
    expect(await owner.authSession.count({ where: { userId: u.id } })).toBe(2);
    expect(await live(u.id)).toBe(0);
    expect(await status(p.auth.refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx))).toBe(401);
    expect(await status(p.auth.refresh(s2.refreshToken, s2.csrfToken, s2.csrfToken, ctx))).toBe(401);
  }, 30_000);

  it('token cũ bị dùng lại trong lúc refresh của token mới đang dở -> cả family bị thu hồi, kể cả phiên vừa chèn', async () => {
    const u = await makeUser('reuse');
    const p = pausable();
    const s1 = await p.auth.issueSession(u.id, null, null, ctx);
    const s2 = await p.auth.refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx);
    p.clock.skewMs = 60_000; // ngoài cửa sổ hai tab
    p.arm();
    const refreshing = p.auth.refresh(s2.refreshToken, s2.csrfToken, s2.csrfToken, ctx);
    const holder = await p.inserted;
    let done = false;
    const reusing = status(p.auth.refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx)).finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    p.release.open();
    await refreshing;
    expect(await reusing).toBe(401);
    expect(blocked).toBe(true);
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it('logoutAll xong: refresh token cũ bị từ chối, đăng nhập mới vẫn được', async () => {
    const u = await makeUser('after');
    const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    const login = () => auth.login({ email: u.email, password }, ctx).then((r) => r.session);
    const s1 = await login();
    await auth.logoutAll({ id: u.id, sessionId: s1.sessionId } as any, ctx);
    expect(await status(auth.refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx))).toBe(401);
    const s2 = await login();
    expect(await live(u.id)).toBe(1);
    expect(await status(auth.refresh(s2.refreshToken, s2.csrfToken, s2.csrfToken, ctx))).toBe(200);
  }, 30_000);

  it('pool MỘT kết nối (connection_limit=1 như deploy): thu hồi không tự kẹt, kể cả khi đua với refresh', async () => {
    const u = await makeUser('pool1');
    const before = process.env.DATABASE_URL!;
    process.env.DATABASE_URL = `${before}${before.includes('?') ? '&' : '?'}connection_limit=1&pool_timeout=3`;
    const one = new PrismaService();
    process.env.DATABASE_URL = before;
    try {
      const auth = new AuthService(one, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
      const s1 = await auth.issueSession(u.id, null, null, ctx);
      const me = { id: u.id, sessionId: s1.sessionId } as any;
      await Promise.all([status(auth.refresh(s1.refreshToken, s1.csrfToken, s1.csrfToken, ctx)), auth.logoutAll(me, ctx)]);
      expect(await live(u.id)).toBe(0);
      const s2 = await auth.issueSession(u.id, null, null, ctx);
      await auth.logout({ id: u.id, sessionId: s2.sessionId } as any, ctx);
      const s3 = await auth.issueSession(u.id, null, null, ctx);
      await auth.revokeSession({ id: u.id, sessionId: s3.sessionId } as any, s3.sessionId, ctx);
      expect(await live(u.id)).toBe(0);
      // Đường đã ở trong transaction: repo nhận `tx` không được mở transaction / xin kết nối thứ hai.
      await auth.issueSession(u.id, null, null, ctx);
      await one.$transaction((tx) => new IdentityRepository(tx).revokeUserSessions(u.id, 'password_changed', new Date()));
      expect(await live(u.id)).toBe(0);
    } finally {
      await one.$disconnect();
    }
  }, 30_000);

  it('vòng đua thật: refresh chạy cùng logoutAll nhiều lượt -> không phiên sống, không deadlock', async () => {
    const u = await makeUser('loop');
    const auth = new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis));
    const rounds = Number(process.env.SESSION_RACE_ROUNDS || 60);
    let survived = 0;
    let rotated = 0;
    for (let i = 0; i < rounds; i++) {
      const [a, b] = await Promise.all([auth.issueSession(u.id, null, null, ctx), auth.issueSession(u.id, null, null, ctx)]);
      const me = { id: u.id, sessionId: a.sessionId } as any;
      // Lệch pha 0..7 ms để logoutAll rơi vào nhiều điểm khác nhau của transaction refresh. `status` ném lỗi không phải HTTP (vd 40P01).
      const later = new Promise<void>((r) => setTimeout(r, i % 8)).then(() => auth.logoutAll(me, ctx));
      const [ra, rb] = await Promise.all([a, b].map((s) => status(auth.refresh(s.refreshToken, s.csrfToken, s.csrfToken, ctx))).concat(later.then(() => 0)));
      rotated += [ra, rb].filter((s) => s === 200).length;
      if ((await live(u.id)) > 0) {
        survived++;
        await owner.authSession.updateMany({ where: { userId: u.id }, data: { revokedAt: new Date() } });
      }
    }
    process.stdout.write(`vòng đua: ${rounds} lượt, refresh thành công ${rotated}, còn phiên sống ở ${survived} lượt\n`);
    expect(survived).toBe(0);
  }, 120_000);
});
