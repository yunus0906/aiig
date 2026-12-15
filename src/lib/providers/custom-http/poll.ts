import { applyTemplate, buildFormData, flattenForForm } from './template';
import type { CustomHttpConfig, TemplateVariables } from './schema';
import { getStringByPath } from './json-path';

/**
 * 异步任务轮询（W07 §3.5 / §7）。
 * 每次 poll 只发一次请求，由 Worker 控制间隔与总超时；
 * 这样 Worker 重启不会丢失进度。
 */

export type PollOutcome =
  | { kind: 'pending'; nextPollAt: Date }
  | { kind: 'success'; imageRef: string; encoding: 'base64' | 'url'; mime?: string }
  | { kind: 'failed'; message: string };

type AsyncConfig = NonNullable<CustomHttpConfig['async']>;

function renderPath(path: string, vars: TemplateVariables): string {
  return path.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    if (key in vars) return encodeURIComponent(vars[key as keyof TemplateVariables] ?? '');
    return match;
  });
}

function applyHeaders(
  headers: Record<string, string>,
  vars: TemplateVariables,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    result[key] = applyTemplate(value, vars) as string;
  }
  return result;
}

export function buildPollRequest(options: {
  baseUrl: string;
  async: AsyncConfig;
  taskId: string;
  apiKey: string;
  headers: Record<string, string>;
}): { url: string; init: RequestInit } {
  const variables: TemplateVariables = {
    token: options.apiKey,
    prompt: '',
    model: '',
    size: '',
    imageBase64: '',
    imageMime: '',
    imageFile: '',
    taskId: options.taskId,
    providerTaskId: options.taskId,
  };

  const statusRequest = options.async.statusRequest;
  const method = statusRequest?.method ?? 'POST';
  const path = statusRequest?.path ?? options.async.pollPath ?? '';
  const headers: Record<string, string> = {
    Authorization: `Bearer ${options.apiKey}`,
    Accept: 'application/json',
    ...applyHeaders(options.headers, variables),
    ...(statusRequest?.headers ? applyHeaders(statusRequest.headers, variables) : {}),
  };

  const url = `${options.baseUrl.replace(/\/+$/, '')}/${renderPath(path, variables).replace(/^\/+/, '')}`;
  const bodyType = statusRequest?.bodyType ?? 'json';
  const template = statusRequest?.body ?? options.async.pollTemplate ?? {};

  if (method === 'GET') {
    return { url, init: { method, headers } };
  }

  if (bodyType === 'form') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    return {
      url,
      init: { method, headers, body: flattenForForm(template, variables).toString() },
    };
  }

  if (bodyType === 'multipart') {
    return {
      url,
      init: { method, headers, body: buildFormData(template, variables) },
    };
  }

  headers['Content-Type'] = 'application/json';
  return {
    url,
    init: { method, headers, body: JSON.stringify(applyTemplate(template, variables) ?? {}) },
  };
}

export function classifyPoll(
  payload: unknown,
  asyncConfig: AsyncConfig,
  responseConfig: CustomHttpConfig['response'],
): PollOutcome {
  const rawStatus = getStringByPath(payload, asyncConfig.statusPath);
  const status = rawStatus?.toLowerCase() ?? '';

  if (asyncConfig.pendingValues.map((v) => v.toLowerCase()).includes(status)) {
    return { kind: 'pending', nextPollAt: new Date(Date.now() + asyncConfig.intervalMs) };
  }

  const imagePath = asyncConfig.resultImagePath ?? asyncConfig.imagePath;
  const failureValues = asyncConfig.failureValues ?? asyncConfig.failedValues;

  if (asyncConfig.successValues.map((v) => v.toLowerCase()).includes(status)) {
    const imageRef = imagePath ? getStringByPath(payload, imagePath) : null;
    if (!imageRef) {
      return { kind: 'failed', message: '任务成功但响应中没有图片字段' };
    }
    const encoding =
      asyncConfig.resultType ?? responseConfig.imageType ?? responseConfig.encoding ?? 'base64';
    const mime = responseConfig.mimeTypePath
      ? (getStringByPath(payload, responseConfig.mimeTypePath) ?? responseConfig.mime)
      : responseConfig.mime;
    return { kind: 'success', imageRef, encoding, mime };
  }

  if (failureValues.map((v) => v.toLowerCase()).includes(status)) {
    const errorPath = asyncConfig.errorMessagePath ?? asyncConfig.errorPath;
    const errorMessage = errorPath ? getStringByPath(payload, errorPath) : null;
    return { kind: 'failed', message: errorMessage ?? `任务状态：${rawStatus ?? '未知'}` };
  }

  return { kind: 'failed', message: `无法识别的任务状态：${rawStatus ?? '空'}` };
}
