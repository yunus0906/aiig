/**
 * 平台检测（W15 §4）。
 * iPadOS 13+ 伪装成 Macintosh，需要 maxTouchPoints 辅助判断。
 */

export type Platform = 'ios' | 'android' | 'desktop';

export function detectPlatform(
  userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  maxTouchPoints: number = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
): Platform {
  if (/iPad|iPhone|iPod/i.test(userAgent)) return 'ios';
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  return 'desktop';
}

/** 微信等内嵌浏览器：下载能力受限，需要引导长按保存。 */
export function isEmbeddedBrowser(
  userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
): boolean {
  return /MicroMessenger|Weibo|QQ\//i.test(userAgent);
}