-- Admin console S1 (SPEC-admin-console §3.1, ADR-0277/0280): nhật ký admin APPEND-ONLY, CHỈ admin đọc.
-- Thay `operator.access` ghi vào audit_logs của tenant (owner đọc được -> lộ "admin đã vào project").
-- KHÔNG có tenant_id và KHÔNG RLS (cố ý, ADR-0280): bản ghi mô tả hành động xuyên project của hub; gắn tenant_id sẽ
-- đặt nó dưới policy tenant_isolation và cho owner đọc qua TenantScopedRepository. Truy cập chỉ qua AdminAuditRepository.
-- Bảng mới -> không đụng bảng nóng, không cần lock_timeout.

CREATE TABLE "hub"."admin_audit_log" (
    "id"                BIGSERIAL    NOT NULL,
    "at"                TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "actor_id"          UUID         NOT NULL,
    "action"            VARCHAR(48)  NOT NULL,
    "target_kind"       VARCHAR(16)  NOT NULL,
    "target_user_id"    UUID         NULL,
    -- KHÔNG FK: project có thể bị xoá, nhật ký phải sống.
    "target_project_id" UUID         NULL,
    "target_label"      VARCHAR(255) NOT NULL,
    "reason"            TEXT         NULL,
    "meta"              JSONB        NOT NULL DEFAULT '{}',
    "request_id"        VARCHAR(128) NULL,
    "ip"                VARCHAR(45)  NULL,
    CONSTRAINT "admin_audit_log_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admin_audit_log_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "hub"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "admin_audit_log_action_check" CHECK ("action" ~ '^[a-z]+(\.[a-z_]+)+$'),
    CONSTRAINT "admin_audit_log_reason_check" CHECK ("reason" IS NULL OR length(btrim("reason")) >= 10)
);

CREATE INDEX "admin_audit_log_at_id_idx" ON "hub"."admin_audit_log" ("at" DESC, "id" DESC);
CREATE INDEX "admin_audit_log_actor_id_at_idx" ON "hub"."admin_audit_log" ("actor_id", "at" DESC);
CREATE INDEX "admin_audit_log_target_user_idx" ON "hub"."admin_audit_log" ("target_user_id", "at" DESC) WHERE "target_user_id" IS NOT NULL;
CREATE INDEX "admin_audit_log_target_project_idx" ON "hub"."admin_audit_log" ("target_project_id", "at" DESC) WHERE "target_project_id" IS NOT NULL;
CREATE INDEX "admin_audit_log_action_idx" ON "hub"."admin_audit_log" ("action", "at" DESC);

-- Append-only, BA lớp (đủ cả ba vì ALTER DEFAULT PRIVILEGES của 20261011110000_rls_hub_app cấp THỪA UPDATE/DELETE):
-- (1) quyền: thu hồi UPDATE/DELETE/TRUNCATE rồi chỉ cấp SELECT, INSERT (+ sequence của id) — idempotent.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hub_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "hub"."admin_audit_log" FROM hub_app;
    GRANT SELECT, INSERT ON TABLE "hub"."admin_audit_log" TO hub_app;
    REVOKE UPDATE ON SEQUENCE "hub"."admin_audit_log_id_seq" FROM hub_app;
    GRANT USAGE, SELECT ON SEQUENCE "hub"."admin_audit_log_id_seq" TO hub_app;
  END IF;
END
$$;

-- (2) trigger row-level chặn UPDATE/DELETE; (3) trigger statement-level chặn TRUNCATE (row-level KHÔNG chặn TRUNCATE).
CREATE OR REPLACE FUNCTION "hub"."admin_audit_log_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'hub.admin_audit_log là bảng chỉ ghi thêm (% bị chặn)', TG_OP;
END
$$;

CREATE TRIGGER "admin_audit_log_no_update_delete"
  BEFORE UPDATE OR DELETE ON "hub"."admin_audit_log"
  FOR EACH ROW EXECUTE FUNCTION "hub"."admin_audit_log_append_only"();

CREATE TRIGGER "admin_audit_log_no_truncate"
  BEFORE TRUNCATE ON "hub"."admin_audit_log"
  FOR EACH STATEMENT EXECUTE FUNCTION "hub"."admin_audit_log_append_only"();
