import 'dotenv/config';

import { PrismaClient } from '@prisma/client';

import { hashPassword, validatePasswordStrength } from '../src/lib/auth/password';

/**
 * 重置管理员密码（W03 §3.10）。
 * 用法：
 *   ADMIN_RESET_USERNAME=admin ADMIN_RESET_PASSWORD=NewPass123 pnpm admin:reset-password
 * 或：
 *   pnpm admin:reset-password admin NewPass123
 * 重置后该账号的全部会话立即失效。
 */

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const username = (process.argv[2] ?? process.env.ADMIN_RESET_USERNAME)?.trim();
  const password = process.argv[3] ?? process.env.ADMIN_RESET_PASSWORD;

  if (!username || !password) {
    console.error('[admin:reset-password] 需要用户名与密码（参数或 ADMIN_RESET_USERNAME / ADMIN_RESET_PASSWORD）。');
    process.exitCode = 1;
    return;
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    console.error(`[admin:reset-password] 密码不符合要求：${strengthError}`);
    process.exitCode = 1;
    return;
  }

  const admin = await prisma.adminUser.findUnique({ where: { username } });
  if (!admin) {
    console.error(`[admin:reset-password] 账号 ${username} 不存在。`);
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password);
  await prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash } });
  const revoked = await prisma.adminSession.deleteMany({ where: { adminUserId: admin.id } });

  await prisma.adminAuditLog.create({
    data: {
      adminUserId: admin.id,
      action: 'admin.password_reset',
      targetType: 'admin_user',
      targetId: admin.id,
      meta: { via: 'admin-reset-password', revokedSessions: revoked.count },
    },
  });

  console.log(
    `[admin:reset-password] ${admin.username} 密码已更新，已失效会话 ${revoked.count} 个。`,
  );
}

main()
  .catch((error) => {
    console.error(
      '[admin:reset-password] 执行失败：',
      error instanceof Error ? error.message : error,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });