import { ProviderError } from '../errors';
import {
  assertPublicUrl,
  ensureOkResponse,
  fetchWithTimeout,
  readJsonResponse,
} from '../http';
import type {
  ProviderAdapter,
  ProviderGenerateInput,
  ProviderGenerateResult,
  ProviderTestResult,
  ResolvedProviderConfig,
} from '../types';

import { openAICapabilitiesFor } from './capabilities';
import { parseOpenAIImages, type OpenAIImagesPayload } from './parse';
import { buildEditsRequest, buildGenerationsRequest, buildModelsRequest } from './request';

/**
 * OpenAI Images 适配器（W06）。
 * - 无输入图：POST /v1/images/generations
 * - 有输入图：POST /v1/images/edits（multipart）
 * - 能力矩阵按模型前缀推导；dall-e-3 明确不支持图生图。
 */
export function createOpenAIAdapter(config: ResolvedProviderConfig): ProviderAdapter {
  const capabilities = openAICapabilitiesFor(config.model);

  return {
    type: 'openai_images',
    capabilities,

    async generate(input: ProviderGenerateInput): Promise<ProviderGenerateResult> {
      if (input.inputImage && !capabilities.imageToImage) {
        throw new ProviderError('PROVIDER_BAD_REQUEST', {
          message: `model ${config.model} does not support image editing`,
        });
      }

      const requestInput = {
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        model: input.model || config.model,
        prompt: input.prompt,
        size: input.size,
      };

      const { url, init } = input.inputImage
        ? buildEditsRequest({ ...requestInput, inputImage: input.inputImage })
        : buildGenerationsRequest(requestInput);

      await assertPublicUrl(url);

      const response = await fetchWithTimeout(url, init, {
        timeoutMs: input.timeoutMs,
        signal: input.signal,
      });

      await ensureOkResponse(response);
      const payload = await readJsonResponse<OpenAIImagesPayload>(response);

      let images;
      try {
        images = await parseOpenAIImages(payload, {
          timeoutMs: input.timeoutMs,
          signal: input.signal,
        });
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError('PROVIDER_BAD_RESPONSE', {
          message: error instanceof Error ? error.message : 'invalid images payload',
        });
      }

      return { kind: 'inline', images };
    },

    async testConnection({
      signal,
      timeoutMs,
    }: {
      signal: AbortSignal;
      timeoutMs: number;
    }): Promise<ProviderTestResult> {
      const startedAt = Date.now();
      const { url, init } = buildModelsRequest(config.baseUrl, config.apiKey);
      await assertPublicUrl(url);

      try {
        const response = await fetchWithTimeout(url, init, { timeoutMs, signal });
        const latencyMs = Date.now() - startedAt;

        if (response.status === 404) {
          return {
            ok: false,
            httpStatus: 404,
            latencyMs,
            message: '服务可达，但未提供 /models 接口；请直接发起一次生成验证',
          };
        }

        if (!response.ok) {
          return {
            ok: false,
            httpStatus: response.status,
            latencyMs,
            message: `服务返回 ${response.status}，请检查 Base URL 与 Token`,
          };
        }

        return { ok: true, httpStatus: response.status, latencyMs, message: '连接正常' };
      } catch (error) {
        const latencyMs = Date.now() - startedAt;
        if (error instanceof ProviderError && error.code === 'PROVIDER_TIMEOUT') {
          return { ok: false, latencyMs, message: '连接超时' };
        }
        return {
          ok: false,
          latencyMs,
          message: error instanceof ProviderError ? '网络不可达' : '连接失败',
        };
      }
    },
  };
}