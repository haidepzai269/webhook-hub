import { timingSafeEqual } from 'crypto';
import { applyDecorators, CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata, UseInterceptors } from '@nestjs/common';
import { PrismaService, tokenAuditContext } from '@hub/database';
import { logger } from '@hub/common';
import { Observable } from 'rxjs';
import { hubError } from '../errors/hub-error';
import { RequestWithPrincipal, TokenPrincipal, UserPrincipal } from '../service-api/principal';
import { sha256Hex } from './tokens';

/**
 * SPEC-mcp-agent CAP-2/CAP-7 (ADR-302): MỌI thứ về xác thực bằng token cá nhân nằm ở đây, console (SessionGuard) và
 * `/mcp` dùng chung. Thứ tự dùng:
 *   1. `authenticatePersonalToken`  -> principal (401 `invalid_token`)
 *   2. `assertTokenOperation`       -> token chỉ đọc không ghi (403 `token_read_only`)
 *   3. `resolveProjectScope` + `assertScope` (project-scope.guard.ts) — CÙNG luật với console
 *   4. `runWithPersonalToken`       -> mọi dòng audit mang `tokenId`
 * Không lệnh Redis nào.
 */
export const PERSONAL_TOKEN_PREFIX = 'whp_';
/** `last_used_at` ghi tối đa 1 lần / phút / token. */
export const TOKEN_LAST_USED_INTERVAL_MS = 60_000;
export const PERSONAL_TOKEN_KEY = 'hub:personalToken';

export type TokenOperation = 'read' | 'write';

const BEARER_RE = /^Bearer\s+(whp_.*)$/i;
const TOKEN_RE = /^whp_[A-Za-z0-9_-]{43}$/;

/** Phần token nếu header là `Bearer whp_…` (kể cả méo); header khác -> null (console đi đường cookie như cũ). */
export function personalTokenFrom(authorization: unknown): string | null {
  const m = typeof authorization === 'string' ? BEARER_RE.exec(authorization) : null;
  return m ? m[1].trim() : null;
}

/** Sai dạng / không có / thu hồi / hết hạn -> CÙNG một 401. Người vận hành dùng token KHÔNG có quyền vận hành. */
export async function authenticatePersonalToken(
  store: Pick<PrismaService, 'identity'>,
  authorization: unknown,
  now: Date = new Date(),
): Promise<TokenPrincipal> {
  const raw = personalTokenFrom(authorization);
  if (!raw || !TOKEN_RE.test(raw)) throw hubError('invalid_token');
  const hash = sha256Hex(raw);
  const row = await store.identity().findPersonalTokenByHash(hash);
  if (!row || !timingSafeEqual(Buffer.from(row.tokenHash), Buffer.from(hash))) throw hubError('invalid_token');
  if (row.revokedAt || (row.expiresAt && row.expiresAt <= now)) throw hubError('invalid_token');

  const staleBefore = new Date(now.getTime() - TOKEN_LAST_USED_INTERVAL_MS);
  if (!row.lastUsedAt || row.lastUsedAt < staleBefore) {
    void store
      .identity()
      .touchPersonalTokenLastUsed(row.id, now, staleBefore)
      .catch((err: Error) => logger.warn({ err: err.message, tokenId: row.id }, 'Không ghi được lastUsedAt của token (bỏ qua)'));
  }
  return {
    kind: 'user',
    id: row.user.id,
    sessionId: '', // token không có phiên
    email: row.user.email,
    name: row.user.name,
    isOperator: false,
    emailVerified: !!row.user.emailVerifiedAt,
    token: { id: row.id, access: row.access },
  };
}

export function assertTokenOperation(principal: UserPrincipal, operation: TokenOperation): void {
  if (operation === 'write' && principal.token && principal.token.access !== 'full') throw hubError('token_read_only');
}

export function runWithPersonalToken<T>(principal: TokenPrincipal, fn: () => T): T {
  return tokenAuditContext.run({ tokenId: principal.token.id }, fn);
}

/** Bọc handler trong ngữ cảnh audit của token (request cookie: đi thẳng). */
@Injectable()
export class TokenAuditInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const principal = context.switchToHttp().getRequest<RequestWithPrincipal>().principal;
    if (principal?.kind !== 'user' || !principal.token) return next.handle();
    const token = principal as TokenPrincipal;
    return new Observable((subscriber) => runWithPersonalToken(token, () => next.handle().subscribe(subscriber)));
  }
}

/**
 * ĐÓNG MẶC ĐỊNH: chỉ route mang decorator này (và đi qua SessionGuard) nhận `Bearer whp_`. `write` = thao tác ghi.
 * KHÔNG BAO GIỜ đánh dấu: tạo/thu hồi token hay API key, mật khẩu, thành viên, route operator.
 */
export const AllowPersonalToken = (operation: TokenOperation) =>
  applyDecorators(SetMetadata(PERSONAL_TOKEN_KEY, operation), UseInterceptors(TokenAuditInterceptor));
