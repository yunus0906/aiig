import type { AdapterType } from '@prisma/client';

import { KNOWN_OPENAI_IMAGE_MODELS } from './openai/capabilities';
import { availableAdapterTypes, ensureAdaptersRegistered } from './index';
import { createAdapter } from './registry';
import type { ProviderCapabilities } from './types';

/**
 * 适配器元信息（W08 §4.1 / §4.5）。
 * 后台页面与接口都从这里取标签、能力，避免前端各自维护一份能力矩阵。
 */

export type AdapterMeta = {
  value: AdapterType;
  label: string;
  description: string;
  recommendedModel: string;
  modelSuggestions: string[];
  notes: string | null;
};

const META: Record<AdapterType, Omit<AdapterMeta, 'value'>> = {
  openai_images: {
    label: 'OpenAI Images',
    description: 'OpenAI 及兼容 /images 接口（V1 首选）',
    recommendedModel: 'gpt-image-1',
    modelSuggestions: [...KNOWN_OPENAI_IMAGE_MODELS],
    notes: null,
  },
  custom_http: {
    label: '自定义 HTTP',
    description: '通过 JSON 模板接入其他生图协议',
    recommendedModel: 'default',
    modelSuggestions: [],
    notes: '需要填写高级配置（请求/响应路径映射），保存前会做结构校验。',
  },
  mock: {
    label: 'Mock（仅开发/测试）',
    description: '返回占位图，用于联调与演示',
    recommendedModel: 'mock-image-v1',
    modelSuggestions: ['mock-image-v1'],
    notes: '不产生真实图片，生产环境默认不可用。',
  },
};

const ORDER: AdapterType[] = ['openai_images', 'custom_http', 'mock'];

/** 当前进程实际注册了的适配器（生产环境可能没有 mock）。 */
export function registeredAdapterTypes(): AdapterType[] {
  ensureAdaptersRegistered();
  const registered = new Set(availableAdapterTypes());
  return ORDER.filter((type) => registered.has(type));
}

export function adapterMeta(type: AdapterType): AdapterMeta {
  return { value: type, ...META[type] };
}

export function adapterTypeOptions(): AdapterMeta[] {
  return registeredAdapterTypes().map(adapterMeta);
}

export function isKnownAdapterType(value: string): value is AdapterType {
  return (ORDER as string[]).includes(value);
}

const SHAPE_LABEL = { square: '方形', landscape: '横向', portrait: '竖向' } as const;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export type SizeDescriptor = { value: string; label: string; aspectRatio: string };

export function describeSize(value: string): SizeDescriptor {
  if (value === 'auto') return { value, label: '自动', aspectRatio: 'auto' };

  const match = value.match(/^(\d{2,5})x(\d{2,5})$/i);
  if (!match) return { value, label: value, aspectRatio: '' };

  const width = Number(match[1]);
  const height = Number(match[2]);
  const divisor = gcd(width, height) || 1;
  const aspectRatio = `${width / divisor}:${height / divisor}`;
  const shape =
    width === height ? SHAPE_LABEL.square : width > height ? SHAPE_LABEL.landscape : SHAPE_LABEL.portrait;

  return { value, label: `${width}×${height} ${shape}`, aspectRatio };
}

export type CapabilityPayload = {
  supportsTextToImage: boolean;
  supportsImageToImage: boolean;
  inputMimeTypes: string[];
  sizes: SizeDescriptor[];
  defaultSize: string;
  executionMode: 'sync' | 'async';
  notes: string | null;
};

const INPUT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** 用占位配置实例化适配器，只为读取能力矩阵，不发任何请求。 */
function capabilitiesFor(type: AdapterType, model: string): ProviderCapabilities {
  ensureAdaptersRegistered();
  const adapter = createAdapter({
    adapterType: type,
    id: 'capabilities-probe',
    name: 'capabilities-probe',
    baseUrl: 'https://example.invalid',
    apiKey: 'probe',
    model: model || META[type].recommendedModel,
    timeoutSeconds: 30,
    extraConfig: {},
  });
  return adapter.capabilities;
}

export function capabilityPayloadFor(type: AdapterType, model: string): CapabilityPayload {
  const capabilities = capabilitiesFor(type, model);
  const sizes = capabilities.sizes.map(describeSize);
  const defaultSize =
    sizes.find((size) => size.value === '1024x1024')?.value ?? sizes[0]?.value ?? '1024x1024';

  return {
    supportsTextToImage: capabilities.textToImage,
    supportsImageToImage: capabilities.imageToImage,
    inputMimeTypes: INPUT_MIME_TYPES,
    sizes,
    defaultSize,
    executionMode: capabilities.supportsAsync ? 'async' : 'sync',
    notes: META[type].notes,
  };
}

export function modelSuggestionsFor(type: AdapterType): string[] {
  return META[type].modelSuggestions;
}

export function recommendedModelFor(type: AdapterType): string {
  return META[type].recommendedModel;
}