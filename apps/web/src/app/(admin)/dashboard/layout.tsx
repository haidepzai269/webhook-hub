import type { ReactNode } from "react";

import { cookies } from "next/headers";

import { cn } from "cn";

import { AccountMenu } from "@/components/admin/account-menu";
import { AppSidebar } from "@/components/admin/app-sidebar";
import { AuthGuard } from "@/components/admin/auth-guard";
import { DisplaySettings } from "@/components/admin/display-settings";
import { RealtimeBadge } from "@/components/admin/realtime-badge";
import { AlertBanner } from "@/components/alerts/alert-banner";
import { AlertBell } from "@/components/alerts/alert-bell";
import { AlertNotifier } from "@/components/alerts/alert-notifier";
import { TopHeader } from "@/components/admin/top-header";
import { StorageBanner } from "@/components/storage/storage-banner";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { createT } from "@/lib/i18n/dictionary";
import { LocaleProvider } from "@/lib/i18n/use-t";
import { getPreference } from "@/server/server-actions";

export default async function DashboardLayout({ children }: Readonly<{ children: ReactNode }>) {
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";
  const [variant, collapsible, language] = await Promise.all([
    getPreference("sidebar_variant"),
    getPreference("sidebar_collapsible"),
    getPreference("language"),
  ]);
  const t = createT(language);

  return (
    <LocaleProvider locale={language}>
      <AuthGuard>
        <SidebarProvider
          defaultOpen={defaultOpen}
          style={{ "--sidebar-width": "calc(var(--spacing) * 64)" } as React.CSSProperties}
        >
          <AppSidebar variant={variant} collapsible={collapsible} />
          <SidebarInset
            className={cn(
              "[html[data-content-layout=centered]_&>*]:mx-auto",
              "[html[data-content-layout=centered]_&>*]:w-full",
              "[html[data-content-layout=centered]_&>*]:max-w-screen-2xl",
              "peer-data-[variant=inset]:border",
              "min-w-0 overflow-x-clip",
            )}
          >
            <TopHeader
              openLabel={t("mobile.nav.open")}
              toggleLabel={t("admin.sidebar.toggle")}
              brand={<span className="truncate font-medium text-sm max-sm:hidden">Webhook Hub</span>}
            >
              <RealtimeBadge />
              {/* CB4/QT6: chuông cảnh báo — operator + owner (component tự ẩn với người khác); "Xem tất cả" -> /alerts. */}
              <AlertBell />
              {/* ADR-266: Ngôn ngữ + Sáng/Tối + (từ md) Tuỳ chỉnh bố cục gộp trong menu bánh răng — hiện cả trên mobile. */}
              <DisplaySettings withLayout />
              {/* ADR-237: menu tài khoản — Tất cả dự án, Cảnh báo, Cài đặt (tầng tài khoản, không trong sidebar dự án). */}
              <AccountMenu />
            </TopHeader>
            <div className="min-h-0 min-w-0 flex-1 overflow-x-clip p-4 md:p-6">
              {/* CB4: banner critical dính đầu vùng nội dung, sống qua chuyển trang; notifier quyết định banner/toast. */}
              <AlertNotifier />
              <AlertBanner />
              {/* QT7: banner dung lượng theo nấc của dự án đang chọn (ước tính; LOCKED có 2 nút, không có "Nâng cấp"). */}
              <StorageBanner />
              {children}
            </div>
          </SidebarInset>
        </SidebarProvider>
      </AuthGuard>
    </LocaleProvider>
  );
}
