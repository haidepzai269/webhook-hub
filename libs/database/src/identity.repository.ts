import { Prisma, PrismaClient } from '@prisma/client';
import { DEFAULT_EMAIL_RULES } from '@hub/common';
import { TenantScopedRepository } from './tenant-scoped.repository';

type Db = PrismaClient | Prisma.TransactionClient;

export type MemberRole = 'owner' | 'developer' | 'viewer';
export type TokenPurpose = 'verify_email' | 'reset_password' | 'invite';

export interface EmailTokenRow {
  id: string;
  purpose: TokenPurpose;
  email: string;
  userId: string | null;
  tenantId: string | null;
  role: MemberRole | null;
  invitedBy: string | null;
  expiresAt: Date;
}

export interface MembershipView {
  projectId: string;
  slug: string;
  name: string;
  environment: 'test' | 'live';
  role: MemberRole;
}

export type UserLocaleCode = 'vi' | 'en';

export interface AlertPreferencesInput {
  emailEnabled?: boolean;
  emailRules?: string[];
  emailOnResolve?: boolean;
  mutedProjects?: string[];
}

export interface AlertEmailRecipient {
  userId: string;
  email: string;
  locale: UserLocaleCode;
  emailRules: string[];
  emailOnResolve: boolean;
  mutedProjects: string[];
}

export type PersonalTokenAccessCode = 'read' | 'full';

/** Cột được phép ra khỏi DB khi trả cho người dùng — KHÔNG có `tokenHash`. */
const PERSONAL_TOKEN_VIEW = {
  id: true,
  name: true,
  tokenPrefix: true,
  access: true,
  expiresAt: true,
  lastUsedAt: true,
  revokedAt: true,
  createdAt: true,
} satisfies Prisma.PersonalAccessTokenSelect;

export type PersonalTokenRow = Prisma.PersonalAccessTokenGetPayload<{ select: typeof PERSONAL_TOKEN_VIEW }>;

export interface SessionRow {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  rotatedAt: Date | null;
  revokedAt: Date | null;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

export type PromoteOperatorResult = 'promoted' | 'already' | 'not_found' | 'unverified' | 'no_password';

/**
 * SPEC-auth §5.1: chỗ DUY NHẤT chạm bảng danh tính (`users`, `project_members`, `auth_sessions`, `email_tokens`,
 * `auth_audit`, `personal_access_tokens`, và tạo `projects` cho người dùng). Các bảng này được tra TRƯỚC khi biết tenant nên không đi qua
 * `TenantScopedRepository`; mọi truy vấn có tên rõ ràng ở đây (gate BB-5 chặn `prisma.user.` … ở nơi khác).
 * Truyền `tx` để chạy trong transaction của người gọi.
 */
export class IdentityRepository {
  constructor(private readonly db: Db) {}

  /** Chạy trong MỘT transaction; `db` đã là transaction thì dùng luôn. */
  private atomically<T>(fn: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return '$transaction' in this.db ? (this.db as PrismaClient).$transaction(fn) : fn(this.db);
  }

  // ---------------------------------------------------------------- users

  findUserByEmail(email: string) {
    return this.db.user.findUnique({ where: { email } });
  }

  findUserById(id: string) {
    return this.db.user.findUnique({ where: { id } });
  }

  /**
   * Bloom filter email (ADR-180): đọc email theo lô, keyset trên khoá chính `id` (không OFFSET — lô sau không chậm dần).
   * Chỉ trả `id` + `email`, không kéo mật khẩu băm ra khỏi DB.
   */
  listUserEmailsAfter(afterId: string | null, take: number) {
    return this.db.user.findMany({
      where: afterId ? { id: { gt: afterId } } : {},
      orderBy: { id: 'asc' },
      take,
      select: { id: true, email: true },
    });
  }

  createUser(data: { email: string; name: string; passwordHash: string | null; emailVerifiedAt?: Date | null; isOperator?: boolean; githubId?: string | null; googleSub?: string | null }) {
    return this.db.user.create({ data });
  }

  // ---------------------------------------------------------------- GitHub (SPEC-auth §5.10, AU5) — githubId = id SỐ, không login

  findUserByGithubId(githubId: string) {
    return this.db.user.findUnique({ where: { githubId } });
  }

  /** Chỉ liên kết khi user CHƯA có githubId (không đè liên kết cũ). 1 = đã liên kết. */
  async linkGithub(userId: string, githubId: string): Promise<number> {
    const r = await this.db.user.updateMany({ where: { id: userId, githubId: null }, data: { githubId } });
    return r.count;
  }

  /** AU5b (ADR-127): định danh Google = `sub` (ổn định), không phải email. */
  findUserByGoogleSub(googleSub: string) {
    return this.db.user.findUnique({ where: { googleSub } });
  }

  /** Gắn `sub` CHỈ khi user chưa gắn Google nào (0 = đã gắn tài khoản Google khác -> google_account_mismatch). */
  async linkGoogle(userId: string, googleSub: string): Promise<number> {
    const r = await this.db.user.updateMany({ where: { id: userId, googleSub: null }, data: { googleSub } });
    return r.count;
  }

  /**
   * GO-1 (ADR-128): gỡ Google bằng MỘT câu UPDATE có điều kiện "còn cách đăng nhập khác SAU khi gỡ" (mật khẩu hoặc
   * GitHub). Hai lệnh gỡ song song: lệnh sau chờ khoá dòng rồi tính lại WHERE trên bản mới (READ COMMITTED) -> 0 dòng.
   */
  async unlinkGoogle(userId: string): Promise<number> {
    const r = await this.db.user.updateMany({
      where: { id: userId, googleSub: { not: null }, OR: [{ passwordHash: { not: null } }, { githubId: { not: null } }] },
      data: { googleSub: null },
    });
    return r.count;
  }

  /** GO-1 (ADR-128): như `unlinkGoogle` — chỉ gỡ khi còn mật khẩu hoặc Google, trong CÙNG câu UPDATE. */
  async unlinkGithub(userId: string): Promise<number> {
    const r = await this.db.user.updateMany({
      where: { id: userId, githubId: { not: null }, OR: [{ passwordHash: { not: null } }, { googleSub: { not: null } }] },
      data: { githubId: null },
    });
    return r.count;
  }

  /**
   * Seed (SPEC-auth §5.1): operator từ env. Tạo nếu chưa có. Đã có thì quyết DƯỚI khoá dòng user, trong một transaction:
   * - email CHƯA xác minh: chưa ai chứng minh sở hữu hộp thư, mật khẩu đang có là của "ai đó đã đăng ký" -> nhận lại tài
   *   khoản (`claimAccount`): mật khẩu từ env, xoá dấu vết người trước, rồi thăng cấp;
   * - đã xác minh: KHÔNG ghi đè mật khẩu (operator có thể đã đổi qua API — seed chạy mỗi lần khởi động), chỉ thăng cấp
   *   và thu hồi phiên + token cá nhân khi thăng cấp THẬT (ADR-289/308).
   */
  async ensureOperator(data: { email: string; name: string; passwordHash: string }, now = new Date()) {
    let existing = await this.db.user.findUnique({ where: { email: data.email } });
    if (!existing) {
      // `skipDuplicates`: seed song song / người khác vừa đăng ký email này -> không lỗi, đọc lại rồi xét như tài khoản có sẵn.
      await this.db.user.createMany({ data: [{ ...data, isOperator: true, emailVerifiedAt: now }], skipDuplicates: true });
      existing = await this.db.user.findUniqueOrThrow({ where: { email: data.email } });
    }
    if (existing.isOperator && existing.emailVerifiedAt) return existing;
    const { id } = existing;
    return this.atomically(async (db) => {
      const idn = new IdentityRepository(db);
      await idn.lockUserForRevocation(id);
      // Câu đọc RIÊNG sau khi có khoá: thấy việc xác minh / seed khác vừa commit.
      const current = await db.user.findUniqueOrThrow({ where: { id } });
      if (!current.emailVerifiedAt) {
        await idn.claimAccount(id, data.email, data.passwordHash, data.name, 'operator_claimed', now);
        await db.user.update({ where: { id }, data: { isOperator: true } });
        await idn.recordAuthAudit({ userId: id, action: 'user.account_claimed', meta: { via: 'seed' } });
      } else if (!current.isOperator) {
        await db.user.update({ where: { id }, data: { isOperator: true } });
        await idn.revokeCredentialsOnPromotion(id, now);
      }
      return db.user.findUniqueOrThrow({ where: { id } });
    });
  }

  /**
   * Admin S2 (ADR-0276): thăng cấp MỘT user có sẵn lên admin theo `OPERATOR_EMAILS`. Điều kiện nằm trong WHERE của
   * chính câu UPDATE (không đọc-rồi-ghi): email đã xác minh VÀ đã có `passwordHash`. Không tạo user, không giáng cấp.
   * ADR-289: CÙNG transaction, câu lệnh RIÊNG thu hồi mọi phiên. UPDATE giữ khoá dòng user tới COMMIT; mọi chỗ tạo phiên
   * lấy `FOR SHARE` dòng đó trước (`lockUserForSession`; tạo token cá nhân dùng `lockUserForShare`) nên hoặc đã commit (câu thu hồi, snapshot mới ở READ COMMITTED,
   * nhìn thấy) hoặc phải chờ rồi đọc `is_operator = true`. Một câu CTE KHÔNG đủ: snapshot của nó có trước lúc chờ khoá.
   */
  async promoteOperator(email: string, now = new Date()): Promise<PromoteOperatorResult> {
    const promoted = await this.atomically(async (db) => {
      const rows = await db.$queryRaw<{ id: string }[]>`
        UPDATE hub.users SET is_operator = true
        WHERE email = ${email} AND is_operator = false AND email_verified_at IS NOT NULL AND password_hash IS NOT NULL
        RETURNING id`;
      for (const { id } of rows) await new IdentityRepository(db).revokeCredentialsOnPromotion(id, now);
      return rows.length > 0;
    });
    if (promoted) return 'promoted';
    const user = await this.db.user.findUnique({ where: { email }, select: { isOperator: true, emailVerifiedAt: true } });
    if (!user) return 'not_found';
    if (user.isOperator) return 'already';
    return user.emailVerifiedAt ? 'no_password' : 'unverified';
  }

  /**
   * ADR-289 + ADR-308: mọi thứ phát ra TRƯỚC khi thành admin (phiên, token cá nhân) chết ngay. CHỈ gọi trong transaction,
   * SAU khi đã ghi dòng user (khoá) — câu thu hồi dùng snapshot mới nên thấy cả phiên/token vừa commit.
   */
  private async revokeCredentialsOnPromotion(userId: string, at: Date): Promise<void> {
    await this.revokeUserSessions(userId, 'operator_promoted', at);
    await this.revokeUserPersonalTokens(userId, at);
  }

  // ---------------------------------------------------------------- projects + membership

  isProjectSlugTaken(slug: string) {
    return this.db.project.findUnique({ where: { slug }, select: { id: true } }).then((p) => !!p);
  }

  createProject(data: { id: string; slug: string; name: string; environment: 'test' | 'live' }) {
    return this.db.project.create({ data });
  }

  /** Idempotent: đã là thành viên thì giữ nguyên role cũ (seed chạy lại vô hại). */
  ensureMembership(userId: string, projectId: string, role: MemberRole) {
    return this.db.projectMember.upsert({
      where: { tenantId_userId: { tenantId: projectId, userId } },
      update: {},
      create: { tenantId: projectId, userId, role },
    });
  }

  async listMemberships(userId: string): Promise<MembershipView[]> {
    const rows = await this.db.projectMember.findMany({
      where: { userId },
      include: { project: { select: { id: true, slug: true, name: true, environment: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ projectId: r.project.id, slug: r.project.slug, name: r.project.name, environment: r.project.environment, role: r.role }));
  }

  /**
   * R-3 (review AU, ADR-112): kiểm lại theo LÔ các socket đang mở — HAI truy vấn cho mọi socket của một instance.
   * Trả session còn sống (kèm userId, isOperator) và các cặp `userId:projectId` còn là thành viên.
   */
  async socketAccess(sessionIds: string[], pairs: { userId: string; projectId: string }[], now: Date) {
    const sessions = sessionIds.length
      ? await this.db.authSession.findMany({
          where: { id: { in: sessionIds }, revokedAt: null, idleExpiresAt: { gt: now }, absoluteExpiresAt: { gt: now } },
          select: { id: true, userId: true, user: { select: { isOperator: true } } },
        })
      : [];
    const members = pairs.length
      ? await this.db.projectMember.findMany({
          where: { OR: pairs.map((p) => ({ userId: p.userId, tenantId: p.projectId })) },
          select: { userId: true, tenantId: true, role: true },
        })
      : [];
    return {
      live: new Map(sessions.map((s) => [s.id, { userId: s.userId, isOperator: s.user.isOperator }])),
      members: new Set(members.map((m) => `${m.userId}:${m.tenantId}`)),
      // QT6 (E3): cặp còn là OWNER — R-3 cho socket rời room `project:<id>:owners` khi mất vai trò owner.
      owners: new Set(members.filter((m) => m.role === 'owner').map((m) => `${m.userId}:${m.tenantId}`)),
    };
  }

  /**
   * R-14 (ADR-118): đếm project user đang là owner, sau khi khoá theo user trong transaction hiện tại (advisory xact
   * lock) — hai request tạo project song song không vượt trần.
   */
  async lockAndCountOwnedProjects(userId: string): Promise<number> {
    await this.db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'project-create:' + userId}, 0))`;
    return this.db.projectMember.count({ where: { userId, role: 'owner' } });
  }

  /**
   * QT6 (§8, E3): owner của project cho email dung lượng — kèm email đã xác minh + công tắc tắt email 70/85
   * (`storage_warn_email`). Developer/viewer không bao giờ có ở đây.
   */
  async listProjectOwnersForStorageEmail(projectId: string): Promise<{ userId: string; emailVerified: boolean; storageWarnEmail: boolean }[]> {
    const rows = await this.db.projectMember.findMany({
      where: { tenantId: projectId, role: 'owner' },
      select: { userId: true, storageWarnEmail: true, user: { select: { emailVerifiedAt: true } } },
    });
    return rows.map((r) => ({ userId: r.userId, emailVerified: !!r.user.emailVerifiedAt, storageWarnEmail: r.storageWarnEmail }));
  }

  /** QT6/QT7: công tắc email dung lượng 70/85 của CHÍNH một thành viên (owner). Trả số dòng ghi (0 = không phải thành viên). */
  async setStorageWarnEmail(projectId: string, userId: string, on: boolean): Promise<number> {
    const r = await this.db.projectMember.updateMany({ where: { tenantId: projectId, userId }, data: { storageWarnEmail: on } });
    return r.count;
  }

  async findStorageWarnEmail(projectId: string, userId: string): Promise<boolean | null> {
    const m = await this.db.projectMember.findUnique({ where: { tenantId_userId: { tenantId: projectId, userId } }, select: { storageWarnEmail: true } });
    return m ? m.storageWarnEmail : null;
  }

  async findMembershipRole(userId: string, projectId: string): Promise<MemberRole | null> {
    const m = await this.db.projectMember.findUnique({ where: { tenantId_userId: { tenantId: projectId, userId } }, select: { role: true } });
    return m?.role ?? null;
  }

  // ---------------------------------------------------------------- thành viên + lời mời (SPEC-auth §5.11, AU4)

  /** Danh sách thành viên kèm email/tên — KHÔNG bao giờ trả hash mật khẩu hay githubId. */
  async listMembers(projectId: string) {
    const rows = await this.db.projectMember.findMany({
      where: { tenantId: projectId },
      include: { user: { select: { id: true, email: true, name: true, emailVerifiedAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ userId: r.user.id, email: r.user.email, name: r.user.name, emailVerified: !!r.user.emailVerifiedAt, role: r.role, createdAt: r.createdAt }));
  }

  /**
   * CHỈ gọi trong transaction: khoá MỌI dòng owner của project (`FOR UPDATE`) để hai thao tác đồng thời (hai owner
   * cùng hạ quyền nhau) không cùng thấy "còn owner khác" rồi để project mồ côi.
   */
  async lockOwners(projectId: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ userId: string }[]>`
      SELECT user_id AS "userId" FROM "hub"."project_members"
      WHERE tenant_id = ${projectId}::uuid AND role = 'owner'::"hub"."MemberRole" FOR UPDATE`;
    return rows.map((r) => r.userId);
  }

  async updateMemberRole(projectId: string, userId: string, role: MemberRole): Promise<number> {
    const r = await this.db.projectMember.updateMany({ where: { tenantId: projectId, userId }, data: { role } });
    return r.count;
  }

  async removeMember(projectId: string, userId: string): Promise<number> {
    const r = await this.db.projectMember.deleteMany({ where: { tenantId: projectId, userId } });
    return r.count;
  }

  /**
   * Lời mời còn chờ (chưa dùng, chưa hết hạn) của MỘT project. Không trả token/hash.
   * ADR-0277: kết quả này owner đọc được — người mời là admin KHÔNG phải thành viên -> `invitedBy = 'hub'` (DB giữ id
   * thật: lúc accept còn kiểm người mời còn quyền).
   */
  async listPendingInvites(projectId: string, at: Date) {
    const rows = await this.db.emailToken.findMany({
      where: { tenantId: projectId, purpose: 'invite', usedAt: null, expiresAt: { gt: at } },
      select: { id: true, email: true, role: true, invitedBy: true, expiresAt: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
    const ids = [...new Set(rows.flatMap((r) => (r.invitedBy ? [r.invitedBy] : [])))];
    if (ids.length === 0) return rows;
    const outside = await this.db.user.findMany({
      where: { id: { in: ids }, isOperator: true, memberships: { none: { tenantId: projectId } } },
      select: { id: true },
    });
    const hidden = new Set(outside.map((u) => u.id));
    return rows.map((r) => (r.invitedBy && hidden.has(r.invitedBy) ? { ...r, invitedBy: 'hub' } : r));
  }

  /** Mời lại cùng email vào CÙNG project: lời mời cũ chưa dùng bị vô hiệu (không đụng lời mời project khác). */
  async invalidateProjectInvites(projectId: string, email: string, at: Date): Promise<number> {
    const r = await this.db.emailToken.updateMany({ where: { tenantId: projectId, email, purpose: 'invite', usedAt: null }, data: { usedAt: at } });
    return r.count;
  }

  /** Thu hồi một lời mời CỦA project này (0 = không có / của project khác / đã dùng -> 404). */
  async revokeInvite(projectId: string, inviteId: string, at: Date): Promise<number> {
    const r = await this.db.emailToken.updateMany({ where: { id: inviteId, tenantId: projectId, purpose: 'invite', usedAt: null }, data: { usedAt: at } });
    return r.count;
  }

  /** Lời mời còn hiệu lực theo hash token — KHÔNG đốt (để kiểm email trước khi tiêu token, UA26). */
  peekInvite(tokenHash: string, at: Date) {
    return this.db.emailToken.findFirst({
      where: { tokenHash, purpose: 'invite', usedAt: null, expiresAt: { gt: at } },
      select: { id: true, email: true, tenantId: true, role: true, invitedBy: true },
    });
  }

  // ---------------------------------------------------------------- sessions (SPEC-auth §5.3)

  /**
   * ADR-289: CHỈ gọi trong transaction, TRƯỚC khi tạo / xoay phiên (và trước khi khoá dòng phiên — thứ tự khoá user ->
   * session, khớp thăng cấp admin và đổi mật khẩu). `FOR SHARE` chờ lượt đang sửa dòng user rồi đọc bản mới nhất.
   */
  async lockUserForSession(userId: string): Promise<{ isOperator: boolean; passwordHash: string | null; emailVerifiedAt: Date | null } | null> {
    const rows = await this.db.$queryRaw<{ isOperator: boolean; passwordHash: string | null; emailVerifiedAt: Date | null }[]>`
      SELECT is_operator AS "isOperator", password_hash AS "passwordHash", email_verified_at AS "emailVerifiedAt"
      FROM hub.users WHERE id = ${userId}::uuid FOR SHARE`;
    return rows[0] ?? null;
  }

  /**
   * ADR-0298: CHỈ gọi trong transaction, TRƯỚC mọi việc thu hồi phiên (và ở refresh, vì refresh có nhánh thu hồi cả
   * family). `FOR NO KEY UPDATE` chặn `FOR SHARE` ở trên: chờ mọi lượt tạo phiên đang dở COMMIT, rồi câu thu hồi (câu
   * lệnh RIÊNG, snapshot mới) mới nhìn thấy phiên của chúng. Không chặn `FOR KEY SHARE` của khoá ngoại.
   * Không nâng từ `FOR SHARE` lên khoá này trong cùng transaction: hai lượt cùng nâng là deadlock.
   */
  async lockUserForRevocation(userId: string): Promise<{ passwordHash: string | null } | null> {
    const rows = await this.db.$queryRaw<{ passwordHash: string | null }[]>`
      SELECT password_hash AS "passwordHash" FROM hub.users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
    return rows[0] ?? null;
  }

  /** Đọc KHÔNG khoá, chỉ để biết phải khoá user nào trước `lockSessionByTokenHash`. */
  findSessionUserId(tokenHash: string) {
    return this.db.authSession.findUnique({ where: { tokenHash }, select: { userId: true } });
  }

  createSession(data: {
    userId: string;
    familyId: string;
    tokenHash: string;
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
    userAgent?: string | null;
    ip?: string | null;
  }) {
    return this.db.authSession.create({ data });
  }

  /** CHỈ gọi trong transaction: khoá dòng theo hash refresh token (`SELECT … FOR UPDATE`). */
  async lockSessionByTokenHash(tokenHash: string): Promise<SessionRow | null> {
    const rows = await this.db.$queryRaw<SessionRow[]>`
      SELECT id, user_id AS "userId", family_id AS "familyId", token_hash AS "tokenHash",
             rotated_at AS "rotatedAt", revoked_at AS "revokedAt",
             idle_expires_at AS "idleExpiresAt", absolute_expires_at AS "absoluteExpiresAt"
      FROM "hub"."auth_sessions" WHERE token_hash = ${tokenHash} FOR UPDATE`;
    return rows[0] ?? null;
  }

  markRotated(id: string, replacedById: string, at: Date) {
    return this.db.authSession.update({ where: { id }, data: { rotatedAt: at, replacedById } });
  }

  async revokeFamily(familyId: string, reason: string, at: Date): Promise<number> {
    const r = await this.db.authSession.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: at, revokeReason: reason } });
    return r.count;
  }

  /**
   * Thu hồi "một thiết bị" = cả family của session `sessionId`, CHỈ khi session đó thuộc `userId`
   * (0 = không có / của người khác -> 404). Thu hồi cả family vì dòng đã xoay vòng vẫn mang access token còn hạn.
   */
  async revokeOwnFamily(userId: string, sessionId: string, reason: string, at: Date): Promise<number> {
    return this.atomically(async (db) => {
      const idn = new IdentityRepository(db);
      await idn.lockUserForRevocation(userId);
      const s = await db.authSession.findFirst({ where: { id: sessionId, userId }, select: { familyId: true } });
      return s ? idn.revokeFamily(s.familyId, reason, at) : 0;
    });
  }

  /**
   * `sessionId` cùng mọi dòng KẾ NHIỆM của nó (đi theo `replacedById`), KHÔNG gồm dòng tổ tiên. Một truy vấn; chỉ đi
   * trong đúng `userId` + `familyId`, dừng nếu gặp lại dòng đã qua. Gọi dưới khoá `lockUserForRevocation` để refresh
   * không nối thêm dòng giữa chừng.
   */
  async listSessionAndSuccessorIds(userId: string, familyId: string, sessionId: string): Promise<string[]> {
    const rows = await this.db.authSession.findMany({ where: { userId, familyId }, select: { id: true, replacedById: true } });
    const next = new Map(rows.map((r) => [r.id, r.replacedById]));
    const ids = new Set<string>();
    for (let id: string | null | undefined = sessionId; id && next.has(id) && !ids.has(id); id = next.get(id)) ids.add(id);
    return [...ids];
  }

  /** Thu hồi mọi session của user, trừ các dòng `keepIds` (đổi mật khẩu giữ máy đang đổi, xem `changePassword`). */
  async revokeUserSessions(userId: string, reason: string, at: Date, keepIds: string[] = []): Promise<number> {
    return this.atomically(async (db) => {
      await new IdentityRepository(db).lockUserForRevocation(userId);
      const r = await db.authSession.updateMany({
        where: { userId, revokedAt: null, ...(keepIds.length ? { id: { notIn: keepIds } } : {}) },
        data: { revokedAt: at, revokeReason: reason },
      });
      return r.count;
    });
  }

  /**
   * SessionGuard: MỘT truy vấn theo khoá chính — session còn sống (chưa thu hồi, chưa hết idle/absolute) kèm user.
   * Dòng đã `rotatedAt` vẫn sống cho tới khi access token của nó hết hạn (≤ 15 phút) — chỉ refresh token cũ bị cấm.
   */
  findLiveSessionWithUser(sessionId: string, now: Date) {
    return this.db.authSession.findFirst({
      where: { id: sessionId, revokedAt: null, idleExpiresAt: { gt: now }, absoluteExpiresAt: { gt: now } },
      include: { user: true },
    });
  }

  /** Thiết bị đang đăng nhập: mỗi family một dòng (dòng mới nhất chưa xoay vòng). */
  listLiveSessions(userId: string, now: Date) {
    return this.db.authSession.findMany({
      where: { userId, revokedAt: null, rotatedAt: null, idleExpiresAt: { gt: now }, absoluteExpiresAt: { gt: now } },
      select: { id: true, familyId: true, userAgent: true, ip: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  findSessionById(id: string) {
    return this.db.authSession.findUnique({ where: { id }, select: { id: true, userId: true, familyId: true, revokedAt: true } });
  }

  // ---------------------------------------------------------------- token cá nhân (SPEC-mcp-agent CAP-1)

  /**
   * CHỈ gọi trong transaction: khoá chia sẻ dòng user. Xung đột với mọi lệnh ghi dòng đó (đổi/đặt lại mật khẩu, "nhận lại
   * tài khoản") -> chờ tới khi họ COMMIT, câu lệnh SAU đó đọc được trạng thái đã thu hồi.
   */
  async lockUserForShare(userId: string): Promise<void> {
    await this.db.$queryRaw`SELECT id FROM "hub"."users" WHERE id = ${userId}::uuid FOR SHARE`;
  }

  /**
   * CHỈ gọi trong transaction: khoá theo user (advisory xact lock) rồi đếm token còn sống (chưa thu hồi, chưa hết
   * hạn) — hai request tạo song song không vượt trần.
   */
  async lockAndCountLivePersonalTokens(userId: string, now: Date): Promise<number> {
    await this.db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'personal-token:' + userId}, 0))`;
    return this.db.personalAccessToken.count({ where: { userId, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } });
  }

  createPersonalToken(data: {
    userId: string;
    name: string;
    tokenPrefix: string;
    tokenHash: string;
    access: PersonalTokenAccessCode;
    expiresAt: Date | null;
    createdAt: Date;
  }): Promise<PersonalTokenRow> {
    return this.db.personalAccessToken.create({ data, select: PERSONAL_TOKEN_VIEW });
  }

  /** Mọi token của một người (kể cả đã thu hồi / hết hạn), mới nhất trước. */
  listPersonalTokens(userId: string): Promise<PersonalTokenRow[]> {
    return this.db.personalAccessToken.findMany({ where: { userId }, select: PERSONAL_TOKEN_VIEW, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  }

  /** Thu hồi token CỦA `userId`; 0 = không có / của người khác / đã thu hồi (mốc cũ giữ nguyên). */
  async revokePersonalToken(userId: string, id: string, at: Date): Promise<number> {
    const r = await this.db.personalAccessToken.updateMany({ where: { id, userId, revokedAt: null }, data: { revokedAt: at } });
    return r.count;
  }

  findPersonalToken(userId: string, id: string): Promise<PersonalTokenRow | null> {
    return this.db.personalAccessToken.findFirst({ where: { id, userId }, select: PERSONAL_TOKEN_VIEW });
  }

  /** Xác thực Bearer: tra theo sha256 (unique index) kèm chủ token. */
  findPersonalTokenByHash(tokenHash: string) {
    return this.db.personalAccessToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        tokenHash: true,
        access: true,
        expiresAt: true,
        revokedAt: true,
        lastUsedAt: true,
        user: { select: { id: true, email: true, name: true, emailVerifiedAt: true } },
      },
    });
  }

  /** Điều kiện `staleBefore` để request song song không ghi chồng. */
  async touchPersonalTokenLastUsed(id: string, at: Date, staleBefore: Date): Promise<void> {
    await this.db.personalAccessToken.updateMany({ where: { id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: staleBefore } }] }, data: { lastUsedAt: at } });
  }

  async revokeUserPersonalTokens(userId: string, at: Date): Promise<number> {
    const r = await this.db.personalAccessToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: at } });
    return r.count;
  }

  // ---------------------------------------------------------------- mật khẩu + xác minh (SPEC-auth §5.2, AU2)

  /**
   * N-1 (review AU vòng 2, ADR-121): người chứng minh được hộp thư nhận tài khoản — xoá mọi thứ do người đặt mật khẩu
   * TRƯỚC đó để lại: token cá nhân, tên hiển thị, githubId, lời mời họ gửi còn chờ, mọi token email chờ, mọi phiên. Trả id các project
   * mà user là thành viên DUY NHẤT (người gọi thu hồi key của chúng — key do người nắm tài khoản trước đó tạo).
   */
  async resetClaimedAccount(userId: string, email: string, name: string, reason: string, at: Date): Promise<string[]> {
    await this.db.user.update({ where: { id: userId }, data: { name, githubId: null, googleSub: null } });
    await this.db.emailToken.updateMany({ where: { invitedBy: userId, purpose: 'invite', usedAt: null }, data: { usedAt: at } });
    await this.db.emailToken.updateMany({ where: { email, purpose: { in: ['verify_email', 'reset_password'] }, usedAt: null }, data: { usedAt: at } });
    await this.revokeUserSessions(userId, reason, at);
    await this.revokeUserPersonalTokens(userId, at);
    const mine = await this.db.projectMember.findMany({ where: { userId }, select: { tenantId: true } });
    const sole: string[] = [];
    for (const { tenantId } of mine) if ((await this.db.projectMember.count({ where: { tenantId } })) === 1) sole.push(tenantId);
    return sole;
  }

  /**
   * N-1 (ADR-121): người chứng minh hộp thư nhận tài khoản: mật khẩu MỚI + xác minh + xoá dấu vết của người nắm tài khoản
   * trước đó (`resetClaimedAccount`) + thu hồi key của project chỉ mình user là thành viên. Một transaction; dùng chung
   * cho hub-api và seed admin.
   */
  async claimAccount(userId: string, email: string, passwordHash: string | null, name: string, reason: string, at: Date): Promise<void> {
    await this.atomically(async (db) => {
      const idn = new IdentityRepository(db);
      await idn.updatePassword(userId, passwordHash, at);
      await idn.setEmailVerified(userId, at);
      const sole = await idn.resetClaimedAccount(userId, email, name, reason, at);
      for (const pid of sole) await new TenantScopedRepository(db, pid).revokeAllApiKeys(at);
    });
  }

  setEmailVerified(userId: string, at: Date) {
    return this.db.user.updateMany({ where: { id: userId, emailVerifiedAt: null }, data: { emailVerifiedAt: at } });
  }

  /** `passwordHash = null`: bỏ mật khẩu đang chờ của người đăng ký trước (nhận tài khoản bằng Google, ADR-127). */
  async updatePassword(userId: string, passwordHash: string | null, at: Date) {
    // Ghi dòng user TRƯỚC (khoá): request đang tạo token (FOR SHARE) xong hẳn hoặc phải chờ, rồi mới thu hồi.
    const user = await this.db.user.update({ where: { id: userId }, data: { passwordHash, passwordChangedAt: at } });
    // Đổi/đặt lại mật khẩu thu hồi MỌI token cá nhân (SPEC-mcp-agent, ADR-302). CHỈ gọi trong transaction.
    await this.revokeUserPersonalTokens(userId, at);
    return user;
  }

  // ---------------------------------------------------------------- token trong mail (SPEC-auth §5.9, AU2)

  createEmailToken(data: {
    purpose: TokenPurpose;
    email: string;
    userId?: string | null;
    tenantId?: string | null;
    role?: MemberRole | null;
    invitedBy?: string | null;
    tokenHash: string;
    expiresAt: Date;
  }) {
    return this.db.emailToken.create({ data });
  }

  /** Gửi mail lại cho cùng mục đích: token cũ CHƯA dùng của email đó bị vô hiệu (đánh dấu used). */
  async invalidateEmailTokens(email: string, purpose: TokenPurpose, at: Date): Promise<number> {
    const r = await this.db.emailToken.updateMany({ where: { email, purpose, usedAt: null }, data: { usedAt: at } });
    return r.count;
  }

  /**
   * Dùng token MỘT lần: MỘT câu `UPDATE … WHERE used_at IS NULL AND expires_at > now RETURNING` — hai request song
   * song chỉ một dòng được cập nhật (UA14). Sai / hết hạn / đã dùng -> null (người gọi trả CÙNG một lỗi).
   */
  async consumeEmailToken(tokenHash: string, purpose: TokenPurpose, at: Date): Promise<EmailTokenRow | null> {
    const rows = await this.db.$queryRaw<EmailTokenRow[]>`
      UPDATE "hub"."email_tokens" SET used_at = ${at}
      WHERE token_hash = ${tokenHash} AND purpose = ${purpose}::"hub"."TokenPurpose" AND used_at IS NULL AND expires_at > ${at}
      RETURNING id, purpose::text AS purpose, email, user_id AS "userId", tenant_id AS "tenantId", role::text AS role,
                invited_by AS "invitedBy", expires_at AS "expiresAt"`;
    return rows[0] ?? null;
  }

  /** Email của token còn hiệu lực mà KHÔNG đốt (kiểm mật khẩu yếu trước khi tiêu token reset). */
  async peekEmailTokenEmail(tokenHash: string, purpose: TokenPurpose, at: Date): Promise<string | null> {
    const t = await this.db.emailToken.findFirst({ where: { tokenHash, purpose, usedAt: null, expiresAt: { gt: at } }, select: { email: true } });
    return t?.email ?? null;
  }

  // ---------------------------------------------------------------- dọn dẹp (CleanupJob của hub-worker, §5.3)

  /** Xoá MỘT lô session hết hạn (idle hoặc tuyệt đối) quá `olderThanDays` ngày. */
  deleteExpiredSessionsBatch(olderThanDays: number, limit: number): Promise<number> {
    return this.db.$executeRaw`
      DELETE FROM "hub"."auth_sessions" WHERE id IN (
        SELECT id FROM "hub"."auth_sessions"
        WHERE LEAST(idle_expires_at, absolute_expires_at) < now() - make_interval(days => ${olderThanDays}::int)
        LIMIT ${limit})`;
  }

  /** Xoá MỘT lô token mail hết hạn quá `olderThanDays` ngày. */
  deleteExpiredEmailTokensBatch(olderThanDays: number, limit: number): Promise<number> {
    return this.db.$executeRaw`
      DELETE FROM "hub"."email_tokens" WHERE id IN (
        SELECT id FROM "hub"."email_tokens" WHERE expires_at < now() - make_interval(days => ${olderThanDays}::int) LIMIT ${limit})`;
  }

  // ---------------------------------------------------------------- audit cấp user (SPEC-auth §6.2)

  recordAuthAudit(data: { userId?: string | null; action: string; ip?: string | null; meta?: Record<string, unknown> }) {
    return this.db.authAudit.create({
      data: { userId: data.userId ?? null, action: data.action, ip: data.ip ?? null, meta: (data.meta ?? undefined) as Prisma.InputJsonValue | undefined },
    });
  }

  listAuthAudit(userId: string, limit = 50) {
    return this.db.authAudit.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: limit });
  }

  // ---------------------------------------------------------------- cảnh báo (CB1, SPEC-canh-bao-nhan-dinh §3.2, ADR-166/166)
  // `alert_preferences` + `users.locale` gắn NGƯỜI DÙNG, không gắn tenant -> ở đây, không qua TenantScopedRepository.

  /** D3: ngôn ngữ console/email của người dùng (nút Ngôn ngữ gọi `PUT /me/locale`). 1 = đã ghi. */
  async setUserLocale(userId: string, locale: UserLocaleCode): Promise<number> {
    const r = await this.db.user.updateMany({ where: { id: userId }, data: { locale } });
    return r.count;
  }

  /** Tuỳ chọn cảnh báo; chưa lưu -> null (service hiểu là mặc định: tắt email). */
  findAlertPreferences(userId: string) {
    return this.db.alertPreference.findUnique({ where: { userId } });
  }

  /**
   * Ghi tuỳ chọn (một câu upsert). Dòng MỚI không truyền `emailRules` nhận `DEFAULT_EMAIL_RULES` (mọi luật critical, §3.2).
   * Kiểm "chỉ operator" là việc của route (403 khuôn lỗi) — repo không đoán quyền.
   * CB4/CB5 (review CB1): route PHẢI kiểm `emailRules` ⊆ `ALERT_RULE_CODES` (@hub/common) và mọi `mutedProjects` là
   * project đang tồn tại TRƯỚC khi gọi hàm này — repo ghi nguyên văn (mảng uuid không có khoá ngoại).
   */
  upsertAlertPreferences(userId: string, data: AlertPreferencesInput) {
    return this.db.alertPreference.upsert({
      where: { userId },
      create: { userId, ...data, emailRules: data.emailRules ?? [...DEFAULT_EMAIL_RULES] },
      update: data,
    });
  }

  /**
   * CB2: id mọi project cho job xuyên project (AlertEvaluator lặp rồi đánh giá TỪNG project qua TenantScopedRepository).
   * `projects` là bảng gốc (id = tenant_id), không mang dữ liệu nghiệp vụ. Thứ tự ổn định (created_at) để log dễ đọc.
   */
  async listProjectIds(): Promise<string[]> {
    const rows = await this.db.project.findMany({ select: { id: true }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => r.id);
  }

  /**
   * Người nhận email cảnh báo (§6): operator, email đã xác minh, đã bật email. Lọc `email_rules`/`muted_projects` theo
   * từng cảnh báo là việc của evaluator (hàm thuần) — ở đây chỉ trả dữ liệu của người dùng.
   */
  async listAlertEmailRecipients(): Promise<AlertEmailRecipient[]> {
    const rows = await this.db.alertPreference.findMany({
      where: { emailEnabled: true, user: { isOperator: true, emailVerifiedAt: { not: null } } },
      include: { user: { select: { email: true, locale: true } } },
    });
    return rows.map((r) => ({
      userId: r.userId,
      email: r.user.email,
      locale: r.user.locale,
      emailRules: r.emailRules,
      emailOnResolve: r.emailOnResolve,
      mutedProjects: r.mutedProjects,
    }));
  }

  /**
   * CB5: giữ một suất có hạn mức đếm trên `auth_audit` (vd "Gửi email thử" 3/giờ/người) — Postgres, không Redis (R1).
   * PHẢI chạy trong transaction của người gọi: khoá dòng `users` của người này (`FOR UPDATE`) để hai request song song
   * không cùng đọc "còn suất", đếm `action` từ `since`, còn suất thì ghi dòng audit ngay. Trả `{ ok, used, oldestAt }`.
   */
  async reserveAuditSlot(p: { userId: string; action: string; since: Date; max: number; ip?: string | null; meta?: Record<string, unknown> }) {
    await this.db.$queryRaw(Prisma.sql`SELECT id FROM hub.users WHERE id = ${p.userId}::uuid FOR UPDATE`);
    const recent = await this.db.authAudit.findMany({
      where: { userId: p.userId, action: p.action, createdAt: { gt: p.since } },
      select: { createdAt: true },
      orderBy: { createdAt: 'asc' },
      take: p.max,
    });
    if (recent.length >= p.max) return { ok: false as const, used: recent.length, oldestAt: recent[0].createdAt };
    await this.recordAuthAudit({ userId: p.userId, action: p.action, ip: p.ip ?? null, meta: p.meta });
    return { ok: true as const, used: recent.length + 1, oldestAt: recent[0]?.createdAt ?? null };
  }

}
