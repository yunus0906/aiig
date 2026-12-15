import { prisma } from '@/lib/db';

/**
 * 系统设置读写（W16 §3.6 的读取部分，上传与生成链路会用到）。
 * 设置存 JSONB，读取时逐项做类型收敛，脏数据回退默认值而不是抛错。
 */

export type SiteSettings = {
  siteTitle: string;
  siteDescription: string;
  uploadMaxSizeMb: number;
  uploadMaxPixels: number;
  uploadPerHour: number;
  promptMaxLength: number;
  generatePerMinute: number;
  generateDailyLimit: number;
  retentionDays: number;
  contentDenylist: string[];
  privacyNotice: string;
  mockEnabled: boolean;
};

export const DEFAULT_SETTINGS: SiteSettings = {
  siteTitle: 'AI 图片风格生成平台',
  siteDescription: '选择风格、上传照片，一键生成你的专属图片',
  uploadMaxSizeMb: 10,
  uploadMaxPixels: 40_000_000,
  uploadPerHour: 30,
  promptMaxLength: 3000,
  generatePerMinute: 5,
  generateDailyLimit: 30,
  retentionDays: 30,
  contentDenylist: [],
  privacyNotice: '上传的图片仅用于本次生成，不会公开展示。',
  mockEnabled: false,
};

function asNumber(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function asString(value: unknown, fallback: string, maxLength: number): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLength);
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 200);
}

/** 读取全部设置（未写入的键使用默认值）。 */
export async function getSettings(): Promise<SiteSettings> {
  const rows = await prisma.systemSetting.findMany({
    select: { key: true, value: true },
  });

  const map = new Map(rows.map((row) => [row.key, row.value as unknown]));

  return {
    siteTitle: asString(map.get('site.title'), DEFAULT_SETTINGS.siteTitle, 40),
    siteDescription: asString(map.get('site.description'), DEFAULT_SETTINGS.siteDescription, 120),
    uploadMaxSizeMb: asNumber(map.get('upload.maxSizeMb'), DEFAULT_SETTINGS.uploadMaxSizeMb, 1, 50),
    uploadMaxPixels: asNumber(
      map.get('upload.maxPixels'),
      DEFAULT_SETTINGS.uploadMaxPixels,
      1_000_000,
      100_000_000,
    ),
    uploadPerHour: asNumber(map.get('upload.perHour'), DEFAULT_SETTINGS.uploadPerHour, 1, 500),
    promptMaxLength: asNumber(
      map.get('prompt.maxLength'),
      DEFAULT_SETTINGS.promptMaxLength,
      100,
      10_000,
    ),
    generatePerMinute: asNumber(
      map.get('generate.perMinute'),
      DEFAULT_SETTINGS.generatePerMinute,
      1,
      60,
    ),
    generateDailyLimit: asNumber(
      map.get('generate.dailyLimit'),
      DEFAULT_SETTINGS.generateDailyLimit,
      1,
      500,
    ),
    retentionDays: asNumber(map.get('retention.days'), DEFAULT_SETTINGS.retentionDays, 1, 365),
    contentDenylist: asStringArray(map.get('content.denylist')),
    privacyNotice: asString(
      map.get('privacy.uploadNotice'),
      DEFAULT_SETTINGS.privacyNotice,
      300,
    ),
    mockEnabled: map.get('mock.enabled') === true,
  };
}

/** 读取上传与保留期设置，供上传/封面接口复用。 */
export async function getUploadSettings(): Promise<{
  maxSizeMb: number;
  maxPixels: number;
  perHour: number;
  retentionDays: number;
}> {
  const settings = await getSettings();
  return {
    maxSizeMb: settings.uploadMaxSizeMb,
    maxPixels: settings.uploadMaxPixels,
    perHour: settings.uploadPerHour,
    retentionDays: settings.retentionDays,
  };
}
