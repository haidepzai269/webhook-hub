import { createHash, randomUUID } from 'crypto';
import { HttpException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IdentityRepository, PrismaService } from '@hub/database';
import { backendPid, describeDb, newTestPrisma, untilBlockedBy } from '../../../libs/database/test/support/test-db';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthRateLimiter, RateLimitRedis } from '../src/modules/auth/rate-limit';
import { loadAuthConfig } from '../src/modules/auth/auth-config';
import { SessionGuard } from '../src/modules/auth/session.guard';
import { bcryptImpl } from '../src/modules/auth/password-hasher';

/**
 * ADR mật khẩu cũ (SPEC-auth §5.3) trên Postgres THẬT: đăng nhập / đổi mật khẩu đã so bcrypt NGOÀI transaction thì phải
 * kiểm lại dưới khoá dòng user; seed admin không giữ mật khẩu của người đăng ký chiếm trước email. Thứ tự hai lượt được
 * điều khiển bằng cổng/khoá, không bằng `sleep`.
 */
describeDb('Mật khẩu cũ đua với đổi mật khẩu; seed admin nhận lại tài khoản (Postgres)', () => {
  const owner = newTestPrisma('owner');
  const app = newTestPrisma('app');
  const watcher = newTestPrisma('owner');
  const svc = new PrismaService();
  const cfg = loadAuthConfig({ JWT_SECRET: 'j'.repeat(40), CSRF_SECRET: 'c'.repeat(40), SOCKET_TICKET_SECRET: 's'.repeat(40), OAUTH_COOKIE_SECRET: 'o'.repeat(40) });
  const noRedis: RateLimitRedis = { eval: async (s: string) => (s.includes('INCR') ? [1, 60] : [0, -2]) };
  const run = randomUUID().slice(0, 8);
  const ids: string[] = [];
  const projects: string[] = [];
  const ctx = { ip: '10.1.1.4', userAgent: 'jest' };
  const OLD = 'ca-phe-sua-da-2026';
  const NEW = 'tra-dao-cam-sa-2027';

  const realHash = bcryptImpl.hash;
  const realCompare = bcryptImpl.compare;
  /** bcrypt cost 4: test chỉ cần đúng/sai, không cần 250 ms mỗi lượt. */
  beforeAll(() => {
    bcryptImpl.hash = (p) => realHash(p, 4);
  });
  afterEach(() => {
    bcryptImpl.compare = realCompare;
    jest.restoreAllMocks();
  });
  afterAll(async () => {
    bcryptImpl.hash = realHash;
    await owner.authAudit.deleteMany({ where: { userId: { in: ids } } });
    await owner.emailToken.deleteMany({ where: { OR: [{ userId: { in: ids } }, { invitedBy: { in: ids } }] } });
    await owner.user.deleteMany({ where: { id: { in: ids } } });
    await owner.project.deleteMany({ where: { id: { in: projects } } });
    await Promise.all([owner.$disconnect(), app.$disconnect(), watcher.$disconnect(), svc.$disconnect()]);
  });

  const gate = <T = void>() => {
    let open!: (v: T) => void;
    const wait = new Promise<T>((r) => (open = r));
    return { open, wait };
  };
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  const makeUser = async (k: string, data: { verified?: boolean; password?: string } = {}) => {
    const email = `mkcu-${k}-${run}@t.vn`;
    const passwordHash = await realHash(data.password ?? OLD, 4);
    const id = (await owner.user.create({ data: { email, name: k, passwordHash, emailVerifiedAt: data.verified === false ? null : new Date() } })).id;
    ids.push(id);
    return { id, email, passwordHash };
  };
  const service = (store: any = svc, now?: () => Date) => {
    const limiter = new AuthRateLimiter(noRedis);
    return { auth: new AuthService(store, new JwtService({}), cfg, limiter, now), limiter };
  };
  const live = (userId: string) => owner.authSession.count({ where: { userId, revokedAt: null } });
  const me = (userId: string, sessionId: string) => ({ id: userId, sessionId }) as any;
  const outcome = (p: Promise<unknown>) =>
    p.then(
      () => 'ok',
      (e) => {
        if (e instanceof HttpException) return (e.getResponse() as { error: string }).error;
        throw e;
      },
    );
  const audits = async (userId: string) => (await owner.authAudit.findMany({ where: { userId } })).map((a) => a.action);
  const newResetToken = async (u: { id: string; email: string }) => {
    const token = randomUUID() + randomUUID().slice(0, 7);
    await owner.emailToken.create({ data: { purpose: 'reset_password', email: u.email, userId: u.id, tokenHash: sha(token), expiresAt: new Date(Date.now() + 3600_000) } });
    return token;
  };
  /** Lượt `verifyPassword` KẾ TIẾP so xong thì đứng lại tới khi `release` — đúng khe "đã so, chưa phát phiên / chưa ghi". */
  const pauseAfterCompare = () => {
    const compared = gate();
    const release = gate();
    let armed = true;
    bcryptImpl.compare = async (p, h) => {
      const ok = await realCompare(p, h);
      if (armed) {
        armed = false;
        compared.open();
        await release.wait;
      }
      return ok;
    };
    return { compared: compared.wait, release: () => release.open() };
  };

  it.each(['change', 'reset'] as const)('[AU:SP1] (phần a) đăng nhập mật khẩu CŨ đã so xong, %s mật khẩu commit xen giữa -> 401 như sai mật khẩu, không phiên', async (op) => {
    const u = await makeUser(`login-${op}`);
    const { auth, limiter } = service();
    const release = jest.spyOn(limiter, 'release');
    const mine = await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const login = auth.login({ email: u.email, password: OLD }, ctx);
    const result = outcome(login);
    await pause.compared;
    if (op === 'change') await auth.changePassword(me(u.id, mine.sessionId), { currentPassword: OLD, password: NEW }, ctx);
    else await auth.resetPassword({ token: await newResetToken(u), password: NEW }, ctx);
    pause.release();
    expect(await result).toBe('invalid_credentials');
    expect((await login.catch((e) => e)).getResponse()).toEqual((await auth.login({ email: u.email, password: 'sai-bet-2026-xx' }, ctx).catch((e) => e)).getResponse());
    expect(await live(u.id)).toBe(op === 'change' ? 1 : 0);
    expect(release).not.toHaveBeenCalled(); // tính là một lần sai cho bộ đếm theo email
    const log = await audits(u.id);
    expect(log.filter((a) => a === 'auth.login_failed')).toHaveLength(2);
    expect(log).not.toContain('auth.login_succeeded');
  }, 30_000);

  it('[AU:SP1] (phần b) đổi mật khẩu CHƯA commit (đang giữ khoá dòng) lúc đăng nhập mật khẩu cũ -> chờ rồi 401', async () => {
    const u = await makeUser('login-locked');
    const { auth } = service();
    const updated = gate<number>();
    const release = gate();
    const holding = app.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).updatePassword(u.id, await realHash(NEW, 4), new Date());
        await new IdentityRepository(tx).revokeUserSessions(u.id, 'password_changed', new Date());
        updated.open(await backendPid(tx));
        await release.wait;
      },
      { timeout: 20_000 },
    );
    const holder = await updated.wait;
    let done = false;
    const result = outcome(auth.login({ email: u.email, password: OLD }, ctx)).finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    release.open();
    await holding;
    expect(blocked).toBe(true);
    expect(await result).toBe('invalid_credentials');
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it('[AU:SP1] (phần c) luật chưa-xác-minh đúng cả với trạng thái đọc DƯỚI khoá; lượt đúng thì trả suất rate limit', async () => {
    const u = await makeUser('login-unverified');
    const { auth, limiter } = service();
    const release = jest.spyOn(limiter, 'release');
    expect(await outcome(auth.login({ email: u.email, password: OLD }, ctx))).toBe('ok');
    expect(release).toHaveBeenCalledTimes(1);
    const pause = pauseAfterCompare();
    const result = outcome(auth.login({ email: u.email, password: OLD }, ctx));
    await pause.compared;
    await owner.user.update({ where: { id: u.id }, data: { emailVerifiedAt: null } });
    pause.release();
    expect(await result).toBe('invalid_credentials');
    expect(await live(u.id)).toBe(1);
    expect(release).toHaveBeenCalledTimes(1);
    expect(await audits(u.id)).toContain('auth.login_unverified');
  }, 30_000);

  it('[AU:SP2] (phần a) đổi mật khẩu bằng mật khẩu cũ đã so xong, reset commit xen giữa -> không ghi đè, phiên không sống lại', async () => {
    const u = await makeUser('change-reset');
    const { auth } = service();
    const s = await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const result = outcome(auth.changePassword(me(u.id, s.sessionId), { currentPassword: OLD, password: 'cua-ke-gian-2027-x' }, ctx));
    await pause.compared;
    await auth.resetPassword({ token: await newResetToken(u), password: NEW }, ctx);
    const afterReset = (await owner.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash;
    pause.release();
    expect(await result).toBe('session_expired');
    expect((await owner.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash).toBe(afterReset);
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  it('[AU:SP2] (phần b) phiên đang gọi bị thu hồi giữa chừng (logoutAll) -> 401 session_expired, mật khẩu giữ nguyên', async () => {
    const u = await makeUser('change-logout');
    const { auth } = service();
    const s = await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const result = outcome(auth.changePassword(me(u.id, s.sessionId), { currentPassword: OLD, password: NEW }, ctx));
    await pause.compared;
    await auth.logoutAll(me(u.id, s.sessionId), ctx);
    pause.release();
    expect(await result).toBe('session_expired');
    expect((await owner.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash).toBe(u.passwordHash);
  }, 30_000);

  it('[AU:SP2] (phần c) hai lượt đổi mật khẩu cùng phiên, lượt chậm cầm mật khẩu đã cũ -> 401 invalid_credentials; lượt thắng giữ phiên, thiết bị khác bị đăng xuất', async () => {
    const u = await makeUser('change-twice');
    const { auth } = service();
    const s = await auth.issueSession(u.id, null, null, ctx);
    await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const slow = outcome(auth.changePassword(me(u.id, s.sessionId), { currentPassword: OLD, password: 'cua-ke-gian-2027-x' }, ctx));
    await pause.compared;
    await auth.changePassword(me(u.id, s.sessionId), { currentPassword: OLD, password: NEW }, ctx);
    pause.release();
    expect(await slow).toBe('invalid_credentials');
    expect(await live(u.id)).toBe(1);
    expect((await owner.authSession.findUniqueOrThrow({ where: { id: s.sessionId } })).revokedAt).toBeNull();
    expect(await outcome(auth.login({ email: u.email, password: NEW }, ctx))).toBe('ok');
  }, 30_000);

  it('[AU:SP2] (phần d) pool MỘT kết nối: đăng nhập và đổi mật khẩu không tự kẹt', async () => {
    const u = await makeUser('pool1');
    const before = process.env.DATABASE_URL!;
    process.env.DATABASE_URL = `${before}${before.includes('?') ? '&' : '?'}connection_limit=1&pool_timeout=3`;
    const one = new PrismaService();
    process.env.DATABASE_URL = before;
    try {
      const { auth } = service(one);
      const { session } = await auth.login({ email: u.email, password: OLD }, ctx);
      await auth.changePassword(me(u.id, session.sessionId), { currentPassword: OLD, password: NEW }, ctx);
      expect(await outcome(auth.login({ email: u.email, password: OLD }, ctx))).toBe('invalid_credentials');
      expect(await live(u.id)).toBe(1);
    } finally {
      await one.$disconnect();
    }
  }, 30_000);

  it('[AU:SP3] nhiều lượt: đăng nhập mật khẩu cũ chạy cùng đổi mật khẩu -> chỉ còn phiên của máy đổi', async () => {
    const u = await makeUser('loop');
    const { auth } = service();
    const rounds = Number(process.env.SESSION_RACE_ROUNDS || 120);
    let survived = 0;
    let loggedIn = 0;
    for (let i = 0; i < rounds; i++) {
      const [from, to] = i % 2 ? [NEW, OLD] : [OLD, NEW];
      const s = await auth.issueSession(u.id, null, null, ctx);
      // Lệch pha: so mật khẩu của lượt đăng nhập chậm thêm 0..11 ms để lượt đổi commit vào nhiều điểm khác nhau.
      let first = true;
      bcryptImpl.compare = async (p, h) => {
        const slow = first;
        first = false;
        const ok = await realCompare(p, h);
        if (slow) await new Promise((r) => setTimeout(r, i % 12));
        return ok;
      };
      const login = outcome(auth.login({ email: u.email, password: from }, ctx));
      const change = auth.changePassword(me(u.id, s.sessionId), { currentPassword: from, password: to }, ctx);
      const [result] = await Promise.all([login, change]);
      if (result === 'ok') loggedIn++;
      if ((await live(u.id)) !== 1) survived++;
      await owner.authSession.updateMany({ where: { userId: u.id }, data: { revokedAt: new Date() } });
    }
    process.stdout.write(`vòng đua mật khẩu cũ: ${rounds} lượt, đăng nhập thành công ${loggedIn}, còn phiên lọt ở ${survived} lượt\n`);
    expect(survived).toBe(0);
  }, 180_000);

  it('[AU:SP2] (phần e) transaction reset đang GIỮ khoá (chưa commit) lúc đổi mật khẩu -> chờ rồi 401, không ghi đè mật khẩu mới', async () => {
    const u = await makeUser('change-locked');
    const { auth } = service();
    const s = await auth.issueSession(u.id, null, null, ctx);
    const updated = gate<number>();
    const release = gate();
    const resetHash = await realHash(NEW, 4);
    const holding = app.$transaction(
      async (tx) => {
        const idn = new IdentityRepository(tx);
        await idn.updatePassword(u.id, resetHash, new Date());
        await idn.revokeUserSessions(u.id, 'password_reset', new Date());
        updated.open(await backendPid(tx));
        await release.wait;
      },
      { timeout: 20_000 },
    );
    const holder = await updated.wait;
    let done = false;
    const result = outcome(auth.changePassword(me(u.id, s.sessionId), { currentPassword: OLD, password: 'cua-ke-gian-2027-x' }, ctx)).finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    release.open();
    await holding;
    expect(blocked).toBe(true);
    expect(await result).toBe('session_expired');
    expect((await owner.user.findUniqueOrThrow({ where: { id: u.id } })).passwordHash).toBe(resetHash);
    expect(await live(u.id)).toBe(0);
  }, 30_000);

  // ------------------------------------------------------------------ máy đổi mật khẩu giữ đăng nhập

  const refreshOf = (auth: AuthService, s: { refreshToken: string; csrfToken: string }) => auth.refresh(s.refreshToken, s.csrfToken, s.csrfToken, ctx);

  it('[AU:SP5] (phần a) máy đổi tự refresh giữa lúc so và lúc ghi -> token MỚI vẫn dùng được, socket của phiên gọi + dòng kế nhiệm còn, máy khác bị đăng xuất', async () => {
    const u = await makeUser('keep-refresh');
    const { auth } = service();
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    const other = await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const change = outcome(auth.changePassword(me(u.id, s1.sessionId), { currentPassword: OLD, password: NEW }, ctx));
    await pause.compared;
    const s2 = await refreshOf(auth, s1);
    pause.release();
    expect(await change).toBe('ok');
    const { live: sockets } = await new IdentityRepository(app).socketAccess([s1.sessionId, s2.sessionId, other.sessionId], [], new Date());
    expect([...sockets.keys()].sort()).toEqual([s1.sessionId, s2.sessionId].sort());
    expect(await outcome(refreshOf(auth, s2))).toBe('ok');
    expect(await outcome(refreshOf(auth, other))).toBe('session_expired');
  }, 30_000);

  it('[AU:SP5] (phần b) nhiều lượt Promise.all đổi mật khẩu + refresh của cùng máy -> lượt nào cũng còn đăng nhập', async () => {
    const u = await makeUser('keep-loop');
    const { auth } = service();
    const rounds = Number(process.env.SESSION_RACE_ROUNDS || 60);
    let loggedOut = 0;
    let othersLeft = 0;
    for (let i = 0; i < rounds; i++) {
      const [from, to] = i % 2 ? [NEW, OLD] : [OLD, NEW];
      const s1 = await auth.issueSession(u.id, null, null, ctx);
      const other = await auth.issueSession(u.id, null, null, ctx);
      const later = new Promise<void>((r) => setTimeout(r, i % 12));
      const [, s2] = await Promise.all([
        auth.changePassword(me(u.id, s1.sessionId), { currentPassword: from, password: to }, ctx),
        later.then(() => refreshOf(auth, s1)),
      ]);
      if ((await outcome(refreshOf(auth, s2))) !== 'ok') loggedOut++;
      if ((await outcome(refreshOf(auth, other))) === 'ok') othersLeft++;
      await owner.authSession.updateMany({ where: { userId: u.id }, data: { revokedAt: new Date() } });
    }
    process.stdout.write(`vòng đổi mật khẩu + refresh: ${rounds} lượt, máy đổi bị đăng xuất ${loggedOut}, máy khác còn ${othersLeft}\n`);
    expect({ loggedOut, othersLeft }).toEqual({ loggedOut: 0, othersLeft: 0 });
  }, 180_000);

  it('[AU:SP5] (phần c) phiên gọi đã bị NGƯỜI KHÁC xoay từ lâu (token bị trộm, access cũ còn hạn) -> phiên kia bị thu hồi', async () => {
    const u = await makeUser('keep-stolen');
    const { auth } = service();
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    const stolen = await refreshOf(auth, s1);
    await owner.authSession.update({ where: { id: s1.sessionId }, data: { rotatedAt: new Date(Date.now() - 60_000) } });
    await auth.changePassword(me(u.id, s1.sessionId), { currentPassword: OLD, password: NEW }, ctx);
    expect(await outcome(refreshOf(auth, stolen))).toBe('session_expired');
  }, 30_000);

  it('[AU:SP5] (phần d) mốc lấy TRƯỚC bcrypt: máy đổi tự refresh rồi bcrypt / chờ khoá kéo quá 5 giây -> token mới vẫn dùng được', async () => {
    const u = await makeUser('keep-slow');
    const clock = { skewMs: 0 };
    const { auth } = service(svc, () => new Date(Date.now() + clock.skewMs));
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const change = outcome(auth.changePassword(me(u.id, s1.sessionId), { currentPassword: OLD, password: NEW }, ctx));
    await pause.compared;
    const s2 = await refreshOf(auth, s1);
    clock.skewMs = 60_000;
    pause.release();
    expect(await change).toBe('ok');
    expect(await outcome(refreshOf(auth, s2))).toBe('ok');
  }, 30_000);

  it.each([
    ['sát dưới', 4_999, 'ok'],
    ['sát trên', 5_001, 'session_expired'],
  ] as const)('[AU:SP5] (phần e) ngưỡng 5 giây, %s: phiên gọi đã xoay %d ms trước request -> dòng mới: %s', async (_ten, ago, expected) => {
    const u = await makeUser(`keep-edge-${ago}`);
    const at = Date.now(); // đồng hồ đứng yên: khoảng cách tới mốc request chính xác từng ms
    const { auth } = service(svc, () => new Date(at));
    const s1 = await auth.issueSession(u.id, null, null, ctx);
    const s2 = await refreshOf(auth, s1);
    await owner.authSession.update({ where: { id: s1.sessionId }, data: { rotatedAt: new Date(at - ago) } });
    await auth.changePassword(me(u.id, s1.sessionId), { currentPassword: OLD, password: NEW }, ctx);
    expect(await outcome(refreshOf(auth, s2))).toBe(expected);
  }, 30_000);

  // ------------------------------------------------------------------ chỉ phiên gọi + dòng kế nhiệm, KHÔNG dòng tổ tiên

  const guard = new SessionGuard(svc, new JwtService({}), cfg);
  /** Đường thật của một request API: cookie access -> SessionGuard. */
  const api = (s: { accessToken: string }) =>
    outcome(guard.canActivate({ switchToHttp: () => ({ getRequest: () => ({ method: 'GET', headers: {}, cookies: { '__Host-hub_at': s.accessToken } }) }) } as never));
  const socketsOf = async (...s: { sessionId: string }[]) => [...(await new IdentityRepository(app).socketAccess(s.map((x) => x.sessionId), [], new Date())).live.keys()].sort();
  const idsOf = (...s: { sessionId: string }[]) => s.map((x) => x.sessionId).sort();

  it('[AU:SP7] (phần a) máy đã refresh từ trước rồi đổi mật khẩu -> access token của dòng tổ tiên bị từ chối; gửi lại refresh token đó bị chặn mà máy đang đổi không bị đăng xuất', async () => {
    const u = await makeUser('ancestor');
    const { auth } = service();
    const s0 = await auth.issueSession(u.id, null, null, ctx);
    const s1 = await refreshOf(auth, s0);
    expect(await api(s0)).toBe('ok');
    await auth.changePassword(me(u.id, s1.sessionId), { currentPassword: OLD, password: NEW }, ctx);
    expect(await api(s0)).toBe('session_expired');
    expect(await api(s1)).toBe('ok');
    expect(await socketsOf(s0, s1)).toEqual(idsOf(s1));
    const s2 = await refreshOf(auth, s1);
    // Dòng đã THU HỒI bị chặn trước nhánh phát hiện dùng lại: không thu hồi family, không audit reuse.
    await owner.authSession.update({ where: { id: s0.sessionId }, data: { rotatedAt: new Date(Date.now() - 60_000) } });
    expect(await outcome(refreshOf(auth, s0))).toBe('session_expired');
    expect(await audits(u.id)).not.toContain('session.reuse_detected');
    expect(await outcome(refreshOf(auth, s2))).toBe('ok');
  }, 30_000);

  it('[AU:SP7] (phần b) máy đổi refresh HAI lần trong lúc đổi -> cả chuỗi kế nhiệm còn, token cuối vẫn refresh được', async () => {
    const u = await makeUser('two-hops');
    const { auth } = service();
    const s0 = await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const change = outcome(auth.changePassword(me(u.id, s0.sessionId), { currentPassword: OLD, password: NEW }, ctx));
    await pause.compared;
    const s1 = await refreshOf(auth, s0);
    const s2 = await refreshOf(auth, s1);
    pause.release();
    expect(await change).toBe('ok');
    expect(await socketsOf(s0, s1, s2)).toEqual(idsOf(s0, s1, s2));
    expect(await api(s2)).toBe('ok');
    expect(await outcome(refreshOf(auth, s2))).toBe('ok');
  }, 30_000);

  it('[AU:SP7] (phần c) tổ tiên + refresh đồng thời + máy khác: chỉ phiên gọi và dòng kế nhiệm còn sống', async () => {
    const u = await makeUser('mixed');
    const { auth } = service();
    const a0 = await auth.issueSession(u.id, null, null, ctx);
    const a1 = await refreshOf(auth, a0);
    const a2 = await refreshOf(auth, a1);
    const other = await auth.issueSession(u.id, null, null, ctx);
    const pause = pauseAfterCompare();
    const change = outcome(auth.changePassword(me(u.id, a2.sessionId), { currentPassword: OLD, password: NEW }, ctx));
    await pause.compared;
    const a3 = await refreshOf(auth, a2);
    pause.release();
    expect(await change).toBe('ok');
    expect(await socketsOf(a0, a1, a2, a3, other)).toEqual(idsOf(a2, a3));
    expect([await api(a0), await api(a1), await api(a2), await api(a3), await api(other)]).toEqual(['session_expired', 'session_expired', 'ok', 'ok', 'session_expired']);
    expect(await outcome(refreshOf(auth, a3))).toBe('ok');
    expect(await outcome(refreshOf(auth, other))).toBe('session_expired');
  }, 30_000);

  it('[AU:SP7] (phần d) chuỗi replacedById hỏng (vòng lặp, trỏ sang máy khác) -> vẫn xong, không giữ dòng ngoài family', async () => {
    const u = await makeUser('broken-chain');
    const { auth } = service();
    const s0 = await auth.issueSession(u.id, null, null, ctx);
    const s1 = await refreshOf(auth, s0);
    const other = await auth.issueSession(u.id, null, null, ctx);
    await owner.authSession.update({ where: { id: s1.sessionId }, data: { replacedById: s0.sessionId } });
    await auth.changePassword(me(u.id, s0.sessionId), { currentPassword: OLD, password: NEW }, ctx);
    expect(await socketsOf(s0, s1, other)).toEqual(idsOf(s0, s1));
    await owner.authSession.update({ where: { id: s1.sessionId }, data: { replacedById: other.sessionId } });
    const third = await auth.issueSession(u.id, null, null, ctx);
    await owner.authSession.update({ where: { id: s1.sessionId }, data: { replacedById: third.sessionId } });
    await auth.changePassword(me(u.id, s1.sessionId), { currentPassword: NEW, password: OLD }, ctx);
    expect(await socketsOf(s0, s1, third)).toEqual(idsOf(s1));
  }, 30_000);

  // ------------------------------------------------------------------ lỗi hạ tầng không tính là lần sai

  /** Redis chết -> limiter đếm THẬT trong bộ nhớ (noRedis ở trên luôn trả 1). */
  const countingService = () => {
    let failTx = false;
    let failRead = false;
    const store: any = {
      $transaction: (fn: any) => (failTx ? Promise.reject(new Error('db-down')) : svc.$transaction(fn)),
      identity: (tx?: any) => {
        const repo = svc.identity(tx);
        if (failRead) repo.findUserByEmail = (() => Promise.reject(new Error('db-down'))) as any;
        return repo;
      },
    };
    const down: RateLimitRedis = { eval: async () => Promise.reject(new Error('redis-down')) };
    const auth = new AuthService(store, new JwtService({}), cfg, new AuthRateLimiter(down));
    const fail = (stage: 'read' | 'compare' | 'issue') => {
      failRead = stage === 'read';
      failTx = stage === 'issue';
      if (stage === 'compare') bcryptImpl.compare = async () => Promise.reject(new Error('db-down'));
    };
    const heal = () => {
      failRead = failTx = false;
      bcryptImpl.compare = realCompare;
    };
    return { auth, fail, heal };
  };

  it.each(['read', 'compare', 'issue'] as const)('[AU:SP6] (phần a) lỗi hạ tầng ở bước %s không ăn hạn mức: sau 6 lỗi, mật khẩu đúng vẫn đăng nhập được', async (stage) => {
    const u = await makeUser(`limit-${stage}`);
    const { auth, fail, heal } = countingService();
    fail(stage);
    for (let i = 0; i < 6; i++) await expect(auth.login({ email: u.email, password: OLD }, ctx)).rejects.toThrow('db-down');
    heal();
    expect(await outcome(auth.login({ email: u.email, password: OLD }, ctx))).toBe('ok');
  }, 30_000);

  it('[AU:SP6] (phần b) sai mật khẩu vẫn bị đếm: lần thứ sáu bị chặn', async () => {
    const u = await makeUser('limit-wrong');
    const { auth } = countingService();
    for (let i = 0; i < 5; i++) expect(await outcome(auth.login({ email: u.email, password: 'sai-bet-2026-xx' }, ctx))).toBe('invalid_credentials');
    expect(await outcome(auth.login({ email: u.email, password: OLD }, ctx))).toBe('too_many_attempts');
  }, 30_000);

  // ------------------------------------------------------------------ seed admin (OPERATOR_EMAIL)

  /** Người đăng ký chiếm trước email admin: chưa xác minh, kèm mọi thứ họ có thể để lại. */
  const squat = async (k: string) => {
    const u = await makeUser(k, { verified: false, password: 'cua-ke-chiem-2026' });
    await owner.user.update({ where: { id: u.id }, data: { googleSub: `sub-${k}-${run}`, githubId: `gh-${k}-${run}` } });
    const pid = randomUUID();
    projects.push(pid);
    await owner.project.create({ data: { id: pid, slug: `mkcu-${k}-${run}`, name: 'Squat', environment: 'test' } });
    await owner.projectMember.create({ data: { tenantId: pid, userId: u.id, role: 'owner' } });
    await owner.apiKey.create({ data: { tenantId: pid, serviceName: 'k', keyPrefix: 'hk_test_x', keyHash: sha(`${k}-${run}`), scopes: ['read:events'] } });
    await new AuthService(svc, new JwtService({}), cfg, new AuthRateLimiter(noRedis)).issueSession(u.id, null, null, ctx);
    await owner.emailToken.create({ data: { purpose: 'invite', email: `x-${k}@t.vn`, tenantId: pid, role: 'viewer', invitedBy: u.id, tokenHash: sha(`i-${k}-${run}`), expiresAt: new Date(Date.now() + 3600_000) } });
    await owner.emailToken.create({ data: { purpose: 'verify_email', email: u.email, userId: u.id, tokenHash: sha(`v-${k}-${run}`), expiresAt: new Date(Date.now() + 3600_000) } });
    return { ...u, pid };
  };
  const seedData = async (email: string) => ({ email, name: 'Operator', passwordHash: await realHash(NEW, 4) });

  it('[AU:SP4] (phần a) seed gặp email admin bị đăng ký trước, CHƯA xác minh -> đặt mật khẩu env, xoá mọi thứ người trước để lại', async () => {
    const u = await squat('claim');
    await new IdentityRepository(app).ensureOperator(await seedData(u.email));
    const { auth } = service();
    expect(await outcome(auth.login({ email: u.email, password: 'cua-ke-chiem-2026' }, ctx))).toBe('invalid_credentials');
    expect(await live(u.id)).toBe(0);
    expect(await outcome(auth.login({ email: u.email, password: NEW }, ctx))).toBe('ok');
    expect(await owner.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ isOperator: true, name: 'Operator', githubId: null, googleSub: null, emailVerifiedAt: expect.any(Date) });
    expect(await owner.emailToken.count({ where: { usedAt: null, OR: [{ invitedBy: u.id }, { email: u.email }] } })).toBe(0);
    expect(await owner.apiKey.count({ where: { tenantId: u.pid, revokedAt: null } })).toBe(0);
    expect(await audits(u.id)).toContain('user.account_claimed');
  }, 30_000);

  it('[AU:SP4] (phần b) chạy lại seed và hai seed song song: không ghi đè mật khẩu admin đã đổi, không thu hồi phiên', async () => {
    const u = await squat('parallel');
    const idn = new IdentityRepository(app);
    const data = await seedData(u.email);
    await Promise.all([idn.ensureOperator(data), new IdentityRepository(app).ensureOperator(data)]);
    expect((await audits(u.id)).filter((a) => a === 'user.account_claimed')).toHaveLength(1);
    const { auth } = service();
    const { session } = await auth.login({ email: u.email, password: NEW }, ctx);
    await auth.changePassword(me(u.id, session.sessionId), { currentPassword: NEW, password: OLD }, ctx);
    await idn.ensureOperator(data);
    expect(await live(u.id)).toBe(1);
    expect(await outcome(auth.login({ email: u.email, password: OLD }, ctx))).toBe('ok');
  }, 30_000);

  it('[AU:SP4] (phần c) chủ hộp thư xác minh đúng lúc seed (chưa commit) -> seed chờ, giữ mật khẩu của họ, chỉ thăng cấp', async () => {
    const u = await squat('verify');
    const mine = await realHash(OLD, 4);
    const updated = gate<number>();
    const release = gate();
    const holding = app.$transaction(
      async (tx) => {
        await new IdentityRepository(tx).claimAccount(u.id, u.email, mine, 'Chủ thật', 'email_claimed', new Date());
        updated.open(await backendPid(tx));
        await release.wait;
      },
      { timeout: 20_000 },
    );
    const holder = await updated.wait;
    let done = false;
    const seeding = new IdentityRepository(app).ensureOperator(await seedData(u.email)).finally(() => (done = true));
    const blocked = await untilBlockedBy(watcher, holder, () => done);
    release.open();
    await holding;
    expect(blocked).toBe(true);
    expect(await seeding).toMatchObject({ isOperator: true, passwordHash: mine, name: 'Chủ thật' });
  }, 30_000);

  it('[AU:SP4] (phần d) người khác đăng ký email đó xen giữa lúc seed thấy "chưa có" và lúc tạo -> seed không chết, nhận lại tài khoản', async () => {
    const u = await squat('p2002');
    let missed = false;
    const racing = app.$extends({
      query: {
        user: {
          async findUnique({ args, query }) {
            if (!missed) {
              missed = true;
              return null;
            }
            return query(args);
          },
        },
      },
    });
    const data = await seedData(u.email);
    const r = await new IdentityRepository(racing as any).ensureOperator(data);
    expect(r).toMatchObject({ id: u.id, isOperator: true, passwordHash: data.passwordHash });
  }, 30_000);
});
