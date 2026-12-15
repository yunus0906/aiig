/**
 * 数据清理（W19 §10）。
 * 用法：pnpm cleanup [--dry-run]
 * 顺序：先删对象再删记录；输入图只在无任务引用时删除。
 */
import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { getSettings } from '@/lib/settings';
import { getStorage } from '@/lib/storage';

const DRY_RUN = process.argv.includes('--dry-run');
const AUDIT_RETENTION_DAYS = 180;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

async function main() {
  const settings = await getSettings();
  const retentionCutoff = daysAgo(settings.retentionDays);
  const storage = getStorage();

  const stats = {
    dryRun: DRY_RUN,
    sessions: 0,
    rateLimits: 0,
    testLogs: 0,
    auditLogs: 0,
    tasks: 0,
    outputObjects: 0,
    inputFiles: 0,
    failures: 0,
  };

  stats.sessions = DRY_RUN
    ? await prisma.adminSession.count({ where: { expiresAt: { lt: new Date() } } })
    : (await prisma.adminSession.deleteMany({ where: { expiresAt: { lt: new Date() } } })).count;

  stats.rateLimits = DRY_RUN
    ? await prisma.rateLimitCounter.count({ where: { windowStart: { lt: daysAgo(1) } } })
    : (
        await prisma.rateLimitCounter.deleteMany({
          where: { windowStart: { lt: daysAgo(1) } },
        })
      ).count;

  stats.testLogs = DRY_RUN
    ? await prisma.apiTestLog.count({ where: { createdAt: { lt: daysAgo(AUDIT_RETENTION_DAYS) } } })
    : (
        await prisma.apiTestLog.deleteMany({
          where: { createdAt: { lt: daysAgo(AUDIT_RETENTION_DAYS) } },
        })
      ).count;

  stats.auditLogs = DRY_RUN
    ? await prisma.adminAuditLog.count({
        where: { createdAt: { lt: daysAgo(AUDIT_RETENTION_DAYS) } },
      })
    : (
        await prisma.adminAuditLog.deleteMany({
          where: { createdAt: { lt: daysAgo(AUDIT_RETENTION_DAYS) } },
        })
      ).count;

  const expiredTasks = await prisma.generationTask.findMany({
    where: {
      status: { in: ['completed', 'failed'] },
      createdAt: { lt: retentionCutoff },
    },
    select: { id: true, outputImageKey: true, outputThumbKey: true },
    take: DRY_RUN ? 20 : undefined,
  });

  stats.tasks = DRY_RUN
    ? await prisma.generationTask.count({
        where: { status: { in: ['completed', 'failed'] }, createdAt: { lt: retentionCutoff } },
      })
    : expiredTasks.length;

  if (DRY_RUN) {
    for (const task of expiredTasks) {
      logger.info(
        {
          taskId: task.id,
          outputImageKey: task.outputImageKey,
          outputThumbKey: task.outputThumbKey,
        },
        'cleanup dry-run task sample',
      );
    }
  }

  for (const task of expiredTasks) {
    const keys = [task.outputImageKey, task.outputThumbKey].filter((key): key is string =>
      Boolean(key),
    );

    if (!DRY_RUN) {
      for (const key of keys) {
        try {
          await storage.delete(key);
          stats.outputObjects += 1;
        } catch (error) {
          stats.failures += 1;
          logger.warn({ err: error, taskId: task.id, key }, 'cleanup delete object failed');
        }
      }

      await prisma.$transaction([
        prisma.uploadedFile.deleteMany({ where: { storageKey: { in: keys } } }),
        prisma.generationTask.delete({ where: { id: task.id } }),
      ]);
    } else {
      stats.outputObjects += keys.length;
    }
  }

  // 输入图：超过保留期且没有任何任务引用
  const inputFiles = await prisma.uploadedFile.findMany({
    where: { purpose: 'input', createdAt: { lt: retentionCutoff } },
    select: { id: true, storageKey: true, thumbKey: true },
    take: DRY_RUN ? 500 : undefined,
  });

  for (const file of inputFiles) {
    const referenced = await prisma.generationTask.findFirst({
      where: { inputImageKey: file.storageKey },
      select: { id: true },
    });
    if (referenced) continue;

    if (!DRY_RUN) {
      for (const key of [file.storageKey, file.thumbKey].filter((key): key is string => Boolean(key))) {
        try {
          await storage.delete(key);
        } catch (error) {
          stats.failures += 1;
          logger.warn({ err: error, fileId: file.id, key }, 'cleanup delete input failed');
        }
      }
      await prisma.uploadedFile.delete({ where: { id: file.id } });
    }
    stats.inputFiles += 1;
  }

  logger.info(stats, DRY_RUN ? 'cleanup dry-run finished' : 'cleanup finished');
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (error) => {
    logger.error({ err: error }, 'cleanup failed');
    await prisma.$disconnect();
    process.exit(1);
  });