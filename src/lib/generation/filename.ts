import { format } from 'date-fns';
import { toZonedTime } from 'date-fns-tz';

/**
 * 下载文件名（W15 §3）。只允许 ASCII，绝不拼接用户输入，防止响应头注入。
 */

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function downloadFileName(completedAt: Date | null, mime: string): string {
  const zoned = toZonedTime(completedAt ?? new Date(), 'Asia/Shanghai');
  const stamp = format(zoned, 'yyyyMMdd-HHmmss');
  const ext = EXT_BY_MIME[mime] ?? 'png';
  return `aiig-${stamp}.${ext}`;
}