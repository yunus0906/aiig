import { Prisma, type GenerationTask } from '@prisma/client';

import { prisma } from '@/lib/db';
import { ERROR_DEFINITIONS, type ErrorCode } from '@/lib/http/errors';
import { logger } from '@/lib/logger';

/**
 * 数据库队列（W10 §6 / §7）。
 * 领取用 FOR UPDATE SKIP LOCKED，多实例安全；所有状态推进都只改一条任务记录。
 */

export const RETRY_DELAYS_MS = [5_000, 20_000] as const;
export const MAX_ATTEMPTS = 3;

/** 轮询失败的退避间隔：第 1 次 5s，第 2 次 20s，第 3 次直接失败。 */
export const POLL_RETRY_DELAYS_MS = [5_000, 20_000] as const;
export const MAX_POLL_ATTEMPTS = 3;

export async function claimPendingTasks(limit: number, workerId: string): Promise<GenerationTask[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    WITH picked AS (
      SELECT id FROM generation_tasks
      WHERE status = 'pending'
        AND (next_attempt_at IS NULL OR next_attempt_at <= now())
      ORDER BY created_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE generation_tasks t
    SET status = 'processing',
        locked_at = now(),
        locked_by = ${workerId},
        attempts = attempts + 1,
        updated_at = now()
    FROM picked
    WHERE t.id = picked.id
    RETURNING t.id
  `);

  if (rows.length === 0) return [];
  return prisma.generationTask.findMany({ where: { id: { in: rows.map((row) => row.id) } } });
}

/** 领取需要轮询的异步任务（不增加 attempts，只加锁）。 */
export async function claimPollTasks(
  limit: number,
  workerId: string,
): Promise<GenerationTask[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
    WITH picked AS (
      SELECT id FROM generation_tasks
      WHERE status = 'processing'
        AND provider_task_id IS NOT NULL
        AND next_poll_at IS NOT NULL
        AND next_poll_at <= now()
        AND (locked_at IS NULL)
      ORDER BY next_poll_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE generation_tasks t
    SET locked_at = now(),
        locked_by = ${workerId},
        updated_at = now()
    FROM picked
    WHERE t.id = picked.id
    RETURNING t.id
  `);

  if (rows.length === 0) return [];
  return prisma.generationTask.findMany({ where: { id: { in: rows.map((row) => row.id) } } });
}

export function retryDelayMs(attempts: number): number {
  const index = Math.max(0, Math.min(RETRY_DELAYS_MS.length - 1, attempts - 1));
  return RETRY_DELAYS_MS[index] ?? 5_000;
}

export function shouldRetry(attempts: number, retryable = true): boolean {
  return retryable && attempts < MAX_ATTEMPTS;
}

export function pollRetryDelayMs(failedCount: number): number {
  const index = Math.max(0, Math.min(POLL_RETRY_DELAYS_MS.length - 1, failedCount - 1));
  return POLL_RETRY_DELAYS_MS[index] ?? 5_000;
}

/** 第 n 次轮询失败后是否还应重试（连续 3 次失败即终态）。 */
export function shouldRetryPoll(pollAttempts: number): boolean {
  return pollAttempts + 1 < MAX_POLL_ATTEMPTS;
}

function messageFor(code: ErrorCode): string {
  return ERROR_DEFINITIONS[code].message.slice(0, 500);
}

export async function markPendingRetry(
  task: GenerationTask,
  code: ErrorCode,
  delayMs: number,
): Promise<void> {
  await prisma.generationTask.update({
    where: { id: task.id },
    data: {
      status: 'pending',
      errorCode: code,
      errorMessage: messageFor(code).slice(0, 500),
      nextAttemptAt: new Date(Date.now() + delayMs),
      pollAttempts: 0,
      lockedAt: null,
      lockedBy: null,
    },
  });

  logger.warn(
    { taskId: task.id, code, attempt: task.attempts, delayMs },
    'generation task scheduled for retry',
  );
}

/**
 * 轮询请求失败：保持 processing 与 provider_task_id，只清锁并安排下一次轮询。
 * 绝不改回 pending，避免 Worker 把已提交的上游任务重新提交一次。
 */
export async function schedulePollRetry(
  task: GenerationTask,
  code: ErrorCode,
  delayMs: number,
): Promise<void> {
  await prisma.generationTask.update({
    where: { id: task.id },
    data: {
      pollAttempts: { increment: 1 },
      nextPollAt: new Date(Date.now() + delayMs),
      errorCode: code,
      errorMessage: messageFor(code).slice(0, 500),
      lockedAt: null,
      lockedBy: null,
    },
  });

  logger.warn(
    { taskId: task.id, code, pollAttempt: task.pollAttempts + 1, delayMs },
    'generation poll scheduled for retry',
  );
}

export async function markTaskFailed(
  task: GenerationTask,
  code: ErrorCode,
  message?: string,
): Promise<void> {
  const finishedAt = new Date();
  await prisma.generationTask.update({
    where: { id: task.id },
    data: {
      status: 'failed',
      errorCode: code,
      errorMessage: (message ?? messageFor(code)).slice(0, 500),
      completedAt: finishedAt,
      durationMs: finishedAt.getTime() - task.createdAt.getTime(),
      pollAttempts: 0,
      lockedAt: null,
      lockedBy: null,
      nextPollAt: null,
    },
  });

  logger.warn({ taskId: task.id, code, attempt: task.attempts }, 'generation task failed');
}

export async function markTaskCompleted(
  task: GenerationTask,
  output: { imageKey: string; thumbKey: string },
): Promise<void> {
  const finishedAt = new Date();
  await prisma.generationTask.update({
    where: { id: task.id },
    data: {
      status: 'completed',
      outputImageKey: output.imageKey,
      outputThumbKey: output.thumbKey,
      completedAt: finishedAt,
      durationMs: finishedAt.getTime() - task.createdAt.getTime(),
      errorCode: null,
      errorMessage: null,
      pollAttempts: 0,
      lockedAt: null,
      lockedBy: null,
      nextPollAt: null,
    },
  });

  logger.info(
    {
      taskId: task.id,
      mode: task.mode,
      adapterType: task.adapterType,
      model: task.modelName,
      attempt: task.attempts,
      status: 'completed',
      durationMs: finishedAt.getTime() - task.createdAt.getTime(),
    },
    'generation task completed',
  );
}

/**
 * 锁超时恢复（W10 §8）：
 * - 无 provider_task_id：回到 pending，等待重试；超过次数直接失败。
 * - 已有 provider_task_id：只清锁，交给轮询流程继续，避免向上游重复提交。
 */
export async function recoverStuckTasks(lockTimeoutMs: number): Promise<number> {
  const cutoff = new Date(Date.now() - lockTimeoutMs);

  const stuck = await prisma.generationTask.findMany({
    where: { status: 'processing', lockedAt: { lt: cutoff } },
    select: { id: true, attempts: true, providerTaskId: true, createdAt: true },
  });

  let recovered = 0;
  for (const task of stuck) {
    if (task.providerTaskId) {
      await prisma.generationTask.update({
        where: { id: task.id },
        data: { lockedAt: null, lockedBy: null, nextPollAt: new Date() },
      });
    } else if (task.attempts >= MAX_ATTEMPTS) {
      await prisma.generationTask.update({
        where: { id: task.id },
        data: {
          status: 'failed',
          errorCode: 'PROVIDER_TIMEOUT',
          errorMessage: '任务执行超时，请重试',
          completedAt: new Date(),
          durationMs: Date.now() - task.createdAt.getTime(),
          lockedAt: null,
          lockedBy: null,
        },
      });
    } else {
      await prisma.generationTask.update({
        where: { id: task.id },
        data: {
          status: 'pending',
          errorCode: 'PROVIDER_TIMEOUT',
          nextAttemptAt: new Date(),
          pollAttempts: 0,
          lockedAt: null,
          lockedBy: null,
        },
      });
    }
    recovered += 1;
  }

  if (recovered > 0) logger.warn({ recovered }, 'recovered stuck generation tasks');
  return recovered;
}

/** 总时限兜底：排队或执行超过 MAX_TASK_SECONDS 直接失败。 */
export async function failOverdueTasks(maxTaskSeconds: number): Promise<number> {
  const cutoff = new Date(Date.now() - maxTaskSeconds * 1000);
  const result = await prisma.generationTask.updateMany({
    where: {
      status: { in: ['pending', 'processing'] },
      createdAt: { lt: cutoff },
    },
    data: {
      status: 'failed',
      errorCode: 'PROVIDER_TIMEOUT',
      errorMessage: '生成超时，请重试',
      completedAt: new Date(),
      lockedAt: null,
      lockedBy: null,
      nextPollAt: null,
    },
  });

  if (result.count > 0) logger.warn({ count: result.count }, 'failed overdue generation tasks');
  return result.count;
}