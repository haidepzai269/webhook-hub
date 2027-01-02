import { randomUUID } from 'crypto';
import { operatorEmailsFromEnv, promoteOperatorsFromEnv } from '../src/operator-emails';
import { IdentityRepository } from '../src/identity.repository';
import { describeDb, newTestPrisma } from './support/test-db';

/** Admin S2 (ADR-0276): OPERATOR_EMAILS chỉ thăng cấp user đủ điều kiện, không bao giờ giáng — chạy bằng role runtime. */
describeDb('[AD:S2-5] OPERATOR_EMAILS (Postgres)', () => {
  const owner = newTestPrisma('owner');
  const app = newTestPrisma('app');
  const run = randomUUID().slice(0, 8);
  const mail = (k: string) => `ope-${k}-${run}@t.vn`;
  const ids: string[] = [];
  const logs: string[] = [];
  const log = { info: (m: string) => void logs.push(m), warn: (m: string) => void logs.push(m) };
  const flags = async () =>
    Object.fromEntries((await owner.user.findMany({ where: { id: { in: ids } }, select: { email: true, isOperator: true } })).map((u) => [u.email, u.isOperator]));

  beforeAll(async () => {
    const make = async (k: string, over: Record<string, unknown> = {}) =>
      ids.push((await owner.user.create({ data: { email: mail(k), name: k, passwordHash: 'x', emailVerifiedAt: new Date(), ...over } })).id);
    await make('a');
    await make('b');
    await make('unverified', { emailVerifiedAt: null });
    await make('oauth', { passwordHash: null });
    await make('old', { isOperator: true });
  });

  afterAll(async () => {
    await owner.user.deleteMany({ where: { id: { in: ids } } });
    await Promise.all([owner.$disconnect(), app.$disconnect()]);
  });

  it('a, b được thăng cấp; chưa xác minh / chỉ OAuth / không tồn tại thì không, có log cảnh báo đã che email', async () => {
    const env = { OPERATOR_EMAILS: ` ${mail('a').toUpperCase()},${mail('b')},${mail('unverified')},${mail('oauth')},${mail('ghost')},rac,, ` };
    const count = await promoteOperatorsFromEnv(new IdentityRepository(app), env, log);
    expect(count).toEqual({ promoted: 2, already: 0, not_found: 1, unverified: 1, no_password: 1 });
    expect(await flags()).toEqual({ [mail('a')]: true, [mail('b')]: true, [mail('unverified')]: false, [mail('oauth')]: false, [mail('old')]: true });
    expect(logs.join('\n')).toContain('no_password');
    expect(logs.join('\n')).toContain('bỏ 1 mục không phải email');
    expect(logs.join('\n')).not.toContain(mail('oauth'));
  });

  it('ADR-289: thăng cấp THẬT thu hồi mọi phiên còn sống; lần khởi động sau (đã là admin) và user không đủ điều kiện thì không', async () => {
    const make = async (k: string, over: Record<string, unknown> = {}) => {
      const id = (await owner.user.create({ data: { email: mail(k), name: k, passwordHash: 'x', emailVerifiedAt: new Date(), ...over } })).id;
      ids.push(id);
      return id;
    };
    const session = async (userId: string, over: Record<string, unknown> = {}) =>
      (await owner.authSession.create({ data: { userId, familyId: randomUUID(), tokenHash: randomUUID().replace(/-/g, '').padEnd(64, '0'), idleExpiresAt: new Date(Date.now() + 3_600_000), absoluteExpiresAt: new Date(Date.now() + 7_200_000), ...over } })).id;
    const get = (id: string) => owner.authSession.findUniqueOrThrow({ where: { id }, select: { revokedAt: true, revokeReason: true } });

    const fresh = await make('fresh');
    const old = await make('already', { isOperator: true });
    const oauthOnly = await make('oauth2', { passwordHash: null });
    const [s1, s2, sOld, sOauth] = [await session(fresh), await session(fresh), await session(old), await session(oauthOnly)];
    const gone = new Date('2020-01-01T00:00:00Z');
    const sOut = await session(fresh, { revokedAt: gone, revokeReason: 'logout' });
    const env = { OPERATOR_EMAILS: `${mail('fresh')},${mail('already')},${mail('oauth2')}` };

    expect(await promoteOperatorsFromEnv(new IdentityRepository(app), env, log)).toMatchObject({ promoted: 1, already: 1, no_password: 1 });
    for (const s of [s1, s2]) expect(await get(s)).toEqual({ revokedAt: expect.any(Date), revokeReason: 'operator_promoted' });
    expect(await get(sOut)).toEqual({ revokedAt: gone, revokeReason: 'logout' });
    for (const s of [sOld, sOauth]) expect((await get(s)).revokedAt).toBeNull();

    // đăng nhập lại sau khi đã là admin rồi khởi động lại: phiên mới KHÔNG bị thu hồi
    const after = await session(fresh);
    expect(await promoteOperatorsFromEnv(new IdentityRepository(app), env, log)).toMatchObject({ promoted: 0, already: 2 });
    expect((await get(after)).revokedAt).toBeNull();
  });

  it('bỏ email khỏi danh sách (hoặc xoá biến) KHÔNG giáng cấp; chạy lại vô hại', async () => {
    await promoteOperatorsFromEnv(new IdentityRepository(app), { OPERATOR_EMAILS: mail('a') }, log);
    await promoteOperatorsFromEnv(new IdentityRepository(app), {}, log);
    expect(await flags()).toMatchObject({ [mail('a')]: true, [mail('b')]: true, [mail('old')]: true });
  });
});

describe('[AD:S2-6] operatorEmailsFromEnv', () => {
  it('cắt khoảng trắng, chữ thường, bỏ trùng và giá trị không phải email', () => {
    expect(operatorEmailsFromEnv({ OPERATOR_EMAILS: ' A@x.vn, a@x.vn ,b@x.vn,x,, ' })).toEqual(['a@x.vn', 'b@x.vn']);
    expect(operatorEmailsFromEnv({})).toEqual([]);
  });
});
