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
import {
  applyTemplate,
  applyTemplateString,
  buildFormData,
  flattenForForm,
  templateRequiresImage,
} from './template';

/**
 * 自定义 HTTP 适配器（W07）。
 * 兼容 W07 文档格式与早期简化格式：
 * - 请求：method / path / headers / bodyType / body（旧：contentType / template）
 * - 响应：imagePath / imageType / mimeTypePath（旧：encoding / mime）
 * - 异步：statusRequest / resultImagePath / resultType（旧：pollPath / pollTemplate）
 */

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function joinUrl(baseUrl: string, path: string): string {
  return `${normalizeBaseUrl(baseUrl)}/${path.replace(/^\/+/, '')}`;
}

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
    result[key] = applyTemplateString(value, vars);
  }
  return result;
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

function buildVariables(
  input: ProviderGenerateInput | null,
  model: string,
  apiKey: string,
  taskId = '',
): TemplateVariables {
  return {
    token: apiKey,
    prompt: input?.prompt ?? '',
    model,
    size: input?.size ?? '1024x1024',
    imageBase64: input?.inputImage ? input.inputImage.buffer.toString('base64') : '',
    imageMime: input?.inputImage?.mime ?? '',
    imageFile: '',
    taskId,
    providerTaskId: taskId,
  };
}

function requestBodyType(config: CustomHttpConfig): 'json' | 'form' | 'multipart' {
  return config.request.bodyType ?? config.request.contentType ?? 'json';
}

function requestTemplate(config: CustomHttpConfig): Record<string, unknown> {
  return config.request.body ?? config.request.template ?? {};
}

function buildRequestBody(
  config: CustomHttpConfig,
  vars: TemplateVariables,
  inputImage: ProviderGenerateInput['inputImage'],
): { headers: Record<string, string>; body: BodyInit } {
  const bodyType = requestBodyType(config);
  const template = requestTemplate(config);

  if (bodyType === 'form') {
    return {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: flattenForForm(template, vars).toString(),
    };
  }

  if (bodyType === 'multipart') {
    return {
      headers: {},
      body: buildFormData(template, vars, inputImage),
    };
  }

  return {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(applyTemplate(template, vars) ?? {}),
  };
}

async function extractImage(
  ref: string,
  encoding: 'base64' | 'url',
  mime: string,
  options: { signal: AbortSignal; timeoutMs: number },
): Promise<ProviderImage> {
  if (encoding === 'url') {
    return downloadImage(ref, options);
  }

  const base64 = ref.includes(',') && ref.startsWith('data:') ? ref.split(',')[1] ?? '' : ref;
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.byteLength === 0) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: '图片 base64 为空' });
  }
  return { buffer, mime };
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
      const variables = buildVariables(input, model, config.apiKey);
      const url = joinUrl(config.baseUrl, renderPath(parsed.request.path, variables));
      await assertPublicUrl(url);

      const template = requestTemplate(parsed);
      if (templateRequiresImage(template) && !input.inputImage) {
        throw new ProviderError('PROVIDER_BAD_REQUEST', {
          message: '该配置要求输入图片',
        });
      }

      const headers: Record<string, string> = {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
        ...applyHeaders(parsed.request.headers, variables),
      };
      const isGet = parsed.request.method === 'GET';
      const { headers: bodyHeaders, body } = isGet
        ? { headers: {}, body: undefined }
        : buildRequestBody(parsed, variables, input.inputImage);
      Object.assign(headers, bodyHeaders);

      const response = await fetchWithTimeout(
        url,
        { method: parsed.request.method, headers, body },
        { timeoutMs: input.timeoutMs, signal: input.signal },
      );
      await ensureOkResponse(response);
      const payload = await readJsonResponse(response);

      if (parsed.async && parsed.async.enabled !== false) {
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

      if (!parsed.response.imagePath) {
        throw new ProviderError('PROVIDER_BAD_RESPONSE', {
          message: '同步模式缺少 response.imagePath',
        });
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

      const encoding =
        parsed.response.imageType ?? parsed.response.encoding ?? 'base64';
      const mime = parsed.response.mimeTypePath
        ? (getStringByPath(payload, parsed.response.mimeTypePath) ?? parsed.response.mime)
        : parsed.response.mime;

      return {
        kind: 'inline',
        images: [
          await extractImage(imageRef, encoding, mime, {
            timeoutMs: input.timeoutMs,
            signal: input.signal,
          }),
        ],
      };
    },

    async poll(
      providerTaskId: string,
      options: { signal: AbortSignal; timeoutMs: number },
    ): Promise<ProviderPollResult> {
      const parsed = parseConfig(config.extraConfig ?? {});
      if (!parsed.async || parsed.async.enabled === false) {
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

      const outcome = classifyPoll(payload, parsed.async, parsed.response);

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
            outcome.encoding,
            outcome.mime ?? parsed.response.mime,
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

      let parsed: CustomHttpConfig;
      try {
        parsed = parseConfig(config.extraConfig ?? {});
      } catch (error) {
        return {
          ok: false,
          latencyMs: Date.now() - startedAt,
          message: error instanceof ProviderError ? '自定义配置不合法' : '连接失败',
        };
      }

      const variables = buildVariables(null, config.model, config.apiKey);
      const test = parsed.test;
      const url = test
        ? joinUrl(config.baseUrl, renderPath(test.path, variables))
        : normalizeBaseUrl(config.baseUrl);
      await assertPublicUrl(url);

      const method = test?.method ?? 'GET';
      const headers: Record<string, string> = {
        Authorization: `Bearer ${config.apiKey}`,
        Accept: 'application/json',
        ...(test?.headers ? applyHeaders(test.headers, variables) : {}),
      };

      let body: BodyInit | undefined;
      if (test && method !== 'GET') {
        const bodyType = test.bodyType ?? 'json';
        const template = test.body ?? {};
        if (bodyType === 'form') {
          headers['Content-Type'] = 'application/x-www-form-urlencoded';
          body = flattenForForm(template, variables).toString();
        } else {
          headers['Content-Type'] = 'application/json';
          body = JSON.stringify(applyTemplate(template, variables) ?? {});
        }
      }

      try {
        const response = await fetchWithTimeout(
          url,
          { method, headers, body },
          { timeoutMs, signal },
        );
        const latencyMs = Date.now() - startedAt;

        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            httpStatus: response.status,
            latencyMs,
            message: '鉴权失败，请检查 Token',
          };
        }

        if (response.status >= 500) {
          return {
            ok: false,
            httpStatus: response.status,
            latencyMs,
            message: `服务返回 ${response.status}`,
          };
        }

        if (test && response.status === 404) {
          return {
            ok: false,
            httpStatus: response.status,
            latencyMs,
            message: '测试路径返回 404，请检查 test.path',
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
