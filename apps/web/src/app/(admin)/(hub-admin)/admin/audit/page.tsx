"use client";

import { Suspense, useCallback, useMemo } from "react";

import { ScrollText, X } from "lucide-react";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { CursorPager } from "@/components/admin/cursor-pager";
import { DataTable, type HubColumn } from "@/components/admin/data-table";
import { ADMIN_AUDIT_MOBILE_CARD } from "@/components/admin/mobile-card-specs";
import { PageHeader } from "@/components/admin/page-header";
import { PageSkeleton } from "@/components/admin/skeletons";
import { EmptyState, ErrorState } from "@/components/admin/state";
import { toneBadgeClass } from "@/components/admin/status-badge";
import { TimeCell } from "@/components/admin/time-cell";
import { TimeRange } from "@/components/admin/time-range";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CellTooltip } from "@/components/ui/cell-tooltip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  ADMIN_ACTIONS,
  type AdminAuditItem,
  type AdminAuditPage,
  adminActionKey,
  adminActionTone,
  adminAuditQuery,
} from "@/lib/hub/admin-audit";
import { HubApiError, hubFetch } from "@/lib/hub/client";
import { ADMIN_AUDIT_PARAMS } from "@/lib/hub/list-url";
import { useDebouncedUrlInput, useUrlParams } from "@/lib/hub/use-url-params";
import type { TranslateFn } from "@/lib/i18n/dictionary";
import { useT } from "@/lib/i18n/use-t";

const ALL = "__all";
const TEXT_MAX = 64;
const isText = (x: string) => x.length <= TEXT_MAX;

const isInvalidCursor = (e: unknown) =>
  e instanceof HubApiError && (e.body as { error?: unknown } | undefined)?.error === "invalid_cursor";

/** Phụ chú của đối tượng: đường dẫn đã mở (`project.view`) hoặc giá trị trước → sau — meta chỉ có số/nhãn. */
function metaNote(meta: unknown): string {
  if (!meta || typeof meta !== "object") return "";
  const m = meta as Record<string, unknown>;
  if (typeof m.path === "string") return m.path;
  if (m.before !== undefined || m.after !== undefined) return `${String(m.before ?? "—")} → ${String(m.after ?? "—")}`;
  return "";
}

const buildColumns = (t: TranslateFn): HubColumn<AdminAuditItem>[] => [
  {
    id: "at",
    header: t("hubadmin.audit.col.time"),
    accessorFn: (a) => a.at,
    cell: ({ row }) => <TimeCell iso={row.original.at} mode="both" />,
    enableHiding: false,
    enableSorting: false,
  },
  {
    id: "actor",
    header: t("hubadmin.audit.col.actor"),
    accessorFn: (a) => a.actorEmail ?? "",
    cell: ({ row }) => (
      <CellTooltip text={row.original.actorEmail ?? "—"}>
        <span data-cell-text className="block max-w-56 truncate font-medium text-sm">
          {row.original.actorEmail ?? "—"}
        </span>
      </CellTooltip>
    ),
    enableSorting: false,
  },
  {
    id: "action",
    header: t("hubadmin.audit.col.action"),
    accessorFn: (a) => a.action,
    cell: ({ row }) => {
      const { action } = row.original;
      const key = adminActionKey(action);
      const tone = adminActionTone(action);
      return (
        <div className="flex min-w-0 flex-col items-start gap-0.5">
          <Badge size="sm" variant="outline" className={tone === "idle" ? "" : toneBadgeClass(tone)}>
            {key ? t(key) : action}
          </Badge>
          <span className="font-mono text-2xs text-muted-foreground">{action}</span>
        </div>
      );
    },
    enableHiding: false, // bảng hẹp chỉ được ẩn cột phụ (admin, lý do)
    enableSorting: false,
  },
  {
    id: "target",
    header: t("hubadmin.audit.col.target"),
    accessorFn: (a) => a.targetLabel,
    cell: ({ row }) => {
      const note = metaNote(row.original.meta);
      return (
        <div className="flex min-w-0 flex-col items-start">
          <CellTooltip text={row.original.targetLabel}>
            <span data-cell-text className="block max-w-64 truncate text-sm">
              {row.original.targetLabel}
            </span>
          </CellTooltip>
          {note && (
            <CellTooltip text={note}>
              <span data-cell-text className="block max-w-64 truncate text-2xs text-muted-foreground">
                {note}
              </span>
            </CellTooltip>
          )}
        </div>
      );
    },
    enableHiding: false, // bảng hẹp chỉ được ẩn cột phụ (admin, lý do)
    enableSorting: false,
  },
  {
    id: "reason",
    header: t("hubadmin.audit.col.reason"),
    accessorFn: (a) => a.reason ?? "",
    cell: ({ row }) =>
      row.original.reason ? (
        <CellTooltip text={row.original.reason}>
          <span data-cell-text className="block max-w-80 truncate text-sm">
            {row.original.reason}
          </span>
        </CellTooltip>
      ) : (
        <span className="text-muted-foreground text-xs">—</span>
      ),
    enableSorting: false,
  },
];

/** Nhật ký admin (ADR-0277): chỉ đọc, không nút sửa/xoá. Lọc + cursor nằm trên URL. */
function AdminAuditView() {
  const t = useT();
  const columns = useMemo(() => buildColumns(t), [t]);
  const url = useUrlParams(ADMIN_AUDIT_PARAMS);
  const v = url.values;
  const qs = adminAuditQuery(v);
  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery({
    queryKey: ["admin-audit", qs],
    queryFn: () => hubFetch<AdminAuditPage>(`/api/v1/admin/audit?${qs}`),
    placeholderData: keepPreviousData,
  });
  const writeActor = useCallback((x: string | null) => url.setFilter({ actor: x }), [url.setFilter]);
  const writeTarget = useCallback((x: string | null) => url.setFilter({ target: x }), [url.setFilter]);
  const [actorInput, setActorInput] = useDebouncedUrlInput(v.actor, isText, writeActor, 400, url.resetToken);
  const [targetInput, setTargetInput] = useDebouncedUrlInput(v.target, isText, writeTarget, 400, url.resetToken);
  const filtered = Boolean(v.actor || v.action || v.target || v.from || v.to);
  const empty = !isLoading && !error && data?.items.length === 0 && !data.prevCursor;
  const clearButton = (
    <Button variant="ghost" size="sm" onClick={url.clear}>
      <X />
      {t("common.filters.clear")}
    </Button>
  );

  return (
    <>
      <PageHeader title={t("hubadmin.audit.title")} description={t("hubadmin.audit.description")} />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          value={actorInput}
          onChange={(e) => setActorInput(e.target.value)}
          placeholder={t("hubadmin.audit.filter.actor-placeholder")}
          maxLength={TEXT_MAX}
          className="h-8 w-full text-xs sm:w-48"
          aria-label={t("hubadmin.audit.filter.actor")}
        />
        <Select value={v.action ?? ALL} onValueChange={(a) => url.setFilter({ action: a === ALL ? null : a })}>
          <SelectTrigger size="sm" className="w-full sm:w-56" aria-label={t("hubadmin.audit.filter.action")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t("hubadmin.audit.filter.all-actions")}</SelectItem>
            {ADMIN_ACTIONS.map((a) => (
              <SelectItem key={a} value={a}>
                {t(`hubadmin.audit.action.${a}`)} <span className="font-mono text-2xs text-muted-foreground">{a}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          value={targetInput}
          onChange={(e) => setTargetInput(e.target.value)}
          placeholder={t("hubadmin.audit.filter.target-placeholder")}
          maxLength={TEXT_MAX}
          className="h-8 w-full text-xs sm:w-48"
          aria-label={t("hubadmin.audit.filter.target")}
        />
        <TimeRange key={url.resetToken} from={v.from} to={v.to} onChange={(r) => url.setFilter(r)} />
        <div className="flex min-h-8 items-center gap-2">
          <Switch
            id="admin-audit-views"
            size="sm"
            checked={v.views === "1" || v.action === "project.view"}
            disabled={v.action === "project.view"}
            onCheckedChange={(on) => url.setFilter({ views: on ? "1" : null })}
          />
          <Label htmlFor="admin-audit-views" className="text-xs">
            {t("hubadmin.audit.filter.views")}
          </Label>
        </div>
        {(filtered || v.views) && clearButton}
      </div>
      {error && (
        <ErrorState
          className="mb-3"
          message={
            <>
              {error.message}
              {error instanceof HubApiError && error.requestId ? (
                <span className="block font-mono text-xs">{t("hubadmin.error.request-id", { id: error.requestId })}</span>
              ) : null}
            </>
          }
          // Cursor hỏng trên URL: thử lại vô ích -> về trang mới nhất. Lỗi khác (mạng…) giữ nguyên trang đang xem.
          onRetry={() => (isInvalidCursor(error) ? url.setCursor({}) : void refetch())}
        />
      )}
      {empty && (
        <EmptyState
          icon={<ScrollText />}
          title={t(filtered ? "hubadmin.audit.empty-filtered" : "hubadmin.audit.empty")}
          description={v.views === "1" || v.action === "project.view" ? undefined : t("hubadmin.audit.views-hidden")}
          action={filtered ? clearButton : undefined}
        />
      )}
      {/* Lỗi mà chưa có dữ liệu: chỉ hiện hộp lỗi phía trên, không vẽ bảng rỗng. */}
      {!(empty || (error && !data)) && (
        <DataTable
          data={data?.items}
          columns={columns}
          getRowId={(a) => a.id}
          isLoading={isLoading}
          isStale={isPlaceholderData}
          pageSize={false}
          mobile={ADMIN_AUDIT_MOBILE_CARD}
          emptyText={t("hubadmin.audit.empty-filtered")}
          footer={
            <CursorPager
              next={data?.nextCursor}
              prev={data?.prevCursor}
              loading={isPlaceholderData}
              onNext={(c) => url.setCursor({ before: c })}
              onPrev={(c) => url.setCursor({ after: c })}
              onNewest={() => url.setCursor({})}
            />
          }
        />
      )}
    </>
  );
}

export default function AdminAuditRoute() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <AdminAuditView />
    </Suspense>
  );
}
