import { BadRequestException, Body, Controller, Delete, Get, Header, HttpStatus, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { IdentityRepository, PersonalTokenAccessCode, PersonalTokenRow, PrismaService } from '@hub/database';
import { SessionGuard } from '../auth/session.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { newOpaqueToken, sha256Hex } from '../auth/tokens';
import { clientIp } from '../auth/client-ip';
import { hubError } from '../errors/hub-error';
import { NoProjectScope } from '../service-api/require-scope.decorator';
import { RequestWithPrincipal, UserPrincipal } from '../service-api/principal';
import { authError } from '../auth/auth-errors';
import { PERSONAL_TOKEN_PREFIX } from '../auth/personal-token';

/** Trần số token CÒN SỐNG (chưa thu hồi, chưa hết hạn) của một người. */
export const MAX_LIVE_PERSONAL_TOKENS = 20;
/** Số ký tự đầu lưu để người dùng nhận ra token (`whp_` + 8). */
const SHOWN_PREFIX_LEN = 12;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86400_000;

export interface CreateTokenInput {
  name: string;
  access: PersonalTokenAccessCode;
  expiresInDays: 30 | 90 | null;
}

export function parseCreateToken(body: unknown): CreateTokenInput {
  const b = (body && typeof body === 'object' && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 100) throw new BadRequestException('name phải là chuỗi 1–100 ký tự');
  if (b.access !== 'read' && b.access !== 'full') throw new BadRequestException('access phải là "read" hoặc "full"');
  // Postgres từ chối NUL; surrogate lẻ không mã hoá được UTF-8 — cả hai từng thành 500.
  if (name.includes('\u0000') || /\p{Surrogate}/u.test(name)) throw new BadRequestException('name chứa ký tự không hợp lệ (NUL hoặc surrogate lẻ)');
  // Thiếu trường KHÔNG được hiểu ngầm là vĩnh viễn: phải gửi null tường minh.
  if (b.expiresInDays !== 30 && b.expiresInDays !== 90 && b.expiresInDays !== null) {
    throw new BadRequestException('expiresInDays phải là 30, 90 hoặc null (vĩnh viễn)');
  }
  return { name, access: b.access, expiresInDays: b.expiresInDays as CreateTokenInput['expiresInDays'] };
}

function view(t: PersonalTokenRow) {
  return {
    id: t.id,
    name: t.name,
    prefix: t.tokenPrefix,
    access: t.access,
    expiresAt: t.expiresAt?.toISOString() ?? null,
    lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    revokedAt: t.revokedAt?.toISOString() ?? null,
  };
}

/**
 * SPEC-mcp-agent CAP-1: token cá nhân của CHÍNH người gọi (cookie phiên + CSRF). Token đầy đủ chỉ trả một lần lúc
 * tạo; DB giữ sha256 + prefix. Audit cấp user (`auth_audit`) không chứa token, prefix hay hash.
 */
@Controller('api/v1/me/tokens')
@UseGuards(SessionGuard)
@NoProjectScope('token cá nhân của CHÍNH người gọi — personal_access_tokens qua IdentityRepository, lọc theo user')
export class PersonalTokensController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@CurrentUser() userId: string) {
    return { items: (await this.prisma.identity().listPersonalTokens(userId)).map(view) };
  }

  @Post()
  @Header('Cache-Control', 'no-store')
  async create(@Req() req: RequestWithPrincipal, @CurrentUser() userId: string, @Body() body: unknown) {
    const input = parseCreateToken(body);
    const token = PERSONAL_TOKEN_PREFIX + newOpaqueToken();
    const now = new Date();
    const row = await this.prisma.$transaction(async (tx) => {
      const idn = new IdentityRepository(tx);
      // Request đã qua SessionGuard có thể đang đua với lệnh thu hồi: khoá dòng user rồi KIỂM LẠI phiên trong transaction.
      await idn.lockUserForShare(userId);
      if (!(await idn.findLiveSessionWithUser((req.principal as UserPrincipal).sessionId, new Date()))) {
        throw authError(HttpStatus.UNAUTHORIZED, 'session_expired');
      }
      if ((await idn.lockAndCountLivePersonalTokens(userId, now)) >= MAX_LIVE_PERSONAL_TOKENS) {
        throw hubError('token_limit', { limit: MAX_LIVE_PERSONAL_TOKENS }, `Mỗi người chỉ có tối đa ${MAX_LIVE_PERSONAL_TOKENS} token còn hiệu lực`);
      }
      const created = await idn.createPersonalToken({
        userId,
        name: input.name,
        tokenPrefix: token.slice(0, SHOWN_PREFIX_LEN),
        tokenHash: sha256Hex(token),
        access: input.access,
        expiresAt: input.expiresInDays === null ? null : new Date(now.getTime() + input.expiresInDays * DAY_MS),
        createdAt: now,
      });
      await idn.recordAuthAudit({ userId, action: 'token.created', ip: clientIp(req as never), meta: { tokenId: created.id, access: input.access, expiresInDays: input.expiresInDays } });
      return created;
    });
    return { ...view(row), token };
  }

  /** Idempotent: thu hồi lại vẫn 200 với mốc cũ; token không có / của người khác -> 404. */
  @Delete(':id')
  async revoke(@Req() req: RequestWithPrincipal, @CurrentUser() userId: string, @Param('id') id: string) {
    if (!UUID_RE.test(id)) throw new NotFoundException();
    const row = await this.prisma.$transaction(async (tx) => {
      const idn = new IdentityRepository(tx);
      const revoked = await idn.revokePersonalToken(userId, id, new Date());
      if (revoked) await idn.recordAuthAudit({ userId, action: 'token.revoked', ip: clientIp(req as never), meta: { tokenId: id } });
      return idn.findPersonalToken(userId, id);
    });
    if (!row?.revokedAt) throw new NotFoundException();
    return { id: row.id, revokedAt: row.revokedAt.toISOString() };
  }
}
