import type { ReactNode } from "react";

import { cn } from "cn";
import { Menu } from "lucide-react";

import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";

/**
 * Thanh trên h-12 của khung có sidebar — dùng CHUNG cho dashboard dự án và khu admin để hai header cùng chiều cao,
 * nền, viền, sticky, padding (SPEC-admin-console §9.4). `brand` đứng sau nút sidebar; `children` là cụm bên phải.
 */
export function TopHeader({
  openLabel,
  toggleLabel,
  brand,
  children,
}: {
  openLabel: string;
  toggleLabel: string;
  brand: ReactNode;
  children: ReactNode;
}) {
  return (
    <header
      className={cn(
        "flex h-12 shrink-0 items-center gap-2 border-b",
        "[html[data-navbar-style=sticky]_&]:sticky [html[data-navbar-style=sticky]_&]:top-0 [html[data-navbar-style=sticky]_&]:z-50 [html[data-navbar-style=sticky]_&]:overflow-hidden [html[data-navbar-style=sticky]_&]:rounded-t-[inherit] [html[data-navbar-style=sticky]_&]:bg-background/50 [html[data-navbar-style=sticky]_&]:backdrop-blur-md",
      )}
    >
      <div className="flex w-full items-center justify-between gap-2 px-4 lg:px-6">
        <div className="flex min-w-0 items-center gap-1 lg:gap-2">
          {/* Mobile (ADR-261): ☰ mở ngăn kéo điều hướng, vùng chạm 40px; từ md là nút thu gọn sidebar như cũ. */}
          <SidebarTrigger className="-ml-2 size-10 md:hidden" icon={<Menu className="size-5" />} label={openLabel} />
          <SidebarTrigger className="-ml-1 max-md:hidden" label={toggleLabel} />
          <Separator
            orientation="vertical"
            className="mx-2 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center max-sm:hidden"
          />
          {brand}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">{children}</div>
      </div>
    </header>
  );
}
