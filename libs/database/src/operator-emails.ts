/**
 * Admin S2 (SPEC-admin-console §2.2, ADR-0276): `OPERATOR_EMAILS` (CSV) cấp thêm admin — CHỈ thăng cấp user ĐÃ TỒN TẠI,
 * email ĐÃ XÁC MINH và ĐÃ CÓ `passwordHash`. Lý do phải có mật khẩu: đăng nhập Google/GitHub bị chặn cho admin
 * (`operator_*_forbidden`), thăng cấp user chỉ-OAuth là khoá họ khỏi hub. KHÔNG bao giờ giáng cấp khi email rời danh
 * sách (một biến env sai không được tự khoá cả hub). Gọi từ seed và lúc hub-api khởi động; idempotent.
 */
import type { IdentityRepository, PromoteOperatorResult } from './identity.repository';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function operatorEmailsFromEnv(env: Record<string, string | undefined>): string[] {
  const parts = (env.OPERATOR_EMAILS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(parts)].filter((e) => EMAIL_RE.test(e));
}

/** Log không in đủ địa chỉ (log đi vào hệ thống tập trung). */
const mask = (email: string) => `${email[0]}***${email.slice(email.indexOf('@'))}`;

export async function promoteOperatorsFromEnv(
  identity: Pick<IdentityRepository, 'promoteOperator'>,
  env: Record<string, string | undefined>,
  log: { info: (m: string) => void; warn: (m: string) => void },
): Promise<Record<PromoteOperatorResult, number>> {
  const count: Record<PromoteOperatorResult, number> = { promoted: 0, already: 0, not_found: 0, unverified: 0, no_password: 0 };
  const emails = operatorEmailsFromEnv(env);
  // Mục sai khuôn (vd ngăn bằng `;`) không được biến mất im lặng — chỉ báo SỐ, không in nội dung.
  const given = new Set((env.OPERATOR_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (given.size > emails.length) log.warn(`OPERATOR_EMAILS: bỏ ${given.size - emails.length} mục không phải email (ngăn cách bằng dấu phẩy)`);
  for (const email of emails) {
    const result = await identity.promoteOperator(email);
    count[result]++;
    if (result === 'promoted') log.info(`OPERATOR_EMAILS: đã cấp quyền admin cho ${mask(email)}`);
    else if (result !== 'already') log.warn(`OPERATOR_EMAILS: bỏ qua ${mask(email)} (${result}) — cần tài khoản đã xác minh email và đã đặt mật khẩu`);
  }
  return count;
}
