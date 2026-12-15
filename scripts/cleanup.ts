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
    styleCovers: 0,
    workerHeartbeats: 0,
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

  stats.workerHeartbeats = DRY_RUN
    ? await prisma.systemSetting.count({
        where: { key: { startsWith: 'worker.heartbeat.' }, updatedAt: { lt: daysAgo(7) } },
      })
    : (
        await prisma.systemSetting.deleteMany({
          where: { key: { startsWith: 'worker.heartbeat.' }, updatedAt: { lt: daysAgo(7) } },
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
    : 0;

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
      let failed = false;
      for (const key of keys) {
        try {
          await storage.delete(key);
          stats.outputObjects += 1;
        } catch (error) {
          failed = true;
          stats.failures += 1;
          logger.warn({ err: error, taskId: task.id, key }, 'cleanup delete object failed');
        }
      }

      // 对象删除失败时保留任务，下一次清理可重试，避免产生不可回收的孤儿对象。
      if (failed) continue;

      await prisma.$transaction([
        prisma.uploadedFile.deleteMany({ where: { storageKey: { in: keys } } }),
        prisma.generationTask.delete({ where: { id: task.id } }),
      ]);
      stats.tasks += 1;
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
      let failed = false;
      for (const key of [file.storageKey, file.thumbKey].filter((key): key is string => Boolean(key))) {
        try {
          await storage.delete(key);
        } catch (error) {
          failed = true;
          stats.failures += 1;
          logger.warn({ err: error, fileId: file.id, key }, 'cleanup delete input failed');
        }
      }
      if (failed) continue;
      await prisma.uploadedFile.delete({ where: { id: file.id } });
    }
    stats.inputFiles += 1;
  }

  // 未被任何风格引用的封面上传（上传后放弃保存/替换后残留）。
  const styles = await prisma.style.findMany({
    select: { coverKey: true, coverThumbKey: true },
  });
  const referencedCovers = new Set<string>();
  for (const style of styles) {
    referencedCovers.add(style.coverKey);
    if (style.coverThumbKey) referencedCovers.add(style.coverThumbKey);
  }

  const coverFiles = await prisma.uploadedFile.findMany({
    where: { purpose: 'style_cover', createdAt: { lt: retentionCutoff } },
    select: { id: true, storageKey: true, thumbKey: true },
    take: DRY_RUN ? 200 : undefined,
  });

  for (const file of coverFiles) {
    if (referencedCovers.has(file.storageKey)) continue;
    if (file.thumbKey && referencedCovers.has(file.thumbKey)) continue;

    if (!DRY_RUN) {
      let failed = false;
      for (const key of [file.storageKey, file.thumbKey].filter((key): key is string => Boolean(key))) {
        try {
          await storage.delete(key);
        } catch (error) {
          failed = true;
          stats.failures += 1;
          logger.warn({ err: error, fileId: file.id, key }, 'cleanup delete style cover failed');
        }
      }
      if (failed) continue;
      await prisma.uploadedFile.delete({ where: { id: file.id } });
    }
    stats.styleCovers += 1;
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