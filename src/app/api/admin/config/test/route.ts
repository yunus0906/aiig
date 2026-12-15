import type { NextRequest } from 'next/server';
import { z } from 'zod';

import { writeAuditLog } from '@/lib/audit';
import { requireAdminRequest } from '@/lib/auth/guard';
import { decryptToken, TokenDecryptError } from '@/lib/crypto/token';
import { hashIdentifier } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { AppError, fieldsFromZod } from '@/lib/http/errors';
import { enforceRateLimit } from '@/lib/http/rate-limit';
import { getClientIp, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { findProviderConfig, runConnectionTest } from '@/lib/providers/config';
import { providerConfigBaseSchema, providerConfigInputSchema } from '@/lib/providers/config-schema';
import type { ResolvedProviderConfig } from '@/lib/providers/types';

export const runtime = 'nodejs';
export const maxDuration = 30;

const bodySchema = z.union([
  z.object({ id: z.uuid() }),
  z.object({ draft: providerConfigBaseSchema.extend({ existingId: z.uuid().optional() }) }),
]);

/**
 * POST /api/admin/config/test
 * 二选一：{ id } 或 { draft: {...} }。
 * 连通与否都返回 200；草稿测试不落库，正式配置测试写 api_test_logs。
 */
export const POST = withApi('admin/config:test', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);

  await enforceRateLimit('PROVIDER_TEST_RATE_LIMITED', {
    bucket: 'provider_test',
    key: admin.id,
    limit: 10,
    windowSeconds: 60,
  });

  const raw = await readJsonBody(request).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', {
      message: '请提供 id 或完整的 draft 配置',
      fields: fieldsFromZod(parsed.error),
    });
  }

  if ('id' in parsed.data) {
    return testSavedConfig(parsed.data.id, admin.id, request);
  }

  const refined = providerConfigInputSchema.safeParse(parsed.data.draft);
  if (!refined.success) {
    throw new AppError('VALIDATION_ERROR', { fields: fieldsFromZod(refined.error) });
  }

  return testDraftConfig(parsed.data.draft, admin.id);
});

async function testSavedConfig(id: string, adminUserId: string, request: NextRequest) {
  const row = await findProviderConfig(id);
  if (!row) throw new AppError('PROVIDER_NOT_FOUND');

  let apiKey: string;
  try {
    apiKey = decryptToken(row.tokenEncrypted);
  } catch (error) {
    if (error instanceof TokenDecryptError) {
      throw new AppError('VALIDATION_ERROR', {
        message: '无法解密 Token，请重新填写',
        fields: { token: '无法解密 Token，请重新填写' },
      });
    }
    throw error;
  }

  const config: ResolvedProviderConfig = {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    apiKey,
    model: row.defaultModel,
    timeoutSeconds: row.timeoutSeconds,
    extraConfig: (row.extraConfig as Record<string, unknown> | null) ?? {},
  };

  const outcome = await runConnectionTest({ adapterType: row.adapterType, config });

  await prisma.$transaction([
    prisma.apiTestLog.create({
      data: {
        providerConfigId: row.id,
        status: outcome.ok ? 'success' : 'failed',
        httpStatus: outcome.httpStatus ?? null,
        latencyMs: outcome.latencyMs,
        errorCode: outcome.errorCode ?? null,
        message: outcome.message.slice(0, 500),
      },
    }),
    prisma.providerConfig.update({
      where: { id: row.id },
      data: {
        lastTestStatus: outcome.ok ? 'success' : 'failed',
        lastTestAt: new Date(outcome.testedAt),
      },
    }),
  ]);

  await writeAuditLog({
    adminUserId,
    action: 'provider.test',
    targetType: 'provider_config',
    targetId: row.id,
    meta: {
      ok: outcome.ok,
      httpStatus: outcome.httpStatus ?? null,
      errorCode: outcome.errorCode ?? null,
      latencyMs: outcome.latencyMs,
    },
    ipHash: hashIdentifier(getClientIp(request)),
  });

  return apiSuccess({ result: outcome });
}

async function testDraftConfig(
  draft: z.infer<typeof providerConfigBaseSchema> & { existingId?: string },
  adminUserId: string,
) {
  let apiKey = draft.token?.trim() ?? '';

  if (!apiKey && draft.existingId) {
    const existing = await findProviderConfig(draft.existingId);
    if (!existing) throw new AppError('PROVIDER_NOT_FOUND');
    try {
      apiKey = decryptToken(existing.tokenEncrypted);
    } catch {
      throw new AppError('VALIDATION_ERROR', {
        message: '无法解密 Token，请重新填写',
        fields: { token: '无法解密 Token，请重新填写' },
      });
    }
  }

  if (!apiKey) {
    throw new AppError('VALIDATION_ERROR', {
      message: '请先填写 Token 再测试',
      fields: { token: '请先填写 Token 再测试' },
    });
  }

  const config: ResolvedProviderConfig = {
    id: draft.existingId ?? 'draft',
    name: 'draft',
    baseUrl: draft.baseUrl,
    apiKey,
    model: draft.defaultModel,
    timeoutSeconds: draft.timeoutSeconds,
    extraConfig: (draft.extraConfig as Record<string, unknown> | null) ?? {},
  };

  const outcome = await runConnectionTest({ adapterType: draft.adapterType, config });

  await writeAuditLog({
    adminUserId,
    action: 'provider.test',
    targetType: 'provider_config',
    targetId: draft.existingId,
    meta: {
      draft: !draft.existingId,
      ok: outcome.ok,
      httpStatus: outcome.httpStatus ?? null,
      errorCode: outcome.errorCode ?? null,
    },
  });

  return apiSuccess({ result: outcome });
}