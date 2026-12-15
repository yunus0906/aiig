import { Prisma, type GenerationTask } from '@prisma/client';

import { prisma } from '@/lib/db';
import { hashIdentifier } from '@/lib/crypto/hash';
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
 * Worker 优雅退出：释放本实例持有的任务锁。
 * - 已有 provider_task_id：保留 processing，只清锁并立即安排轮询。
 * - 无 provider_task_id：回到 pending 等待其他实例重试；超过次数直接失败。
 */
export async function releaseWorkerTasks(workerId: string): Promise<number> {
  const tasks = await prisma.generationTask.findMany({
    where: { status: 'processing', lockedBy: workerId },
    select: { id: true, attempts: true, providerTaskId: true, createdAt: true },
  });

  for (const task of tasks) {
    if (task.providerTaskId) {
      await prisma.generationTask.update({
        where: { id: task.id },
        data: { lockedAt: null, lockedBy: null, nextPollAt: new Date() },
      });
      continue;
    }

    if (task.attempts >= MAX_ATTEMPTS) {
      const finishedAt = new Date();
      await prisma.generationTask.update({
        where: { id: task.id },
        data: {
          status: 'failed',
          errorCode: 'PROVIDER_TIMEOUT',
          errorMessage: '任务执行超时，请重试',
          completedAt: finishedAt,
          durationMs: finishedAt.getTime() - task.createdAt.getTime(),
          pollAttempts: 0,
          lockedAt: null,
          lockedBy: null,
        },
      });
      continue;
    }

    await prisma.generationTask.update({
      where: { id: task.id },
      data: {
        status: 'pending',
        nextAttemptAt: new Date(),
        pollAttempts: 0,
        lockedAt: null,
        lockedBy: null,
      },
    });
  }

  if (tasks.length > 0) {
    logger.warn({ workerId, released: tasks.length }, 'released tasks on worker shutdown');
  }
  return tasks.length;
}

/**
 * 锁超时与 Worker 崩溃恢复（W10 §8）：
 * - Worker 每 10 秒写入独立心跳，超过 60 秒未更新视为已崩溃；
 * - 崩溃实例锁定的任务立即回收（至少等待 60 秒避免刚领取的任务被误回收）；
 * - 无 provider_task_id：回到 pending；已有 provider_task_id：只清锁继续轮询。
 */
export async function recoverStuckTasks(lockTimeoutMs: number): Promise<number> {
  const now = Date.now();
  const tasks = await prisma.generationTask.findMany({
    where: { status: 'processing', lockedAt: { not: null } },
    select: { id: true, attempts: true, providerTaskId: true, createdAt: true, lockedAt: true, lockedBy: true },
  });

  if (tasks.length === 0) return 0;

  const heartbeatRows = await prisma.systemSetting.findMany({
    where: { key: { startsWith: 'worker.heartbeat.' } },
    select: { key: true, value: true },
  });
  const heartbeats = new Map<string, number>();
  for (const row of heartbeatRows) {
    if (typeof row.value === 'string') {
      const time = new Date(row.value).getTime();
      if (Number.isFinite(time)) heartbeats.set(row.key, time);
    }
  }

  const graceMs = Math.min(60_000, lockTimeoutMs);
  let recovered = 0;

  for (const task of tasks) {
    const lockAge = task.lockedAt ? now - task.lockedAt.getTime() : Number.POSITIVE_INFINITY;

    if (task.lockedBy) {
      const heartbeatKey = `worker.heartbeat.${hashIdentifier(task.lockedBy).slice(0, 32)}`;
      const lastSeen = heartbeats.get(heartbeatKey);
      const alive = lastSeen !== undefined && now - lastSeen <= 60_000;
      if (alive) continue;
    }

    // 刚领取的任务给一个短暂宽限期，避免心跳写入延迟导致误回收。
    if (lockAge < graceMs) continue;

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
          durationMs: now - task.createdAt.getTime(),
          pollAttempts: 0,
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