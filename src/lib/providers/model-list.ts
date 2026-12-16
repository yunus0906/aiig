import type { ProviderType } from '@prisma/client';

import { ProviderError, classifyHttpStatus } from './errors';
import { assertPublicUrl, fetchWithTimeout, readJsonResponse, resolveEndpoint } from './http';
import { providerTypeMeta } from './provider-types';

/**
 * 后台「获取模型列表」：按服务商请求上游模型接口并解析出模型 ID。
 * 与参考应用的兼容 / 原生服务商接口保持一致，只读，不触发任何生成。
 */

export type ModelListPage = {
  url: string;
  headers: Record<string, string>;
  parse: (payload: unknown) => { models: string[]; nextCursor: string | null };
  nextPageUrl?: (cursor: string) => string;
};

const MAX_PAGES = 20;
const DEFAULT_TIMEOUT_MS = 15_000;
const FAL_MODELS_ENDPOINT = 'https://api.fal.ai/v1/models';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function bearerHeaders(apiKey: string): Record<string, string> {
  return {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    Accept: 'application/json',
  };
}

function collectIds(
  entries: unknown,
  pick: (entry: unknown) => unknown,
  stripPrefix?: string,
): string[] {
  if (!Array.isArray(entries)) return [];

  const models: string[] = [];
  for (const entry of entries) {
    const raw = pick(entry);
    if (typeof raw !== 'string') continue;
    let id = raw.trim();
    if (stripPrefix && id.startsWith(stripPrefix)) {
      id = id.slice(stripPrefix.length).trim();
    }
    if (id) models.push(id);
  }
  return models;
}

function pickStringField(field: string): (entry: unknown) => unknown {
  return (entry) => (isRecord(entry) ? entry[field] : undefined);
}

function parseOpenAICompatiblePage(payload: unknown): { models: string[]; nextCursor: null } {
  return {
    models: collectIds(isRecord(payload) ? payload.data : undefined, pickStringField('id')),
    nextCursor: null,
  };
}

function parseXaiPage(payload: unknown): { models: string[]; nextCursor: null } {
  return {
    models: collectIds(isRecord(payload) ? payload.models : undefined, pickStringField('id')),
    nextCursor: null,
  };
}

function parseGooglePage(payload: unknown): { models: string[]; nextCursor: string | null } {
  const record = isRecord(payload) ? payload : {};
  return {
    models: collectIds(record.models, pickStringField('name'), 'models/'),
    nextCursor: typeof record.nextPageToken === 'string' && record.nextPageToken ? record.nextPageToken : null,
  };
}

function parseFalPage(payload: unknown): { models: string[]; nextCursor: string | null } {
  const record = isRecord(payload) ? payload : {};
  const next = record.next_cursor;
  return {
    models: collectIds(record.models, pickStringField('endpoint_id')),
    nextCursor:
      typeof next === 'string' && next
        ? next
        : typeof next === 'number'
          ? String(next)
          : null,
  };
}

/** 构造某个服务商模型列表请求的首页地址、认证头与分页解析器。 */
export function buildModelListPage(
  providerType: ProviderType,
  baseUrl: string,
  apiKey: string,
): ModelListPage {
  const meta = providerTypeMeta(providerType);
  const base = baseUrl.trim();
  const key = apiKey.trim();

  if (providerType === 'fal') {
    return {
      url: `${FAL_MODELS_ENDPOINT}?limit=50`,
      headers: {
        ...(key ? { Authorization: `Key ${key}` } : {}),
        Accept: 'application/json',
      },
      parse: parseFalPage,
      nextPageUrl: (cursor) => `${FAL_MODELS_ENDPOINT}?limit=50&cursor=${encodeURIComponent(cursor)}`,
    };
  }

  if (!base) {
    throw new ProviderError('PROVIDER_BAD_REQUEST', { message: '请先填写 API URL' });
  }

  if (providerType === 'google') {
    const endpoint = `${resolveEndpoint(base, '/models', meta.apiVersion)}?pageSize=1000`;
    return {
      url: endpoint,
      headers: {
        ...(key ? { 'x-goog-api-key': key } : {}),
        Accept: 'application/json',
      },
      parse: parseGooglePage,
      nextPageUrl: (cursor) => `${endpoint}&pageToken=${encodeURIComponent(cursor)}`,
    };
  }

  if (providerType === 'xai') {
    return {
      url: resolveEndpoint(base, '/image-generation-models', meta.apiVersion),
      headers: bearerHeaders(key),
      parse: parseXaiPage,
    };
  }

  // openai / new_api / bytedance / sub2api_async：OpenAI 兼容 /models
  return {
    url: resolveEndpoint(base, '/models', meta.apiVersion),
    headers: bearerHeaders(key),
    parse: parseOpenAICompatiblePage,
  };
}

export async function fetchProviderModels(input: {
  providerType: ProviderType;
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<string[]> {
  const page = buildModelListPage(input.providerType, input.baseUrl, input.apiKey);
  const models = new Set<string>();
  const seenCursors = new Set<string>();
  let url = page.url;

  for (let index = 0; index < MAX_PAGES; index += 1) {
    await assertPublicUrl(url);
    const response = await fetchWithTimeout(
      url,
      { method: 'GET', headers: page.headers },
      { timeoutMs: input.timeoutMs ?? DEFAULT_TIMEOUT_MS, signal: input.signal },
    );

    if (!response.ok) {
      throw new ProviderError(classifyHttpStatus(response.status), {
        httpStatus: response.status,
        message: `model list upstream status ${response.status}`,
      });
    }

    const payload = await readJsonResponse<unknown>(response);
    const parsed = page.parse(payload);
    for (const model of parsed.models) models.add(model);

    if (!parsed.nextCursor || !page.nextPageUrl) break;
    if (seenCursors.has(parsed.nextCursor)) break;
    seenCursors.add(parsed.nextCursor);
    url = page.nextPageUrl(parsed.nextCursor);
  }

  return [...models];
}