/**
 * Admin S2: phần thuần của trang `/admin/audit` (GET /api/v1/admin/audit, SPEC-admin-console §4.1 + §5.7).
 */
import type { MessageKey } from "../i18n/dictionary";
import { toApiQuery } from "./list-url";

/** Tập hành động ĐÓNG (SPEC §3.1.1) — định danh kỹ thuật, không dịch. */
export const ADMIN_ACTIONS = [
  "account.lock",
  "account.unlock",
  "project.lock",
  "project.unlock",
  "project.quota",
  "project.view",
  "project.write",
  "notice.send",
  "notice.revoke",
  "feedback.reply",
  "feedback.status",
  "signal.seen",
  "signal.dismiss",
] as const;

export interface AdminAuditItem {
  id: string;
  at: string;
  actorEmail: string | null;
  action: string;
  targetKind: string;
  targetLabel: string;
  reason: string | null;
  meta: unknown;
}

export interface AdminAuditPage {
  items: AdminAuditItem[];
  nextCursor: string | null;
  prevCursor: string | null;
}

/** Nhãn dịch của hành động; hành động mới chưa có nhãn -> null (bảng vẫn hiện định danh). */
export function adminActionKey(action: string): MessageKey | null {
  return (ADMIN_ACTIONS as readonly string[]).includes(action) ? (`hubadmin.audit.action.${action}` as MessageKey) : null;
}

export type ActionTone = "bad" | "ok" | "warn" | "idle";

export function adminActionTone(action: string): ActionTone {
  if (action.endsWith(".lock") || action === "notice.revoke") return "bad";
  if (action.endsWith(".unlock")) return "ok";
  if (action === "project.quota" || action === "signal.dismiss") return "warn";
  return "idle";
}

/** URL -> query API: `views=1` (gồm lượt vào dự án) đảo thành `hideViews=1` mặc định. */
export function adminAuditQuery(values: Record<string, string | undefined>): string {
  const { views, ...rest } = values;
  return toApiQuery({ ...rest, hideViews: views === "1" ? undefined : "1" });
}
