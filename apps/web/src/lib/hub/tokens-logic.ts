// Story 3 spec MCP: logic THUẦN của trang token cá nhân — không React, test bằng jest gốc (import tương đối).
import type { MessageKey } from "../i18n/dictionary";

export type TokenAccess = "read" | "full";

export interface PersonalToken {
  id: string;
  name: string;
  prefix: string;
  access: TokenAccess;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface CreatedToken extends PersonalToken {
  token: string;
}

export interface CreateTokenBody {
  name: string;
  access: TokenAccess;
  expiresInDays: 30 | 90 | null;
}

export const EXPIRY_CHOICES = [
  { value: "30", days: 30, labelKey: "page.tokens.expiry.30" },
  { value: "90", days: 90, labelKey: "page.tokens.expiry.90" },
  { value: "never", days: null, labelKey: "page.tokens.expiry.never" },
] as const satisfies readonly { value: string; days: 30 | 90 | null; labelKey: MessageKey }[];

export type ExpiryChoice = (typeof EXPIRY_CHOICES)[number]["value"];

export interface TokenForm {
  name: string;
  access: TokenAccess;
  expiry: ExpiryChoice;
}

export const DEFAULT_TOKEN_FORM: TokenForm = { name: "", access: "read", expiry: "30" };

export const validTokenName = (name: string) => {
  const n = name.trim().length;
  return n >= 1 && n <= 100;
};

export const tokenBody = ({ name, access, expiry }: TokenForm): CreateTokenBody => ({
  name: name.trim(),
  access,
  expiresInDays: EXPIRY_CHOICES.find((c) => c.value === expiry)?.days ?? null,
});

export type TokenStatus = "active" | "expired" | "revoked";

export function tokenStatus(t: Pick<PersonalToken, "expiresAt" | "revokedAt">, now = Date.now()): TokenStatus {
  if (t.revokedAt) return "revoked";
  return t.expiresAt && Date.parse(t.expiresAt) <= now ? "expired" : "active";
}

export const accessKey = (access: TokenAccess): MessageKey => `page.tokens.access.${access}`;

/** Bản giữ trong danh sách/cache: bỏ token thô (chỉ sống trong hộp "Chỉ hiện một lần"). */
export function toTokenSummary({ id, name, prefix, access, expiresAt, lastUsedAt, createdAt, revokedAt }: PersonalToken | CreatedToken): PersonalToken {
  return { id, name, prefix, access, expiresAt, lastUsedAt, createdAt, revokedAt };
}

/** Lệnh nối agent vào MCP của hub (CAP-3). `hubUrl` = URL công khai của hub-api, không có "/" cuối. */
export const mcpAddCommand = (hubUrl: string, token: string) =>
  `claude mcp add --transport http webhook-hub ${hubUrl}/mcp --header "Authorization: Bearer ${token}"`;
