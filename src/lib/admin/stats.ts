import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { startOfDay } from 'date-fns';

import { prisma } from '@/lib/db';

/** 仪表盘统计（W16 §3.1）。全部实时查询，不做缓存。 */

const TZ = 'Asia/Shanghai';

export type AdminStats = {
  provider: {
    configured: boolean;
    enabled: boolean;
    name: string | null;
    model: string | null;
    lastTestStatus: 'success' | 'failed' | null;
    lastTestAt: string | null;
  };
  styles: { total: number; enabled: number };
  tasks: {
    total: number;
    today: number;
    completed7d: number;
    failed7d: number;
    successRate7d: number | null;
    avgDurationMs7d: number | null;
  };
  worker: { lastSeenAt: string | null; healthy: boolean };
  recentTasks: {
    id: string;
    status: 'pending' | 'processing' | 'completed' | 'failed';
    mode: 'style' | 'text_to_image' | 'image_to_image';
    styleName: string | null;
    model: string;
    durationMs: number | null;
    createdAt: string;
  }[];
};

export function shanghaiDayStart(now = new Date()): Date {
  return fromZonedTime(startOfDay(toZonedTime(now, TZ)), TZ);
}

export async function getAdminStats(): Promise<AdminStats> {
  const now = new Date();
  const todayStart = shanghaiDayStart(now);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    provider,
    styleTotal,
    styleEnabled,
    taskTotal,
    taskToday,
    completed7d,
    failed7d,
    avgDuration,
    workerRow,
    recent,
  ] = await Promise.all([
    prisma.providerConfig.findFirst({
      where: { isDefault: true },
      select: {
        name: true,
        enabled: true,
        defaultModel: true,
        lastTestStatus: true,
        lastTestAt: true,
      },
    }),
    prisma.style.count(),
    prisma.style.count({ where: { enabled: true } }),
    prisma.generationTask.count(),
    prisma.generationTask.count({ where: { createdAt: { gte: todayStart } } }),
    prisma.generationTask.count({
      where: { status: 'completed', completedAt: { gte: weekAgo } },
    }),
    prisma.generationTask.count({
      where: { status: 'failed', createdAt: { gte: weekAgo } },
    }),
    prisma.generationTask.aggregate({
      where: { status: 'completed', completedAt: { gte: weekAgo }, durationMs: { not: null } },
      _avg: { durationMs: true },
    }),
    prisma.systemSetting.findUnique({
      where: { key: 'worker.lastSeenAt' },
      select: { value: true },
    }),
    prisma.generationTask.findMany({
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        status: true,
        mode: true,
        styleNameSnapshot: true,
        modelName: true,
        durationMs: true,
        createdAt: true,
      },
    }),
  ]);

  const finished = completed7d + failed7d;
  const lastSeenRaw = workerRow?.value;
  const lastSeenAt = typeof lastSeenRaw === 'string' ? new Date(lastSeenRaw) : null;
  const healthy =
    lastSeenAt !== null &&
    !Number.isNaN(lastSeenAt.getTime()) &&
    now.getTime() - lastSeenAt.getTime() <= 60_000;

  return {
    provider: {
      configured: Boolean(provider),
      enabled: Boolean(provider?.enabled),
      name: provider?.name ?? null,
      model: provider?.defaultModel ?? null,
      lastTestStatus:
        provider?.lastTestStatus === 'success' || provider?.lastTestStatus === 'failed'
          ? provider.lastTestStatus
          : null,
      lastTestAt: provider?.lastTestAt?.toISOString() ?? null,
    },
    styles: { total: styleTotal, enabled: styleEnabled },
    tasks: {
      total: taskTotal,
      today: taskToday,
      completed7d,
      failed7d,
      successRate7d: finished > 0 ? completed7d / finished : null,
      avgDurationMs7d: avgDuration._avg.durationMs
        ? Math.round(avgDuration._avg.durationMs)
        : null,
    },
    worker: {
      lastSeenAt:
        lastSeenAt && !Number.isNaN(lastSeenAt.getTime()) ? lastSeenAt.toISOString() : null,
      healthy,
    },
    recentTasks: recent.map((task) => ({
      id: task.id,
      status: task.status,
      mode: task.mode,
      styleName: task.styleNameSnapshot,
      model: task.modelName,
      durationMs: task.durationMs,
      createdAt: task.createdAt.toISOString(),
    })),
  };
}