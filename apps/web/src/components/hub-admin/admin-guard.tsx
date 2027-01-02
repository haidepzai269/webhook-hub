"use client";

import type { ReactNode } from "react";

import Link from "next/link";

import { ShieldAlert } from "lucide-react";

import { useAuthBooting } from "@/components/admin/auth-guard";
import { PageSkeleton } from "@/components/admin/skeletons";
import { StatusScreen } from "@/components/admin/status-screen";
import { Button } from "@/components/ui/button";
import { ACCOUNT_ROUTES } from "@/lib/hub/account-routes";
import { useMeStore } from "@/lib/hub/me-store";
import { useT } from "@/lib/i18n/use-t";

import { adminGateState } from "./admin-gate";

/** Chặn phía client của khu admin: không phải admin -> màn 403, không render (và không gọi) gì của khu admin. */
export function AdminGuard({ children }: { children: ReactNode }) {
  const t = useT();
  const me = useMeStore((s) => s.me);
  const state = adminGateState(useAuthBooting(), me);
  if (state === "allow") return <>{children}</>;
  if (state === "wait") {
    return (
      <div className="mx-auto w-full max-w-5xl p-4 md:p-6">
        <PageSkeleton />
      </div>
    );
  }
  return (
    <StatusScreen icon={ShieldAlert} code="403" title={t("hubadmin.denied.title")} description={t("hubadmin.denied.description")}>
      <Button asChild className="min-h-10">
        <Link href={ACCOUNT_ROUTES.projects}>{t("hubadmin.back-to-console")}</Link>
      </Button>
    </StatusScreen>
  );
}
