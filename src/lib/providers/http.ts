import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { getEnv } from '@/lib/env';
import { logger } from '@/lib/logger';

import { ProviderError, classifyHttpStatus } from './errors';

/**
 * Provider 出站 HTTP（W05 §3.6）。
 * 所有出站请求都必须：
 * 1. 只允许 http/https；
 * 2. 解析 DNS 后拒绝内网/环回/链路本地地址（SSRF 防线）；
 * 3. 带超时与外部取消信号；
 * 4. 不自动跟随重定向。
 */

const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) return true;
  const [a = 0, b = 0] = parts as [number, number, number, number];

  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9')) return true;
  if (normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateIPv4(normalized.slice('::ffff:'.length));
  }
  return false;
}

function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return isPrivateIPv4(ip);
  if (family === 6) return isPrivateIPv6(ip);
  return true;
}

/**
 * 校验 URL 是否可安全访问。返回解析后的 URL 对象。
 * ALLOW_PRIVATE_PROVIDER_HOSTS=true 时只用于内网自建服务（开发/私有部署）。
 */
export async function assertPublicUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ProviderError('PROVIDER_BAD_REQUEST', { message: 'invalid url' });
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ProviderError('PROVIDER_BAD_REQUEST', { message: 'only http(s) allowed' });
  }

  if (url.username || url.password) {
    throw new ProviderError('PROVIDER_BAD_REQUEST', { message: 'credentials in url' });
  }

  const allowPrivate = getEnv().ALLOW_PRIVATE_PROVIDER_HOSTS;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    if (!allowPrivate) {
      throw new ProviderError('PROVIDER_BAD_REQUEST', { message: 'private host blocked' });
    }
    return url;
  }

  if (isIP(host)) {
    if (!allowPrivate && isPrivateAddress(host)) {
      throw new ProviderError('PROVIDER_BAD_REQUEST', { message: 'private ip blocked' });
    }
    return url;
  }

  let records: Array<{ address: string }>;
  try {
    records = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new ProviderError('PROVIDER_UNAVAILABLE', { message: 'dns lookup failed' });
  }

  if (records.length === 0) {
    throw new ProviderError('PROVIDER_UNAVAILABLE', { message: 'dns empty' });
  }

  if (!allowPrivate && records.some((record) => isPrivateAddress(record.address))) {
    throw new ProviderError('PROVIDER_BAD_REQUEST', { message: 'dns points to private ip' });
  }

  return url;
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const name = (error as { name?: string }).name;
  return name === 'AbortError' || name === 'TimeoutError';
}

export type FetchOptions = {
  timeoutMs: number;
  signal?: AbortSignal;
};

/** 带超时与外部信号的 fetch；不跟随重定向。 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  options: FetchOptions,
): Promise<Response> {
  const signals = [AbortSignal.timeout(options.timeoutMs)];
  if (options.signal) signals.push(options.signal);

  let combined: AbortSignal;
  try {
    combined = AbortSignal.any(signals);
  } catch {
    combined = signals[0] as AbortSignal;
  }

  try {
    return await fetch(url, {
      ...init,
      signal: combined,
      redirect: 'manual',
      cache: 'no-store',
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw new ProviderError('PROVIDER_TIMEOUT', { message: 'request timeout' });
    }
    logger.warn({ err: error }, 'provider fetch failed');
    throw new ProviderError('PROVIDER_UNAVAILABLE', { message: 'network error' });
  }
}

export async function readJsonResponse<T>(response: Response): Promise<T> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > MAX_JSON_BYTES) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: 'json too large' });
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_JSON_BYTES) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: 'json too large' });
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: 'invalid json' });
  }
}

/**
 * 校验响应状态；非 2xx 读取有限长度的错误体用于日志，然后抛归一化错误。
 */
export async function ensureOkResponse(response: Response): Promise<void> {
  if (response.status >= 200 && response.status < 300) return;

  let upstreamMessage: string | undefined;
  try {
    const text = (await response.text()).slice(0, 500);
    if (text) upstreamMessage = text;
  } catch {
    // 忽略读取失败
  }

  const code = classifyHttpStatus(response.status);
  logger.warn(
    { status: response.status, code, upstream: upstreamMessage?.slice(0, 200) },
    'provider responded with error status',
  );

  throw new ProviderError(code, {
    httpStatus: response.status,
    message: `upstream status ${response.status}`,
  });
}

/** 下载图片（用于返回 URL 而非 base64 的服务）。 */
export async function downloadImage(
  imageUrl: string,
  options: FetchOptions & { maxBytes?: number },
): Promise<{ buffer: Buffer; mime: string }> {
  await assertPublicUrl(imageUrl);

  const response = await fetchWithTimeout(imageUrl, { method: 'GET' }, options);
  await ensureOkResponse(response);

  const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim() ?? '';
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: 'unexpected image content-type' });
  }

  const declared = Number(response.headers.get('content-length') ?? '0');
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  if (declared > maxBytes) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: 'image too large' });
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: 'image too large' });
  }

  return { buffer, mime: contentType };
}

/**
 * baseUrl 归一与路径拼接：
 * - 末尾带 `/` 时直接以此地址拼接接口路径，不再追加版本前缀（与后台提示一致）；
 * - 已包含 /vN 时直接拼接；
 * - 否则补 `/{apiVersion}` 前缀。
 */
export function resolveEndpoint(baseUrl: string, path: string, apiVersion = 'v1'): string {
  const base = baseUrl.trim();
  const suffix = path.startsWith('/') ? path : `/${path}`;
  if (base.endsWith('/')) return `${base.replace(/\/+$/, '')}${suffix}`;
  if (/\/v\d+[a-z0-9]*$/i.test(base)) return `${base}${suffix}`;
  return `${base}/${apiVersion}${suffix}`;
}

export const providerHttpLimits = {
  maxJsonBytes: MAX_JSON_BYTES,
  maxImageBytes: MAX_IMAGE_BYTES,
} as const;