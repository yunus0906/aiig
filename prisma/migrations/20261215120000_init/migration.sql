-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "adapter_type" AS ENUM ('openai_images', 'custom_http', 'mock');

-- CreateEnum
CREATE TYPE "task_status" AS ENUM ('pending', 'processing', 'completed', 'failed');

-- CreateEnum
CREATE TYPE "task_mode" AS ENUM ('text_to_image', 'image_to_image', 'style');

-- CreateEnum
CREATE TYPE "file_purpose" AS ENUM ('input', 'style_cover', 'output');

-- CreateEnum
CREATE TYPE "test_status" AS ENUM ('success', 'failed');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "username" VARCHAR(64) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(3),
    "ip_hash" VARCHAR(64),
    "user_agent" VARCHAR(255),

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "admin_user_id" UUID,
    "action" VARCHAR(64) NOT NULL,
    "target_type" VARCHAR(32),
    "target_id" VARCHAR(64),
    "meta" JSONB,
    "ip_hash" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_configs" (
    "id" UUID NOT NULL,
    "name" VARCHAR(64) NOT NULL,
    "base_url" TEXT NOT NULL,
    "token_encrypted" TEXT NOT NULL,
    "adapter_type" "adapter_type" NOT NULL,
    "default_model" VARCHAR(128) NOT NULL,
    "timeout_seconds" INTEGER NOT NULL DEFAULT 120,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "extra_config" JSONB,
    "last_test_status" "test_status",
    "last_test_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provider_configs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "api_test_logs" (
    "id" UUID NOT NULL,
    "provider_config_id" UUID NOT NULL,
    "status" "test_status" NOT NULL,
    "http_status" INTEGER,
    "latency_ms" INTEGER NOT NULL,
    "error_code" VARCHAR(64),
    "message" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "api_test_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "styles" (
    "id" UUID NOT NULL,
    "name" VARCHAR(32) NOT NULL,
    "cover_key" TEXT NOT NULL,
    "cover_thumb_key" TEXT,
    "description" VARCHAR(200) NOT NULL DEFAULT '',
    "prompt" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "styles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uploaded_files" (
    "id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "thumb_key" TEXT,
    "purpose" "file_purpose" NOT NULL,
    "mime_type" VARCHAR(64) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "visitor_id" UUID,
    "created_by_admin_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "uploaded_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generation_tasks" (
    "id" UUID NOT NULL,
    "status" "task_status" NOT NULL DEFAULT 'pending',
    "mode" "task_mode" NOT NULL,
    "style_id" UUID,
    "style_name_snapshot" VARCHAR(32),
    "style_prompt_snapshot" TEXT,
    "user_prompt" TEXT NOT NULL DEFAULT '',
    "final_prompt" TEXT NOT NULL,
    "input_image_key" TEXT,
    "output_image_key" TEXT,
    "output_thumb_key" TEXT,
    "model_name" VARCHAR(128) NOT NULL,
    "adapter_type" "adapter_type" NOT NULL,
    "provider_config_id" UUID NOT NULL,
    "provider_task_id" VARCHAR(255),
    "requested_size" VARCHAR(32),
    "error_code" VARCHAR(64),
    "error_message" TEXT,
    "duration_ms" INTEGER,
    "idempotency_key" VARCHAR(128),
    "visitor_id" UUID NOT NULL,
    "ip_hash" VARCHAR(64),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_at" TIMESTAMPTZ(3),
    "locked_by" VARCHAR(64),
    "next_poll_at" TIMESTAMPTZ(3),
    "next_attempt_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "completed_at" TIMESTAMPTZ(3),

    CONSTRAINT "generation_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" VARCHAR(64) NOT NULL,
    "value" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_by" UUID,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "rate_limit_counters" (
    "id" UUID NOT NULL,
    "bucket" VARCHAR(32) NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "rate_limit_counters_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_username_key" ON "admin_users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_token_hash_key" ON "admin_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "admin_sessions_admin_user_id_idx" ON "admin_sessions"("admin_user_id");

-- CreateIndex
CREATE INDEX "admin_sessions_expires_at_idx" ON "admin_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_created_at_idx" ON "admin_audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_admin_user_id_created_at_idx" ON "admin_audit_logs"("admin_user_id", "created_at");

-- CreateIndex
CREATE INDEX "provider_configs_enabled_is_default_idx" ON "provider_configs"("enabled", "is_default");

-- CreateIndex
CREATE INDEX "api_test_logs_provider_config_id_created_at_idx" ON "api_test_logs"("provider_config_id", "created_at");

-- CreateIndex
CREATE INDEX "styles_enabled_sort_order_idx" ON "styles"("enabled", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "uploaded_files_storage_key_key" ON "uploaded_files"("storage_key");

-- CreateIndex
CREATE INDEX "uploaded_files_visitor_id_created_at_idx" ON "uploaded_files"("visitor_id", "created_at");

-- CreateIndex
CREATE INDEX "uploaded_files_purpose_created_at_idx" ON "uploaded_files"("purpose", "created_at");

-- CreateIndex
CREATE INDEX "uploaded_files_sha256_idx" ON "uploaded_files"("sha256");

-- CreateIndex
CREATE INDEX "generation_tasks_status_created_at_idx" ON "generation_tasks"("status", "created_at");

-- CreateIndex
CREATE INDEX "generation_tasks_status_next_poll_at_idx" ON "generation_tasks"("status", "next_poll_at");

-- CreateIndex
CREATE INDEX "generation_tasks_status_locked_at_idx" ON "generation_tasks"("status", "locked_at");

-- CreateIndex
CREATE INDEX "generation_tasks_visitor_id_created_at_idx" ON "generation_tasks"("visitor_id", "created_at");

-- CreateIndex
CREATE INDEX "generation_tasks_style_id_idx" ON "generation_tasks"("style_id");

-- CreateIndex
CREATE INDEX "generation_tasks_created_at_idx" ON "generation_tasks"("created_at");

-- CreateIndex
CREATE INDEX "generation_tasks_provider_task_id_idx" ON "generation_tasks"("provider_task_id");

-- CreateIndex
CREATE INDEX "generation_tasks_output_image_key_idx" ON "generation_tasks"("output_image_key");

-- CreateIndex
CREATE INDEX "generation_tasks_input_image_key_idx" ON "generation_tasks"("input_image_key");

-- CreateIndex
CREATE UNIQUE INDEX "generation_tasks_visitor_id_idempotency_key_key" ON "generation_tasks"("visitor_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "rate_limit_counters_window_start_idx" ON "rate_limit_counters"("window_start");

-- CreateIndex
CREATE UNIQUE INDEX "rate_limit_counters_bucket_key_hash_window_start_key" ON "rate_limit_counters"("bucket", "key_hash", "window_start");

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "api_test_logs" ADD CONSTRAINT "api_test_logs_provider_config_id_fkey" FOREIGN KEY ("provider_config_id") REFERENCES "provider_configs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uploaded_files" ADD CONSTRAINT "uploaded_files_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_tasks" ADD CONSTRAINT "generation_tasks_style_id_fkey" FOREIGN KEY ("style_id") REFERENCES "styles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generation_tasks" ADD CONSTRAINT "generation_tasks_provider_config_id_fkey" FOREIGN KEY ("provider_config_id") REFERENCES "provider_configs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 自定义：全局最多一条默认 AI 配置（部分唯一索引，Prisma Schema 无法表达）
CREATE UNIQUE INDEX "provider_configs_one_default" ON "provider_configs" ("is_default") WHERE "is_default" = true;

-- 自定义：提升 Worker 队列领取效率（部分索引）
CREATE INDEX "generation_tasks_pending_created_at_idx" ON "generation_tasks" ("created_at") WHERE "status" = 'pending';
