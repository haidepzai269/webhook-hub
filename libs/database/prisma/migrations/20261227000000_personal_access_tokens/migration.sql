-- SPEC-mcp-agent story 1 (CAP-1): token cá nhân cho agent.
-- Bảng DANH TÍNH (như users / auth_sessions / alert_preferences): gắn người dùng, không tenant_id, KHÔNG RLS —
-- chỉ qua IdentityRepository. Hub chỉ lưu sha256 của token + prefix.

-- CreateEnum
CREATE TYPE "hub"."PersonalTokenAccess" AS ENUM ('read', 'full');

-- CreateTable
CREATE TABLE "hub"."personal_access_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "token_prefix" VARCHAR(16) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "access" "hub"."PersonalTokenAccess" NOT NULL,
    "expires_at" TIMESTAMPTZ(6),
    "last_used_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "personal_access_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "personal_access_tokens_token_hash_key" ON "hub"."personal_access_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "personal_access_tokens_user_id_created_at_idx" ON "hub"."personal_access_tokens"("user_id", "created_at" DESC);

-- AddForeignKey
ALTER TABLE "hub"."personal_access_tokens" ADD CONSTRAINT "personal_access_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "hub"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Runtime hub_app: DEFAULT PRIVILEGES (AU6) đã cấp cho bảng mới cùng owner; GRANT tường minh cho chắc (idempotent).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hub_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "hub"."personal_access_tokens" TO hub_app;
  END IF;
END
$$;
