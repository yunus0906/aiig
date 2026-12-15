/**
 * 对象 Key 生成与校验（W04 §3.6）。
 * Key 是唯一信任边界：任何来自客户端的 key 都必须先过 `isValidStorageKey`。
 */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const EXT_PATTERN = /^(jpg|png|webp)$/;

export type ImageExt = 'jpg' | 'png' | 'webp';

export const IMAGE_MIME_BY_EXT: Record<ImageExt, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function assertUuid(value: string, label: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new Error(`invalid ${label}: ${value}`);
  }
}

function assertId(value: string, label: string): void {
  if (!ID_PATTERN.test(value)) {
    throw new Error(`invalid ${label}: ${value}`);
  }
}

function assertExt(value: string, label: string): asserts value is ImageExt {
  if (!EXT_PATTERN.test(value)) {
    throw new Error(`invalid ${label}: ${value}`);
  }
}

export function inputImageKey(visitorId: string, fileId: string, ext: string): string {
  assertUuid(visitorId, 'visitorId');
  assertId(fileId, 'fileId');
  assertExt(ext, 'ext');
  return `input/${visitorId}/${fileId}.${ext}`;
}

export function inputThumbKey(visitorId: string, fileId: string): string {
  assertUuid(visitorId, 'visitorId');
  assertId(fileId, 'fileId');
  return `input/${visitorId}/${fileId}_thumb.webp`;
}

export function outputImageKey(visitorId: string, taskId: string, ext: string): string {
  assertUuid(visitorId, 'visitorId');
  assertUuid(taskId, 'taskId');
  assertExt(ext, 'ext');
  return `output/${visitorId}/${taskId}.${ext}`;
}

export function outputThumbKey(visitorId: string, taskId: string): string {
  assertUuid(visitorId, 'visitorId');
  assertUuid(taskId, 'taskId');
  return `output/${visitorId}/${taskId}_thumb.webp`;
}

export function styleCoverKey(styleId: string): string {
  assertUuid(styleId, 'styleId');
  return `styles/${styleId}/cover.webp`;
}

export function styleCoverThumbKey(styleId: string): string {
  assertUuid(styleId, 'styleId');
  return `styles/${styleId}/cover_thumb.webp`;
}

/** 允许的三类前缀与扩展名，严格匹配，禁止 `..`、绝对路径与多余层级。 */
const STORAGE_KEY_PATTERN =
  /^(input|output)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]{8,64}(_thumb)?\.(jpg|png|webp)$|^styles\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/(cover|cover_thumb)\.webp$/i;

export function isValidStorageKey(key: string): boolean {
  if (!key || key.length > 200) return false;
  if (key.includes('..') || key.startsWith('/') || key.includes('\\')) return false;
  return STORAGE_KEY_PATTERN.test(key);
}

/** 从 key 中取出扩展名对应的 MIME；非法 key 返回 null。 */
export function mimeFromStorageKey(key: string): string | null {
  if (!isValidStorageKey(key)) return null;
  const match = key.match(/\.(jpg|png|webp)$/i);
  if (!match) return null;
  const ext = match[1]?.toLowerCase() as ImageExt | undefined;
  return ext ? IMAGE_MIME_BY_EXT[ext] : null;
}