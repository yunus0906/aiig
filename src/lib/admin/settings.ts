import { z } from 'zod';

import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { getSettings, type SiteSettings } from '@/lib/settings';

/** 系统设置读写（W16 §5）。只暴露业务设置，不触碰基础设施环境变量。 */

const text = (max: number) => z.string().trim().max(max);

export const settingsPatchSchema = z
  .object({
    site: z
      .object({
        title: text(40).min(2).optional(),
        description: text(120).optional(),
      })
      .optional(),
    upload: z
      .object({
        maxSizeMb: z.number().int().min(1).max(50).optional(),
        maxPixels: z.number().int().min(1_000_000).max(100_000_000).optional(),
        perHour: z.number().int().min(1).max(500).optional(),
      })
      .optional(),
    prompt: z
      .object({
        maxLength: z.number().int().min(100).max(10_000).optional(),
      })
      .optional(),
    generate: z
      .object({
        perMinute: z.number().int().min(1).max(60).optional(),
        dailyLimit: z.number().int().min(1).max(1000).optional(),
      })
      .optional(),
    retention: z
      .object({
        days: z.number().int().min(1).max(365).optional(),
      })
      .optional(),
    content: z
      .object({
        denylist: z.array(z.string().trim().min(1).max(50)).max(200).optional(),
      })
      .optional(),
    privacy: z
      .object({
        uploadNotice: text(200).optional(),
      })
      .optional(),
    mock: z
      .object({
        enabled: z.boolean().optional(),
      })
      .optional(),
  })
  .strict();

export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export type SettingsView = {
  site: { title: string; description: string };
  upload: { maxSizeMb: number; maxPixels: number; perHour: number };
  prompt: { maxLength: number };
  generate: { perMinute: number; dailyLimit: number };
  retention: { days: number };
  content: { denylist: string[] };
  privacy: { uploadNotice: string };
  mock: { enabled: boolean; editable: boolean };
};

export function toSettingsView(settings: SiteSettings): SettingsView {
  return {
    site: { title: settings.siteTitle, description: settings.siteDescription },
    upload: {
      maxSizeMb: settings.uploadMaxSizeMb,
      maxPixels: settings.uploadMaxPixels,
      perHour: settings.uploadPerHour,
    },
    prompt: { maxLength: settings.promptMaxLength },
    generate: { perMinute: settings.generatePerMinute, dailyLimit: settings.generateDailyLimit },
    retention: { days: settings.retentionDays },
    content: { denylist: settings.contentDenylist },
    privacy: { uploadNotice: settings.privacyNotice },
    mock: { enabled: settings.mockEnabled, editable: process.env.NODE_ENV !== 'production' },
  };
}

type KeyValue = { key: string; value: unknown };

function collectChanges(patch: SettingsPatch, current: SiteSettings): KeyValue[] {
  const changes: KeyValue[] = [];
  const set = (key: string, next: unknown, prev: unknown) => {
    if (next === undefined) return;
    if (JSON.stringify(next) === JSON.stringify(prev)) return;
    changes.push({ key, value: next });
  };

  set('site.title', patch.site?.title, current.siteTitle);
  set('site.description', patch.site?.description, current.siteDescription);
  set('upload.maxSizeMb', patch.upload?.maxSizeMb, current.uploadMaxSizeMb);
  set('upload.maxPixels', patch.upload?.maxPixels, current.uploadMaxPixels);
  set('upload.perHour', patch.upload?.perHour, current.uploadPerHour);
  set('prompt.maxLength', patch.prompt?.maxLength, current.promptMaxLength);
  set('generate.perMinute', patch.generate?.perMinute, current.generatePerMinute);
  set('generate.dailyLimit', patch.generate?.dailyLimit, current.generateDailyLimit);
  set('retention.days', patch.retention?.days, current.retentionDays);
  set(
    'content.denylist',
    patch.content?.denylist?.filter(Boolean),
    current.contentDenylist,
  );
  set('privacy.uploadNotice', patch.privacy?.uploadNotice, current.privacyNotice);
  set('mock.enabled', patch.mock?.enabled, current.mockEnabled);

  return changes;
}

const KEY_TO_FIELD: Record<string, keyof SiteSettings> = {
  'site.title': 'siteTitle',
  'site.description': 'siteDescription',
  'upload.maxSizeMb': 'uploadMaxSizeMb',
  'upload.maxPixels': 'uploadMaxPixels',
  'upload.perHour': 'uploadPerHour',
  'prompt.maxLength': 'promptMaxLength',
  'generate.perMinute': 'generatePerMinute',
  'generate.dailyLimit': 'generateDailyLimit',
  'retention.days': 'retentionDays',
  'content.denylist': 'contentDenylist',
  'privacy.uploadNotice': 'privacyNotice',
  'mock.enabled': 'mockEnabled',
};

/** 部分更新：按 key 合并，返回变更键与旧值（黑名单不记录全文）。 */
export async function updateSettings(
  patch: SettingsPatch,
  updatedBy?: string,
): Promise<{
  settings: SiteSettings;
  changedKeys: string[];
  before: Record<string, unknown>;
}> {
  if (process.env.NODE_ENV === 'production' && patch.mock?.enabled !== undefined) {
    throw new AppError('SETTINGS_INVALID', {
      message: 'Mock 开关仅开发环境可用',
      fields: { 'mock.enabled': '生产环境不可修改' },
    });
  }

  const current = await getSettings();
  const changes = collectChanges(patch, current);

  const before: Record<string, unknown> = {};
  for (const change of changes) {
    const field = KEY_TO_FIELD[change.key];
    if (!field) continue;
    before[change.key] =
      field === 'contentDenylist' ? `[${current.contentDenylist.length} 条]` : current[field];
  }

  if (changes.length > 0) {
    const ownership = updatedBy ? { updatedBy } : {};
    await prisma.$transaction(
      changes.map((change) =>
        prisma.systemSetting.upsert({
          where: { key: change.key },
          create: { key: change.key, value: change.value as never, ...ownership },
          update: { value: change.value as never, ...ownership },
        }),
      ),
    );
  }

  return {
    settings: await getSettings(),
    changedKeys: changes.map((change) => change.key),
    before,
  };
}