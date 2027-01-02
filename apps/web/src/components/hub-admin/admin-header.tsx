"use client";

import { usePathname } from "next/navigation";

import { AccountMenu } from "@/components/admin/account-menu";
import { DisplaySettings } from "@/components/admin/display-settings";
import { TopHeader } from "@/components/admin/top-header";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/lib/i18n/use-t";

import { adminSidebarItems } from "./admin-sidebar-items";

/**
 * Header khu admin (SPEC-admin-console §9.4): cùng khung với console, BỎ badge thời gian thực, chuông, banner và menu dự án;
 * giữ bánh răng (ngôn ngữ + sáng/tối/theo hệ thống + bố cục).
 */
export function AdminHeader() {
  const t = useT();
  const path = usePathname();
  const current = adminSidebarItems.flatMap((g) => g.items).find((i) => i.url !== "/admin" && path.startsWith(i.url));
  return (
    <TopHeader
      openLabel={t("mobile.nav.open")}
      toggleLabel={t("admin.sidebar.toggle")}
      brand={
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-sm max-sm:hidden">Webhook Hub</span>
          <Badge size="sm" variant="outline">
            admin
          </Badge>
          {current && <span className="truncate text-muted-foreground text-sm">/ {t(current.titleKey)}</span>}
        </div>
      }
    >
      <DisplaySettings withLayout />
      <AccountMenu variant="admin" />
    </TopHeader>
  );
}
