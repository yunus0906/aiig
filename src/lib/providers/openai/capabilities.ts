import type { ProviderCapabilities } from '../types';

/**
 * OpenAI Images 能力矩阵（W06 §3.1）。
 * 模型名可能带日期后缀（gpt-image-1-2025-04-15），因此用前缀匹配。
 */

export const KNOWN_OPENAI_IMAGE_MODELS = [
  'gpt-image-1',
  'gpt-image-1-mini',
  'dall-e-3',
  'dall-e-2',
] as const;

export function openAICapabilitiesFor(model: string): ProviderCapabilities {
  const normalized = model.toLowerCase();

  if (normalized.startsWith('dall-e-3')) {
    return {
      textToImage: true,
      imageToImage: false,
      mask: false,
      sizes: ['1024x1024', '1792x1024', '1024x1792'],
      maxImagesPerRequest: 1,
      supportsAsync: false,
      supportedModels: ['dall-e-3'],
    };
  }

  if (normalized.startsWith('dall-e-2')) {
    return {
      textToImage: true,
      imageToImage: true,
      mask: true,
      sizes: ['256x256', '512x512', '1024x1024'],
      maxImagesPerRequest: 1,
      supportsAsync: false,
      supportedModels: ['dall-e-2'],
    };
  }

  if (normalized.startsWith('gpt-image')) {
    return {
      textToImage: true,
      imageToImage: true,
      mask: true,
      sizes: ['1024x1024', '1536x1024', '1024x1536', 'auto'],
      maxImagesPerRequest: 1,
      supportsAsync: false,
      supportedModels: ['gpt-image-1', 'gpt-image-1-mini'],
    };
  }

  // 兼容中转服务里的自定义模型名：给出保守但仍可用的能力
  return {
    textToImage: true,
    imageToImage: true,
    mask: false,
    sizes: ['1024x1024'],
    maxImagesPerRequest: 1,
    supportsAsync: false,
    supportedModels: [],
  };
}

/** gpt-image 系列不接受 response_format 参数。 */
export function supportsResponseFormat(model: string): boolean {
  return !model.toLowerCase().startsWith('gpt-image');
}