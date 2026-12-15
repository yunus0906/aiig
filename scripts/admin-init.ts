import 'dotenv/config';

import { PrismaClient } from '@prisma/client';

import { hashPassword, validatePasswordStrength } from '../src/lib/auth/password';

/**
 * 初始化第一个管理员（W03 §3.10）。
 * 不提供默认密码；未配置 ADMIN_INITIAL_USERNAME / ADMIN_INITIAL_PASSWORD 时直接失败。
 * 已存在管理员时不做任何修改（避免误重置线上密码）。
 */

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const username = process.env.ADMIN_INITIAL_USERNAME?.trim();
  const password = process.env.ADMIN_INITIAL_PASSWORD;

  if (!username || !password) {
    console.error(
      '[admin:init] 缺少 ADMIN_INITIAL_USERNAME 或 ADMIN_INITIAL_PASSWORD，请在 .env 中配置后重试。',
    );
    process.exitCode = 1;
    return;
  }

  const existing = await prisma.adminUser.count();
  if (existing > 0) {
    console.log(`[admin:init] 已存在 ${existing} 个管理员账号，跳过初始化。`);
    return;
  }

  const strengthError = validatePasswordStrength(password);
  if (strengthError) {
    console.error(`[admin:init] 密码不符合要求：${strengthError}`);
    process.exitCode = 1;
    return;
  }

  const passwordHash = await hashPassword(password);
  const admin = await prisma.adminUser.create({
    data: { username, passwordHash },
    select: { id: true, username: true, createdAt: true },
  });

  await prisma.adminAuditLog.create({
    data: {
      adminUserId: admin.id,
      action: 'admin.password_reset',
      targetType: 'admin_user',
      targetId: admin.id,
      meta: { via: 'admin-init' },
    },
  });

  console.log(`[admin:init] 管理员 ${admin.username} 已创建（id=${admin.id}）。`);
  console.log('[admin:init] 请立即从 .env 中移除 ADMIN_INITIAL_PASSWORD。');
}

main()
  .catch((error) => {
    console.error('[admin:init] 执行失败：', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });