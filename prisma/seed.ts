import 'dotenv/config';

import { Prisma, PrismaClient } from '@prisma/client';

/**
 * 种子数据（W02 §3.9）：只写入默认系统设置。
 * 使用 upsert + 空 update，保证重复执行不产生重复行，也不覆盖管理员改过的值。
 */

const prisma = new PrismaClient();

const DEFAULT_SETTINGS: Array<{
  key: string;
  value: Prisma.InputJsonValue | typeof Prisma.JsonNull;
}> = [
  { key: 'site.title', value: 'AI 图片风格生成平台' },
  { key: 'site.description', value: '选择风格、上传照片，一键生成你的专属图片' },
  { key: 'upload.maxSizeMb', value: 10 },
  { key: 'upload.maxPixels', value: 40000000 },
  { key: 'upload.perHour', value: 30 },
  { key: 'prompt.maxLength', value: 3000 },
  { key: 'generate.perMinute', value: 5 },
  { key: 'generate.dailyLimit', value: 30 },
  { key: 'retention.days', value: 30 },
  { key: 'content.denylist', value: [] },
  { key: 'privacy.uploadNotice', value: '上传的图片仅用于本次生成，不会公开展示。' },
  { key: 'mock.enabled', value: false },
  { key: 'worker.lastSeenAt', value: Prisma.JsonNull },
];

async function main(): Promise<void> {
  for (const setting of DEFAULT_SETTINGS) {
    await prisma.systemSetting.upsert({
      where: { key: setting.key },
      create: { key: setting.key, value: setting.value },
      update: {},
      select: { key: true },
    });
  }

  const total = await prisma.systemSetting.count();
  console.log(`[seed] 默认设置已就绪：${DEFAULT_SETTINGS.length} 项，表内共 ${total} 条。`);
}

main()
  .catch((error) => {
    console.error('[seed] 失败：', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });