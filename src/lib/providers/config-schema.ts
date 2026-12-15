import { z } from 'zod';

import { getEnv } from '@/lib/env';

import { customHttpConfigSchema } from './custom-http/schema';
import { isKnownAdapterType } from './descriptors';

/**
 * Provider 配置表单校验（W08 §4.2）。
 * 与数据库无关，可单测；baseUrl 的协议限制按运行环境收敛。
 */

const ADAPTER_VALUES = ['openai_images', 'custom_http', 'mock'] as const;

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isLocalHost(host: string): boolean {
  const normalized = host.toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized.endsWith('.localhost')
  );
}

export const providerConfigBaseSchema = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(2, '名称至少 2 个字符').max(64, '名称最多 64 个字符'),
  baseUrl: z
    .string()
    .trim()
    .min(1, '请填写 Base URL')
    .max(2048)
    .transform(normalizeBaseUrl)
    .refine((value) => /^https?:\/\//i.test(value), 'Base URL 必须是以 http(s):// 开头'),
  token: z.string().max(500, 'Token 过长').optional(),
  adapterType: z.enum(ADAPTER_VALUES, '请选择适配器类型'),
  defaultModel: z
    .string()
    .trim()
    .min(1, '请填写模型名称')
    .max(128, '模型名称最多 128 个字符'),
  timeoutSeconds: z.coerce
    .number()
    .int('超时必须是整数')
    .min(10, '超时不能小于 10 秒')
    .max(300, '超时不能大于 300 秒')
    .default(120),
  enabled: z.boolean().default(true),
  isDefault: z.boolean().default(false),
  extraConfig: z.unknown().optional(),
});

type ProviderRefinementInput = {
  baseUrl: string;
  adapterType: string;
  extraConfig?: unknown;
};

type RefinementIssue = { path: PropertyKey[]; message: string };

/** 配置校验规则：保存与“草稿测试连接”共用，避免两套判定。 */
function collectProviderConfigIssues(value: ProviderRefinementInput): RefinementIssue[] {
  const issues: RefinementIssue[] = [];

  let url: URL;
  try {
    url = new URL(value.baseUrl);
  } catch {
    issues.push({ path: ['baseUrl'], message: 'Base URL 不是合法的地址' });
    return issues;
  }

  const production = getEnv().NODE_ENV === 'production';
  if (production && url.protocol !== 'https:' && !isLocalHost(url.hostname)) {
    issues.push({ path: ['baseUrl'], message: '生产环境只允许 https 地址' });
  }

  if (!isKnownAdapterType(value.adapterType)) {
    issues.push({ path: ['adapterType'], message: '不支持的适配器类型' });
    return issues;
  }

  const hasExtra = value.extraConfig !== undefined && value.extraConfig !== null;
  if (value.adapterType !== 'custom_http') {
    if (hasExtra) {
      issues.push({ path: ['extraConfig'], message: '只有自定义 HTTP 适配器需要高级配置' });
    }
    return issues;
  }

  const parsed = customHttpConfigSchema.safeParse(value.extraConfig ?? {});
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({
        path: ['extraConfig', ...issue.path],
        message: issue.message,
      });
    }
  }

  return issues;
}

export const providerConfigInputSchema = providerConfigBaseSchema.superRefine((value, ctx) => {
  for (const issue of collectProviderConfigIssues(value)) {
    ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
  }
});

/**
 * 草稿测试连接：W08 §4.4 的 draft 不包含名称，允许直接测试未保存配置。
 */
export const providerConfigDraftSchema = providerConfigBaseSchema
  .omit({ name: true })
  .extend({ existingId: z.uuid().optional() })
  .superRefine((value, ctx) => {
    for (const issue of collectProviderConfigIssues(value)) {
      ctx.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    }
  });

export type ProviderConfigInput = z.infer<typeof providerConfigInputSchema>;
export type ProviderConfigDraft = z.infer<typeof providerConfigDraftSchema>;

/** 新建时必须提供 Token；更新时留空表示保留原密文。 */
export function requireTokenForCreate(input: ProviderConfigInput): string | null {
  const token = input.token?.trim();
  if (!token) return null;
  return token;
}