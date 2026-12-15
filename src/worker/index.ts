import { hostname } from 'node:os';

import { hashIdentifier } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { getEnv } from '@/lib/env';
import { logger } from '@/lib/logger';

import { executeTask, pollTask } from '@/lib/generation/execute';
import {
  claimPendingTasks,
  claimPollTasks,
  failOverdueTasks,
  recoverStuckTasks,
  releaseWorkerTasks,
} from '@/lib/generation/queue';

/**
 * Worker 主循环（W10 §8）。
 * 单进程可跑多实例：任务领取靠 SKIP LOCKED，实例之间不会重复执行。
 */

const WORKER_ID = `${hostname()}:${process.pid}`;
const HEARTBEAT_KEY = `worker.heartbeat.${hashIdentifier(WORKER_ID).slice(0, 32)}`;
const HEARTBEAT_INTERVAL_MS = 10_000;
const SHUTDOWN_GRACE_MS = 30_000;

const inflight = new Map<string, Promise<void>>();
let stopping = false;
let lastHeartbeat = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function writeHeartbeat(): Promise<void> {
  try {
    const now = new Date().toISOString();
    await Promise.all([
      prisma.systemSetting.upsert({
        where: { key: 'worker.lastSeenAt' },
        update: { value: now },
        create: { key: 'worker.lastSeenAt', value: now },
      }),
      // 每个 Worker 独立心跳，崩溃恢复时据此判断 locked_by 是否还活着。
      prisma.systemSetting.upsert({
        where: { key: HEARTBEAT_KEY },
        update: { value: now },
        create: { key: HEARTBEAT_KEY, value: now },
      }),
    ]);
  } catch (error) {
    logger.warn({ err: error }, 'worker heartbeat failed');
  }
}

function track(taskId: string, promise: Promise<void>): void {
  inflight.set(taskId, promise);
  void promise.finally(() => {
    inflight.delete(taskId);
  });
}

async function runOnce(concurrency: number): Promise<void> {
  const slots = concurrency - inflight.size;
  if (slots <= 0) return;

  const pending = await claimPendingTasks(slots, WORKER_ID);
  for (const task of pending) {
    track(task.id, executeTask(task));
  }

  const freeAfterClaim = concurrency - inflight.size;
  if (freeAfterClaim <= 0) return;

  const polling = await claimPollTasks(freeAfterClaim, WORKER_ID);
  for (const task of polling) {
    track(task.id, pollTask(task));
  }
}

async function mainLoop(): Promise<void> {
  const env = getEnv();
  const concurrency = env.WORKER_CONCURRENCY;
  const interval = env.WORKER_POLL_INTERVAL_MS;

  logger.info({ workerId: WORKER_ID, concurrency, interval }, 'worker started');

  let lastRecovery = 0;

  while (!stopping) {
    try {
      const now = Date.now();

      if (now - lastRecovery > 30_000) {
        await recoverStuckTasks(env.WORKER_LOCK_TIMEOUT_MS);
        await failOverdueTasks(env.MAX_TASK_SECONDS);
        lastRecovery = now;
      }

      if (now - lastHeartbeat > HEARTBEAT_INTERVAL_MS) {
        await writeHeartbeat();
        lastHeartbeat = now;
      }

      await runOnce(concurrency);
    } catch (error) {
      logger.error({ err: error }, 'worker tick failed');
    }

    await sleep(interval);
  }

  logger.info({ inflight: inflight.size }, 'worker stopping, waiting for running tasks');
  const grace = sleep(SHUTDOWN_GRACE_MS);
  await Promise.race([Promise.allSettled([...inflight.values()]), grace]);

  try {
    await releaseWorkerTasks(WORKER_ID);
  } catch (error) {
    logger.error({ err: error }, 'failed to release tasks on shutdown');
  }

  await prisma.$disconnect();
  logger.info('worker stopped');
  process.exit(0);
}

function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, 'shutdown signal received');
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

mainLoop().catch(async (error) => {
  logger.fatal({ err: error }, 'worker crashed');
  await prisma.$disconnect();
  process.exit(1);
});