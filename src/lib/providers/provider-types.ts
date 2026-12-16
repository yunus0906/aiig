import type { ApiMode, ProviderType } from '@prisma/client';

/**
 * 服务商类型元数据（参考「设置 → API 配置」）。
 * 后台表单、配置校验与模型列表接口共用，避免各处重复维护标签与提示。
 * 注意：本期 providerType / apiMode 只作为配置参数落库，运行期仍按 adapterType 执行。
 */

export const PROVIDER_TYPES = [
  'openai',
  'google',
  'xai',
  'bytedance',
  'new_api',
  'sub2api_async',
  'fal',
] as const satisfies readonly ProviderType[];

export const API_MODES = ['images', 'responses'] as const satisfies readonly ApiMode[];

export type ProviderTypeMeta = {
  value: ProviderType;
  label: string;
  defaultBaseUrl: string;
  baseUrlPlaceholder: string;
  defaultModel: string;
  keyPlaceholder: string;
  apiVersion: string;
  supportsResponses: boolean;
  urlHint: string;
  endpointDescription: string;
};

const DEFAULT_URL_HINT = '末尾带 / 时直接以此地址拼接接口路径，不再追加 /v1 前缀。';
const DEFAULT_ENDPOINT_DESCRIPTION =
  'Images API 直接请求图像模型；Responses API 由文本模型调用图像生成工具。';

const META: Record<ProviderType, ProviderTypeMeta> = {
  openai: {
    value: 'openai',
    label: 'OpenAI 兼容接口',
    defaultBaseUrl: 'https://api.openai.com/v1',
    baseUrlPlaceholder: 'https://api.openai.com/v1',
    defaultModel: 'gpt-image-1',
    keyPlaceholder: 'sk-...',
    apiVersion: 'v1',
    supportsResponses: true,
    urlHint: DEFAULT_URL_HINT,
    endpointDescription: DEFAULT_ENDPOINT_DESCRIPTION,
  },
  google: {
    value: 'google',
    label: 'Google',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    baseUrlPlaceholder: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-nano-banana-3',
    keyPlaceholder: 'AIza...',
    apiVersion: 'v1beta',
    supportsResponses: false,
    urlHint: '末尾带 / 时直接以此地址拼接接口路径，不再追加 /v1beta 前缀。',
    endpointDescription: DEFAULT_ENDPOINT_DESCRIPTION,
  },
  xai: {
    value: 'xai',
    label: 'xAI',
    defaultBaseUrl: 'https://api.x.ai/v1',
    baseUrlPlaceholder: 'https://api.x.ai/v1',
    defaultModel: 'grok-imagine-image-2.0',
    keyPlaceholder: 'xai-...',
    apiVersion: 'v1',
    supportsResponses: false,
    urlHint: DEFAULT_URL_HINT,
    endpointDescription: DEFAULT_ENDPOINT_DESCRIPTION,
  },
  bytedance: {
    value: 'bytedance',
    label: '字节跳动',
    defaultBaseUrl: 'https://ark.cn-beijing.volces.com/api/v3/',
    baseUrlPlaceholder: 'https://ark.cn-beijing.volces.com/api/v3/',
    defaultModel: 'doubao-seedream-5-5-261028',
    keyPlaceholder: 'sk-...',
    apiVersion: 'v3',
    supportsResponses: false,
    urlHint: '末尾带 / 时直接以此地址拼接接口路径，不再追加 /v3 前缀。',
    endpointDescription: DEFAULT_ENDPOINT_DESCRIPTION,
  },
  new_api: {
    value: 'new_api',
    label: 'New API',
    defaultBaseUrl: '',
    baseUrlPlaceholder: 'https://newapi.example.com',
    defaultModel: 'gpt-image-2.6-sunburst',
    keyPlaceholder: 'sk-...',
    apiVersion: 'v1',
    supportsResponses: true,
    urlHint: '填写 New API 站点地址，末尾的 /v1、/v1beta 等后缀会自动去除。',
    endpointDescription:
      'Images API 直接请求图像模型；Responses API 由文本模型调用图像生成工具。此选项仅对 GPT Image 生效，Gemini（含图像和文本模型）、Grok 和 Seedream 5.5 固定走各自的原生接口。',
  },
  sub2api_async: {
    value: 'sub2api_async',
    label: 'sub2api（异步）',
    defaultBaseUrl: '',
    baseUrlPlaceholder: 'https://your-gateway.example.com',
    defaultModel: 'gpt-image-2.6-sunburst',
    keyPlaceholder: 'sk-...',
    apiVersion: 'v1',
    supportsResponses: false,
    urlHint: DEFAULT_URL_HINT,
    endpointDescription: DEFAULT_ENDPOINT_DESCRIPTION,
  },
  fal: {
    value: 'fal',
    label: 'fal.ai',
    defaultBaseUrl: 'https://fal.run',
    baseUrlPlaceholder: 'https://fal.run',
    defaultModel: 'openai/gpt-image-2.6/sunburst',
    keyPlaceholder: 'FAL_KEY',
    apiVersion: 'v1',
    supportsResponses: false,
    urlHint: '默认使用 https://fal.run，填写自定义地址时作为请求前缀。',
    endpointDescription: DEFAULT_ENDPOINT_DESCRIPTION,
  },
};

export const API_MODE_OPTIONS: ReadonlyArray<{ value: ApiMode; label: string }> = [
  { value: 'images', label: 'Images API (/v1/images)' },
  { value: 'responses', label: 'Responses API (/v1/responses)' },
];

export function providerTypeOptions(): ProviderTypeMeta[] {
  return PROVIDER_TYPES.map((value) => META[value]);
}

export function providerTypeMeta(value: ProviderType): ProviderTypeMeta {
  return META[value];
}

export function isKnownProviderType(value: string): value is ProviderType {
  return (PROVIDER_TYPES as readonly string[]).includes(value);
}

export function supportsResponses(providerType: ProviderType): boolean {
  return META[providerType].supportsResponses;
}

export function apiModeLabel(apiMode: ApiMode): string {
  return apiMode === 'responses' ? 'Responses API' : 'Images API';
}