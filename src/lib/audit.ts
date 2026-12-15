import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';

/**
 * 管理端审计日志（W19 §8）。
 * 写审计失败不能影响主流程，因此只记录 warn 日志。
 */

export type AuditAction =
  | 'admin.login'
  | 'admin.login_failed'
  | 'admin.logout'
  | 'admin.password_reset'
  | 'provider.create'
  | 'provider.update'
  | 'provider.delete'
  | 'provider.test'
  | 'provider.set_default'
  | 'style.create'
  | 'style.update'
  | 'style.delete'
  | 'style.toggle'
  | 'style.reorder'
  | 'style.cover_upload'
  | 'settings.update'
  | 'record.delete'
  | 'record.cleanup';

export async function writeAuditLog(input: {
  adminUserId?: string | null;
  action: AuditAction;
  targetType?: string;
  targetId?: string;
  meta?: Prisma.InputJsonValue;
  ipHash?: string;
}): Promise<void> {
  try {
    await prisma.adminAuditLog.create({
      data: {
        adminUserId: input.adminUserId ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        meta: input.meta,
        ipHash: input.ipHash,
      },
    });
  } catch (error) {
    logger.warn({ err: error, action: input.action }, 'failed to write audit log');
  }
}

/** 审计日志保留天数（清理脚本使用）。 */
export async function purgeAuditLogs(olderThanDays: number): Promise<number> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  const result = await prisma.adminAuditLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
  return result.count;
}