import type { ReactNode } from "react";

import { cookies } from "next/headers";

import { AuthGuard } from "@/components/admin/auth-guard";
import { AdminGuard } from "@/components/hub-admin/admin-guard";
import { AdminHeader } from "@/components/hub-admin/admin-header";
import { AdminSidebar } from "@/components/hub-admin/admin-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { LocaleProvider } from "@/lib/i18n/use-t";
import { getPreference } from "@/server/server-actions";

/**
 * Khung khu admin (SPEC-admin-console §5.0). `realtime={false}`: khu này không thuộc dự án nào — không nối socket của
 * dự án đang nhớ (vừa thừa, vừa ghi `project.view` oan nếu đó là dự án của người khác).
 */
export default async function HubAdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  const cookieStore = await cookies();
  const defaultOpen = cookieStore.get("sidebar_state")?.value !== "false";
  const [variant, collapsible, language] = await Promise.all([
    getPreference("sidebar_variant"),
    getPreference("sidebar_collapsible"),
    getPreference("language"),
  ]);

  return (
    <LocaleProvider locale={language}>
      <AuthGuard realtime={false}>
        <AdminGuard>
          <SidebarProvider
            defaultOpen={defaultOpen}
            style={{ "--sidebar-width": "calc(var(--spacing) * 64)" } as React.CSSProperties}
          >
            <AdminSidebar variant={variant} collapsible={collapsible} />
            <SidebarInset className="min-w-0 overflow-x-clip peer-data-[variant=inset]:border">
              <AdminHeader />
              <div className="mx-auto w-full min-w-0 max-w-screen-xl flex-1 p-4 md:p-6 [&_button:not(:disabled)]:cursor-pointer">
                {children}
              </div>
            </SidebarInset>
          </SidebarProvider>
        </AdminGuard>
      </AuthGuard>
    </LocaleProvider>
  );
}
