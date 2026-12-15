import { applyTemplate } from './template';
import type { CustomHttpConfig, TemplateVariables } from './schema';
import { getStringByPath } from './json-path';

/**
 * 异步任务轮询（W07 §3.5）。
 * 每次 poll 只发一次请求，由 Worker 控制间隔与总超时；
 * 这样 Worker 重启不会丢失进度。
 */

export type PollOutcome =
  | { kind: 'pending'; nextPollAt: Date }
  | { kind: 'success'; imageRef: string }
  | { kind: 'failed'; message: string };

export function buildPollRequest(options: {
  baseUrl: string;
  async: NonNullable<CustomHttpConfig['async']>;
  taskId: string;
  apiKey: string;
  headers: Record<string, string>;
}): { url: string; init: RequestInit } {
  const { async: asyncConfig } = options;
  const variables: TemplateVariables = {
    prompt: '',
    model: '',
    size: '',
    imageBase64: '',
    imageMime: '',
    taskId: options.taskId,
  };

  const body = applyTemplate(asyncConfig.pollTemplate ?? {}, variables);
  const url = `${options.baseUrl.replace(/\/+$/, '')}/${asyncConfig.pollPath.replace(/^\/+/, '')}`;

  return {
    url,
    init: {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...options.headers,
      },
      body: JSON.stringify(body ?? {}),
    },
  };
}

export function classifyPoll(
  payload: unknown,
  asyncConfig: NonNullable<CustomHttpConfig['async']>,
): PollOutcome {
  const rawStatus = getStringByPath(payload, asyncConfig.statusPath);
  const status = rawStatus?.toLowerCase() ?? '';

  if (asyncConfig.pendingValues.map((v) => v.toLowerCase()).includes(status)) {
    return { kind: 'pending', nextPollAt: new Date(Date.now() + asyncConfig.intervalMs) };
  }

  if (asyncConfig.successValues.map((v) => v.toLowerCase()).includes(status)) {
    const imageRef = getStringByPath(payload, asyncConfig.imagePath);
    if (!imageRef) {
      return { kind: 'failed', message: '任务成功但响应中没有图片字段' };
    }
    return { kind: 'success', imageRef };
  }

  if (asyncConfig.failedValues.map((v) => v.toLowerCase()).includes(status)) {
    const errorMessage = asyncConfig.errorPath
      ? getStringByPath(payload, asyncConfig.errorPath)
      : null;
    return { kind: 'failed', message: errorMessage ?? `任务状态：${rawStatus ?? '未知'}` };
  }

  return { kind: 'failed', message: `无法识别的任务状态：${rawStatus ?? '空'}` };
}