import { ProviderError } from '../errors';
import {
  assertPublicUrl,
  downloadImage,
  ensureOkResponse,
  fetchWithTimeout,
  readJsonResponse,
} from '../http';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  ProviderGenerateInput,
  ProviderGenerateResult,
  ProviderImage,
  ProviderPollResult,
  ProviderTestResult,
  ResolvedProviderConfig,
} from '../types';

import { getStringByPath } from './json-path';
import { buildPollRequest, classifyPoll } from './poll';
import { customHttpConfigSchema, type CustomHttpConfig, type TemplateVariables } from './schema';
import { applyTemplate, buildFormData, flattenForForm } from './template';

/**
 * 自定义 HTTP 适配器（W07）。
 * 同步：一次 POST 直接返回图片（base64 或 URL）。
 * 异步：POST 返回任务 ID，随后按 pollPath 轮询状态。
 */

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function joinUrl(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}/${path.replace(/^\/+/, '')}`;
}

function parseConfig(extraConfig: Record<string, unknown>): CustomHttpConfig {
  const parsed = customHttpConfigSchema.safeParse(extraConfig);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new ProviderError('PROVIDER_BAD_REQUEST', {
      message: `自定义配置不合法：${first?.path.join('.')} ${first?.message ?? ''}`.trim(),
    });
  }
  return parsed.data;
}

function buildVariables(input: ProviderGenerateInput, model: string): TemplateVariables {
  return {
    prompt: input.prompt,
    model,
    size: input.size ?? '1024x1024',
    imageBase64: input.inputImage ? input.inputImage.buffer.toString('base64') : '',
    imageMime: input.inputImage?.mime ?? '',
    taskId: '',
  };
}

async function extractImage(
  ref: string,
  config: CustomHttpConfig,
  options: { signal: AbortSignal; timeoutMs: number },
): Promise<ProviderImage> {
  if (config.response.encoding === 'url') {
    return downloadImage(ref, options);
  }

  const base64 = ref.includes(',') && ref.startsWith('data:') ? ref.split(',')[1] ?? '' : ref;
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.byteLength === 0) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: '图片 base64 为空' });
  }
  return { buffer, mime: config.response.mime || 'image/png' };
}

export function createCustomHttpAdapter(config: ResolvedProviderConfig): ProviderAdapter {
  const capabilities: ProviderCapabilities = {
    textToImage: true,
    imageToImage: true,
    mask: false,
    sizes: ['1024x1024', '768x1024', '1024x768'],
    maxImagesPerRequest: 1,
    supportsAsync: true,
    supportedModels: [],
  };

  return {
    type: 'custom_http',
    capabilities,

    async generate(input: ProviderGenerateInput): Promise<ProviderGenerateResult> {
      const parsed = parseConfig(config.extraConfig ?? {});
      const model = input.model || config.model;
      const variables = buildVariables(input, model);
      const url = joinUrl(config.baseUrl, parsed.request.path);
      await assertPublicUrl(url);

      const applied = applyTemplate(parsed.request.template ?? {}, variables);
      const headers: Record<string, string> = {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
        ...parsed.request.headers,
      };

      let body: BodyInit | undefined;
      if (parsed.request.contentType === 'json') {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(applied ?? {});
      } else if (parsed.request.contentType === 'form') {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        body = flattenForForm(parsed.request.template ?? {}, variables).toString();
      } else {
        body = buildFormData(parsed.request.template ?? {}, variables);
      }

      const response = await fetchWithTimeout(
        url,
        { method: 'POST', headers, body },
        { timeoutMs: input.timeoutMs, signal: input.signal },
      );
      await ensureOkResponse(response);
      const payload = await readJsonResponse(response);

      if (parsed.async) {
        const taskId = getStringByPath(payload, parsed.async.taskIdPath);
        if (!taskId) {
          throw new ProviderError('PROVIDER_BAD_RESPONSE', {
            message: `响应中找不到任务 ID：${parsed.async.taskIdPath}`,
          });
        }
        return {
          kind: 'pending',
          providerTaskId: taskId,
          nextPollAt: new Date(Date.now() + parsed.async.intervalMs),
        };
      }

      const imageRef = getStringByPath(payload, parsed.response.imagePath);
      if (!imageRef) {
        const upstreamError = parsed.response.errorPath
          ? getStringByPath(payload, parsed.response.errorPath)
          : null;
        throw new ProviderError('PROVIDER_BAD_RESPONSE', {
          message: upstreamError ?? `响应中找不到图片字段：${parsed.response.imagePath}`,
        });
      }

      return {
        kind: 'inline',
        images: [await extractImage(imageRef, parsed, {
          timeoutMs: input.timeoutMs,
          signal: input.signal,
        })],
      };
    },

    async poll(
      providerTaskId: string,
      options: { signal: AbortSignal; timeoutMs: number },
    ): Promise<ProviderPollResult> {
      const parsed = parseConfig(config.extraConfig ?? {});
      if (!parsed.async) {
        throw new ProviderError('PROVIDER_BAD_REQUEST', { message: '该配置不是异步模式' });
      }

      const { url, init } = buildPollRequest({
        baseUrl: config.baseUrl,
        async: parsed.async,
        taskId: providerTaskId,
        apiKey: config.apiKey,
        headers: parsed.request.headers ?? {},
      });
      await assertPublicUrl(url);

      const response = await fetchWithTimeout(url, init, options);
      await ensureOkResponse(response);
      const payload = await readJsonResponse(response);

      const outcome = classifyPoll(payload, parsed.async);

      if (outcome.kind === 'pending') {
        return { kind: 'pending', nextPollAt: outcome.nextPollAt };
      }

      if (outcome.kind === 'failed') {
        return { kind: 'failed', code: 'PROVIDER_BAD_REQUEST', message: outcome.message };
      }

      return {
        kind: 'done',
        images: [
          await extractImage(
            outcome.imageRef,
            { ...parsed, response: { ...parsed.response, encoding: parsed.response.encoding } },
            options,
          ),
        ],
      };
    },

    async testConnection({
      signal,
      timeoutMs,
    }: {
      signal: AbortSignal;
      timeoutMs: number;
    }): Promise<ProviderTestResult> {
      const startedAt = Date.now();
      const url = normalizeBaseUrl(config.baseUrl);
      await assertPublicUrl(url);

      try {
        const response = await fetchWithTimeout(
          url,
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              Accept: 'application/json',
            },
          },
          { timeoutMs, signal },
        );
        const latencyMs = Date.now() - startedAt;

        if (response.status >= 500) {
          return {
            ok: false,
            httpStatus: response.status,
            latencyMs,
            message: `服务返回 ${response.status}`,
          };
        }

        return {
          ok: true,
          httpStatus: response.status,
          latencyMs,
          message:
            response.status === 404
              ? '服务可达（根路径返回 404 属正常），请用一次真实生成验证配置'
              : '服务可达',
        };
      } catch (error) {
        return {
          ok: false,
          latencyMs: Date.now() - startedAt,
          message:
            error instanceof ProviderError && error.code === 'PROVIDER_TIMEOUT'
              ? '连接超时'
              : '网络不可达',
        };
      }
    },
  };
}