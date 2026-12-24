import {
  BellRing,
  FolderKanban,
  LayoutDashboard,
  type LucideIcon,
  Megaphone,
  MessageSquare,
  ScrollText,
  ShieldAlert,
  Users,
} from "lucide-react";

import type { MessageKey } from "../../lib/i18n/dictionary";

/**
 * Mục sidebar khu admin (SPEC-admin-console §5.0). Khoá `hubadmin.nav.group.<id>` / `hubadmin.nav.item.<id>`.
 * `ready: false` = trang chưa làm -> KHÔNG hiện; story làm trang đó bật cờ (S3c, S4c, S5b, S6, S7).
 */
export interface AdminNavItem {
  id: string;
  titleKey: MessageKey;
  url: string;
  icon: LucideIcon;
  ready: boolean;
}

export interface AdminNavGroup {
  id: string;
  labelKey: MessageKey;
  items: AdminNavItem[];
}

export const adminSidebarItems: AdminNavGroup[] = [
  {
    id: "monitor",
    labelKey: "hubadmin.nav.group.monitor",
    items: [
      { id: "overview", titleKey: "hubadmin.nav.item.overview", url: "/admin", icon: LayoutDashboard, ready: false },
      { id: "accounts", titleKey: "hubadmin.nav.item.accounts", url: "/admin/accounts", icon: Users, ready: false },
      { id: "projects", titleKey: "hubadmin.nav.item.projects", url: "/admin/projects", icon: FolderKanban, ready: false },
      { id: "signals", titleKey: "hubadmin.nav.item.signals", url: "/admin/signals", icon: ShieldAlert, ready: false },
    ],
  },
  {
    id: "support",
    labelKey: "hubadmin.nav.group.support",
    items: [
      { id: "feedback", titleKey: "hubadmin.nav.item.feedback", url: "/admin/feedback", icon: MessageSquare, ready: false },
      { id: "notices", titleKey: "hubadmin.nav.item.notices", url: "/admin/notices", icon: Megaphone, ready: false },
    ],
  },
  {
    id: "system",
    labelKey: "hubadmin.nav.group.system",
    items: [
      { id: "audit", titleKey: "hubadmin.nav.item.audit", url: "/admin/audit", icon: ScrollText, ready: true },
      { id: "alerts", titleKey: "hubadmin.nav.item.alerts", url: "/admin/alerts", icon: BellRing, ready: false },
    ],
  },
];

/** Chỉ mục đã có trang; nhóm không còn mục nào thì bỏ. */
export function readyAdminNav(groups: AdminNavGroup[] = adminSidebarItems): AdminNavGroup[] {
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.ready) })).filter((g) => g.items.length > 0);
}
