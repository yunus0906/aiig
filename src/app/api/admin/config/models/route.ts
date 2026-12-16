import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { writeAuditLog } from '@/lib/audit';
import { requireAdminRequest } from '@/lib/auth/guard';
import { decryptToken } from '@/lib/crypto/token';
import { hashIdentifier } from '@/lib/crypto/hash';
import { AppError, fieldsFromZod } from '@/lib/http/errors';
import { enforceRateLimit } from '@/lib/http/rate-limit';
import { getClientIp, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { findProviderConfig } from '@/lib/providers/config';
import { ProviderError } from '@/lib/providers/errors';
import { fetchProviderModels } from '@/lib/providers/model-list';
import { PROVIDER_TYPES } from '@/lib/providers/provider-types';

export const runtime = 'nodejs';
export const maxDuration = 30;

const bodySchema = z.object({
  providerType: z.enum(PROVIDER_TYPES, '请选择服务商类型'),
  baseUrl: z
    .string()
    .trim()
    .min(1, '请先填写 API URL')
    .max(2048)
    .refine((value) => /^https?:\/\//i.test(value), 'API URL 必须是以 http(s):// 开头'),
  apiKey: z.string().max(500).optional(),
  existingId: z.uuid().optional(),
});

/**
 * POST /api/admin/config/models
 * 用草稿的 API URL + API Key（或已保存配置的密文 Key）向上游拉取模型列表。
 * API Key 放在请求体，不进入 URL / 日志。
 */
export const POST = withApi('admin/config:models', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);

  await enforceRateLimit('PROVIDER_MODEL_LIST_RATE_LIMITED', {
    bucket: 'provider_models',
    key: admin.id,
    limit: 10,
    windowSeconds: 60,
  });

  const raw = await readJsonBody(request).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', { fields: fieldsFromZod(parsed.error) });
  }

  const { providerType, existingId } = parsed.data;
  const baseUrl = parsed.data.baseUrl.trim();
  let apiKey = parsed.data.apiKey?.trim() ?? '';

  if (!apiKey && existingId) {
    const existing = await findProviderConfig(existingId);
    if (!existing) throw new AppError('PROVIDER_NOT_FOUND');
    try {
      apiKey = decryptToken(existing.tokenEncrypted);
    } catch {
      throw new AppError('VALIDATION_ERROR', {
        message: '无法解密 API Key，请重新填写',
        fields: { apiKey: '无法解密 API Key，请重新填写' },
      });
    }
  }

  if (!apiKey) {
    throw new AppError('VALIDATION_ERROR', {
      message: '请先填写 API Key',
      fields: { apiKey: '请先填写 API Key' },
    });
  }

  let models: string[];
  try {
    models = await fetchProviderModels({ providerType, baseUrl, apiKey });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof ProviderError) throw modelListError(error);
    throw new AppError('INTERNAL_ERROR');
  }

  await writeAuditLog({
    adminUserId: admin.id,
    action: 'provider.models',
    targetType: 'provider_config',
    targetId: existingId ?? undefined,
    meta: { providerType, count: models.length },
    ipHash: hashIdentifier(getClientIp(request)),
  });

  return apiSuccess({ models });
});

function modelListError(error: ProviderError): AppError {
  switch (error.code) {
    case 'PROVIDER_AUTH_FAILED':
      return new AppError('VALIDATION_ERROR', {
        message: '鉴权失败，请检查 API Key',
        fields: { apiKey: '鉴权失败，请检查 API Key' },
      });
    case 'PROVIDER_RATE_LIMITED':
      return new AppError('PROVIDER_RATE_LIMITED', { message: '上游接口限流，请稍后再试' });
    case 'PROVIDER_TIMEOUT':
      return new AppError('VALIDATION_ERROR', {
        message: '获取模型列表超时，请检查 API URL 或网络',
        fields: { baseUrl: '请求超时' },
      });
    case 'PROVIDER_BAD_RESPONSE':
      return new AppError('VALIDATION_ERROR', { message: '接口返回的模型列表格式无效' });
    case 'PROVIDER_BAD_REQUEST':
      return new AppError('VALIDATION_ERROR', {
        message: 'API URL 不可用或请求被拒绝，请检查 API URL',
        fields: { baseUrl: 'API URL 不可用或请求被拒绝' },
      });
    case 'PROVIDER_UNAVAILABLE':
      return new AppError('VALIDATION_ERROR', {
        message: '无法连接服务商，请检查 API URL 或网络',
        fields: { baseUrl: '无法连接服务商' },
      });
    default:
      return new AppError('VALIDATION_ERROR', { message: '获取模型列表失败，请检查 API URL 与 API Key' });
  }
}