-- 异步轮询连续失败计数：轮询失败不退化为 pending，避免 Worker 重新提交上游任务。
ALTER TABLE "generation_tasks" ADD COLUMN "poll_attempts" INTEGER NOT NULL DEFAULT 0;
