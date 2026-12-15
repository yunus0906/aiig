/**
 * Provider 错误归一（W05 §3.5）。
 * 适配器内部只抛 ProviderError；上游原始报文只进日志，不进 API 响应。
 */

export type ProviderErrorCode =
  | 'PROVIDER_AUTH_FAILED'
  | 'PROVIDER_RATE_LIMITED'
  | 'PROVIDER_BAD_REQUEST'
  | 'PROVIDER_TIMEOUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'PROVIDER_BAD_RESPONSE'
  | 'STORAGE_UNAVAILABLE';

const RETRYABLE: ReadonlySet<ProviderErrorCode> = new Set([
  'PROVIDER_RATE_LIMITED',
  'PROVIDER_TIMEOUT',
  'PROVIDER_UNAVAILABLE',
  'PROVIDER_BAD_RESPONSE',
  'STORAGE_UNAVAILABLE',
]);

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly retryable: boolean;
  readonly httpStatus?: number;

  constructor(
    code: ProviderErrorCode,
    options: { message?: string; httpStatus?: number; retryable?: boolean } = {},
  ) {
    super(options.message ?? code);
    this.name = 'ProviderError';
    this.code = code;
    this.httpStatus = options.httpStatus;
    this.retryable = options.retryable ?? RETRYABLE.has(code);
  }
}

/** HTTP 状态码 → 错误码。 */
export function classifyHttpStatus(status: number): ProviderErrorCode {
  if (status === 401 || status === 403) return 'PROVIDER_AUTH_FAILED';
  if (status === 429) return 'PROVIDER_RATE_LIMITED';
  if (status === 408 || status === 504) return 'PROVIDER_TIMEOUT';
  if (status === 404 || status === 400 || status === 422) return 'PROVIDER_BAD_REQUEST';
  if (status >= 300 && status < 400) return 'PROVIDER_BAD_RESPONSE';
  if (status >= 500) return 'PROVIDER_UNAVAILABLE';
  return 'PROVIDER_BAD_REQUEST';
}

/** 上游错误体里常见的 message 字段，仅取前 200 字符用于服务端日志。 */
export function extractUpstreamMessage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  const record = payload as Record<string, unknown>;
  const candidates = [record.message, record.msg, record.error];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim().slice(0, 200);
    }
    if (candidate && typeof candidate === 'object') {
      const nested = (candidate as Record<string, unknown>).message;
      if (typeof nested === 'string' && nested.trim()) {
        return nested.trim().slice(0, 200);
      }
    }
  }

  return undefined;
}