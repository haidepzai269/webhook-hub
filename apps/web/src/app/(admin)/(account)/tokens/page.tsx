"use client";

import { useMemo, useState } from "react";

import { Ban, Plus } from "lucide-react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { DataTable, type HubColumn } from "@/components/admin/data-table";
import { FormDialog } from "@/components/admin/form-dialog";
import { TOKEN_MOBILE_CARD } from "@/components/admin/mobile-card-specs";
import { PageHeader } from "@/components/admin/page-header";
import { SecretOnce } from "@/components/admin/secret-once";
import { ErrorState } from "@/components/admin/state";
import { TimeCell } from "@/components/admin/time-cell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { HUB_API_URL } from "@/lib/env";
import { useCreateToken, useRevokeToken, useTokens } from "@/lib/hub/token-queries";
import {
  accessKey,
  DEFAULT_TOKEN_FORM,
  EXPIRY_CHOICES,
  type ExpiryChoice,
  mcpAddCommand,
  type PersonalToken,
  type TokenAccess,
  type TokenForm,
  tokenBody,
  tokenStatus,
  validTokenName,
} from "@/lib/hub/tokens-logic";
import { useT } from "@/lib/i18n/use-t";

const STATUS_VARIANT = { active: "outline", expired: "secondary", revoked: "destructive" } as const;

/** Story 3 spec MCP (CAP-1): token cá nhân — xem, tạo (token đầy đủ hiện một lần), thu hồi. */
export default function TokensPage() {
  const t = useT();
  const tokens = useTokens();
  const { data, error, isLoading } = tokens;
  const create = useCreateToken();
  const revoke = useRevokeToken();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<TokenForm>(DEFAULT_TOKEN_FORM);
  const [rawToken, setRawToken] = useState<string | null>(null);
  const [target, setTarget] = useState<PersonalToken | null>(null);

  const close = (o: boolean) => {
    if (create.isPending) return;
    if (!o) {
      setRawToken(null); // token thô biến mất cùng hộp
      setForm(DEFAULT_TOKEN_FORM);
      create.reset();
    }
    setOpen(o);
  };

  const columns = useMemo<HubColumn<PersonalToken>[]>(
    () => [
      {
        id: "name",
        header: t("page.tokens.col.name"),
        accessorFn: (k) => k.name,
        cell: ({ row }) => <span className="break-all font-medium">{row.original.name}</span>,
        enableHiding: false,
      },
      {
        id: "prefix",
        header: t("page.tokens.col.prefix"),
        enableSorting: false,
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.prefix}…</span>,
      },
      {
        id: "access",
        header: t("page.tokens.col.access"),
        accessorFn: (k) => t(accessKey(k.access)),
        cell: ({ row }) => (
          <Badge size="sm" variant="secondary">
            {t(accessKey(row.original.access))}
          </Badge>
        ),
      },
      {
        id: "expires",
        header: t("page.tokens.col.expires"),
        accessorFn: (k) => k.expiresAt ?? "",
        cell: ({ row }) =>
          row.original.expiresAt ? (
            <TimeCell iso={row.original.expiresAt} mode="absolute" seconds={false} />
          ) : (
            <span className="text-xs">{t("page.tokens.expiry.never")}</span>
          ),
      },
      {
        id: "lastUsed",
        header: t("page.tokens.col.last-used"),
        accessorFn: (k) => k.lastUsedAt ?? "",
        cell: ({ row }) =>
          row.original.lastUsedAt ? (
            <TimeCell iso={row.original.lastUsedAt} />
          ) : (
            <span className="text-xs">{t("page.tokens.never-used")}</span>
          ),
      },
      {
        id: "status",
        header: t("common.status"),
        accessorFn: (k) => t(`page.tokens.status.${tokenStatus(k)}`),
        cell: ({ row }) => {
          const s = tokenStatus(row.original);
          return <Badge variant={STATUS_VARIANT[s]}>{t(`page.tokens.status.${s}`)}</Badge>;
        },
      },
      {
        id: "actions",
        header: "",
        enableHiding: false,
        enableSorting: false,
        cell: ({ row }) =>
          !row.original.revokedAt && (
            <div className="text-right">
              <Button size="sm" variant="ghost" onClick={() => setTarget(row.original)}>
                <Ban />
                {t("page.tokens.revoke")}
              </Button>
            </div>
          ),
      },
    ],
    [t],
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validTokenName(form.name)) return;
    create.mutate(tokenBody(form), {
      onSuccess: (r) => setRawToken(r.token),
      onError: (err) => toast.error(t("page.tokens.create-failed", { message: err.message })),
    });
  };

  return (
    <>
      <PageHeader
        title={t("page.tokens.title")}
        description={t("page.tokens.description")}
        actions={
          <Button onClick={() => setOpen(true)}>
            <Plus />
            {t("page.tokens.create")}
          </Button>
        }
      />
      {error && (
        <ErrorState
          className="mb-3"
          message={t("page.tokens.load-error", { message: error.message })}
          onRetry={() => void tokens.refetch()}
        />
      )}
      {/* Tải lại nền lỗi mà đã có dữ liệu thì giữ bảng — vẫn thấy và thu hồi được token. */}
      {(data || !error) && (
        <DataTable
          data={data}
          columns={columns}
          getRowId={(k) => k.id}
          isLoading={isLoading}
          pageSize={false}
          mobile={TOKEN_MOBILE_CARD}
          emptyText={t("page.tokens.empty")}
          rowClassName={(k) => (tokenStatus(k) === "active" ? undefined : "opacity-60")}
        />
      )}

      <FormDialog
        open={open}
        onOpenChange={close}
        title={t("page.tokens.create")}
        description={t("page.tokens.dialog.description")}
        formId="token-form"
        submitting={create.isPending}
        submittingLabel={t("common.creating")}
        submitLabel={t("page.tokens.create-submit")}
        submitDisabled={!validTokenName(form.name)}
        footer={
          rawToken ? (
            <Button type="button" onClick={() => close(false)}>
              {t("page.tokens.copied-close")}
            </Button>
          ) : undefined
        }
      >
        {rawToken ? (
          <div className="flex min-w-0 flex-col gap-3">
            <SecretOnce title={t("page.tokens.once.title")} value={rawToken} copyLabel={t("page.tokens.once.copy")} />
            <SecretOnce
              title={t("page.tokens.once.command-title")}
              value={mcpAddCommand(HUB_API_URL, rawToken)}
              copyLabel={t("page.tokens.once.command-copy")}
            />
          </div>
        ) : (
          <form id="token-form" noValidate autoComplete="off" onSubmit={submit}>
            <FieldGroup className="gap-4">
              <Field className="gap-1.5">
                <FieldLabel htmlFor="token-name">{t("page.tokens.field.name")}</FieldLabel>
                <Input
                  id="token-name"
                  name="hub-personal-token-name"
                  autoComplete="off"
                  maxLength={100}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                />
                <FieldDescription>{t("page.tokens.field.name-hint")}</FieldDescription>
              </Field>
              <Field className="gap-1.5">
                <FieldLabel>{t("page.tokens.field.access")}</FieldLabel>
                <RadioGroup
                  aria-label={t("page.tokens.field.access")}
                  value={form.access}
                  onValueChange={(access) => setForm((f) => ({ ...f, access: access as TokenAccess }))}
                >
                  {(["read", "full"] as const).map((a) => (
                    <label key={a} className="flex cursor-pointer items-center gap-2 text-sm">
                      <RadioGroupItem value={a} />
                      <span>{t(accessKey(a))}</span>
                      <span className="text-muted-foreground text-xs">— {t(`page.tokens.access.${a}-hint`)}</span>
                    </label>
                  ))}
                </RadioGroup>
              </Field>
              <Field className="gap-1.5">
                <FieldLabel>{t("page.tokens.field.expires")}</FieldLabel>
                <RadioGroup
                  aria-label={t("page.tokens.field.expires")}
                  value={form.expiry}
                  onValueChange={(expiry) => setForm((f) => ({ ...f, expiry: expiry as ExpiryChoice }))}
                >
                  {EXPIRY_CHOICES.map((c) => (
                    <label key={c.value} className="flex cursor-pointer items-center gap-2 text-sm">
                      <RadioGroupItem value={c.value} />
                      <span>{t(c.labelKey)}</span>
                    </label>
                  ))}
                </RadioGroup>
              </Field>
            </FieldGroup>
          </form>
        )}
      </FormDialog>

      <ConfirmDialog
        open={Boolean(target)}
        onOpenChange={(o) => !o && setTarget(null)}
        title={t("page.tokens.revoke-confirm", { name: target?.name ?? "" })}
        description={t("page.tokens.revoke-warning", { prefix: target?.prefix ?? "" })}
        confirmLabel={t("page.tokens.revoke")}
        destructive
        pending={revoke.isPending}
        onConfirm={() => {
          if (!target) return;
          revoke.mutate(target.id, {
            onSuccess: () => {
              toast.success(t("page.tokens.revoked"));
              setTarget(null);
            },
            onError: (err) => toast.error(t("page.tokens.revoke-failed", { message: err.message })),
          });
        }}
      />
    </>
  );
}
