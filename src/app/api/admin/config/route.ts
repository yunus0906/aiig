import type { NextRequest } from 'next/server';

import { writeAuditLog } from '@/lib/audit';
import { requireAdminRequest } from '@/lib/auth/guard';
import { encryptToken } from '@/lib/crypto/token';
import { hashIdentifier } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { AppError, fieldsFromZod } from '@/lib/http/errors';
import { getClientIp, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { providerConfigInputSchema } from '@/lib/providers/config-schema';
import {
  findProviderConfig,
  listProviderConfigs,
  providerConfigSelect,
  toProviderConfigView,
} from '@/lib/providers/config';
import { adapterTypeOptions, capabilityPayloadFor, modelSuggestionsFor } from '@/lib/providers/descriptors';
import { providerTypeOptions } from '@/lib/providers/provider-types';

export const runtime = 'nodejs';

/**
 * GET /api/admin/config —— 配置列表（仅管理员；API Key 回显供编辑弹窗密码框使用）
 * PUT /api/admin/config —— 新建（无 id，201）或更新（200）
 * DELETE /api/admin/config?id= —— 删除（被任务引用或为默认时拒绝）
 */
export const GET = withApi('admin/config:list', async (request: NextRequest) => {
  await requireAdminRequest(request);

  const [rows, defaults] = await Promise.all([
    listProviderConfigs(),
    prisma.providerConfig.findFirst({
      where: { isDefault: true },
      select: { id: true },
    }),
  ]);

  const adapters = adapterTypeOptions().map((meta) => {
    const capability = capabilityPayloadFor(meta.value, meta.recommendedModel);
    return {
      value: meta.value,
      label: meta.label,
      description: meta.description,
      recommendedModel: meta.recommendedModel,
      modelSuggestions: modelSuggestionsFor(meta.value),
      capabilities: {
        supportsTextToImage: capability.supportsTextToImage,
        supportsImageToImage: capability.supportsImageToImage,
      },
    };
  });

  return apiSuccess({
    configs: rows.map(toProviderConfigView),
    defaultConfigId: defaults?.id ?? null,
    adapterTypes: adapters,
    providerTypes: providerTypeOptions(),
  });
});

export const PUT = withApi('admin/config:save', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);

  const body = await readJsonBody(request).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = providerConfigInputSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', { fields: fieldsFromZod(parsed.error) });
  }

  const input = parsed.data;
  const token = input.token?.trim() ?? '';
  const existing = input.id ? await findProviderConfig(input.id) : null;

  if (input.id && !existing) {
    throw new AppError('PROVIDER_NOT_FOUND');
  }
  if (!existing && !token) {
    throw new AppError('VALIDATION_ERROR', {
      fields: { token: '请填写 Token' },
      message: '新建配置必须填写 Token',
    });
  }
  if (input.isDefault && !input.enabled) {
    throw new AppError('VALIDATION_ERROR', {
      fields: { isDefault: '默认配置必须处于启用状态' },
    });
  }

  // 取消当前默认配置前，必须已经有另一条默认配置接手，避免出现“零默认”导致前台不可用。
  if (existing?.isDefault && !input.isDefault) {
    const otherDefault = await prisma.providerConfig.findFirst({
      where: { isDefault: true, id: { not: existing.id } },
      select: { id: true },
    });
    if (!otherDefault) {
      throw new AppError('VALIDATION_ERROR', {
        fields: { isDefault: '请先将其他配置设为默认' },
        message: '请先将其他配置设为默认',
      });
    }
  }

  const extraConfig =
    input.adapterType === 'custom_http'
      ? (input.extraConfig ?? null)
      : null;

  // 记录切换前的默认配置，供审计使用
  const previousDefault = input.isDefault
    ? await prisma.providerConfig.findFirst({
        where: { isDefault: true, ...(existing ? { id: { not: existing.id } } : {}) },
        select: { id: true },
      })
    : null;

  const saved = await prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.providerConfig.updateMany({
        where: { isDefault: true, ...(existing ? { id: { not: existing.id } } : {}) },
        data: { isDefault: false },
      });
    }

    if (!existing) {
      return tx.providerConfig.create({
        data: {
          name: input.name,
          baseUrl: input.baseUrl,
          tokenEncrypted: encryptToken(token),
          adapterType: input.adapterType,
          providerType: input.providerType,
          apiMode: input.apiMode,
          defaultModel: input.defaultModel,
          timeoutSeconds: input.timeoutSeconds,
          enabled: input.enabled,
          isDefault: input.isDefault,
          extraConfig: extraConfig as never,
        },
        select: providerConfigSelect,
      });
    }

    return tx.providerConfig.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        baseUrl: input.baseUrl,
        ...(token ? { tokenEncrypted: encryptToken(token) } : {}),
        adapterType: input.adapterType,
        providerType: input.providerType,
        apiMode: input.apiMode,
        defaultModel: input.defaultModel,
        timeoutSeconds: input.timeoutSeconds,
        enabled: input.enabled,
        isDefault: input.isDefault,
        extraConfig: extraConfig as never,
      },
      select: providerConfigSelect,
    });
  });

  const ipHash = hashIdentifier(getClientIp(request));
  await writeAuditLog({
    adminUserId: admin.id,
    action: existing ? 'provider.update' : 'provider.create',
    targetType: 'provider_config',
    targetId: saved.id,
    meta: {
      name: saved.name,
      adapterType: saved.adapterType,
      providerType: saved.providerType,
      apiMode: saved.apiMode,
      model: saved.defaultModel,
      enabled: saved.enabled,
      isDefault: saved.isDefault,
      tokenChanged: Boolean(token),
    },
    ipHash,
  });

  if (saved.isDefault && (!existing || !existing.isDefault)) {
    await writeAuditLog({
      adminUserId: admin.id,
      action: 'provider.set_default',
      targetType: 'provider_config',
      targetId: saved.id,
      meta: { name: saved.name, previousDefaultId: previousDefault?.id ?? null },
      ipHash,
    });
  }

  return apiSuccess({ config: toProviderConfigView(saved) }, { status: existing ? 200 : 201 });
});

export const DELETE = withApi('admin/config:delete', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);

  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!id) {
    throw new AppError('VALIDATION_ERROR', { fields: { id: '缺少配置 ID' } });
  }

  const config = await findProviderConfig(id);
  if (!config) {
    throw new AppError('PROVIDER_NOT_FOUND');
  }
  if (config.isDefault) {
    throw new AppError('PROVIDER_LAST_DEFAULT', { message: '请先把其他配置设为默认，再删除该配置' });
  }

  const taskCount = await prisma.generationTask.count({ where: { providerConfigId: id } });
  if (taskCount > 0) {
    throw new AppError('PROVIDER_IN_USE', {
      message: '已有生成记录使用该配置，不能删除，可停用',
    });
  }

  await prisma.providerConfig.delete({ where: { id } });

  await writeAuditLog({
    adminUserId: admin.id,
    action: 'provider.delete',
    targetType: 'provider_config',
    targetId: id,
    meta: { name: config.name, adapterType: config.adapterType },
    ipHash: hashIdentifier(getClientIp(request)),
  });

  return apiSuccess({ id });
});