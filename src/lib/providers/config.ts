import type { AdapterType, ApiMode, Prisma, ProviderType, TestStatus } from '@prisma/client';

import { decryptToken } from '@/lib/crypto/token';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { logger } from '@/lib/logger';

import { ProviderError } from './errors';
import { ensureAdaptersRegistered } from './index';
import { createAdapter } from './registry';
import type { ProviderTestResult, ResolvedProviderConfig } from './types';

/**
 * Provider 配置的读取与解析（W08）。
 * `tokenEncrypted` 只在本文件解密，其它模块一律通过 `resolveProviderConfig` 拿明文。
 */

export const providerConfigSelect = {
  id: true,
  name: true,
  baseUrl: true,
  tokenEncrypted: true,
  adapterType: true,
  providerType: true,
  apiMode: true,
  defaultModel: true,
  timeoutSeconds: true,
  enabled: true,
  isDefault: true,
  extraConfig: true,
  lastTestStatus: true,
  lastTestAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProviderConfigSelect;

export type ProviderConfigRow = Prisma.ProviderConfigGetPayload<{
  select: typeof providerConfigSelect;
}>;

export type ProviderConfigView = {
  id: string;
  name: string;
  baseUrl: string;
  adapterType: AdapterType;
  providerType: ProviderType;
  apiMode: ApiMode;
  defaultModel: string;
  timeoutSeconds: number;
  enabled: boolean;
  isDefault: boolean;
  hasToken: boolean;
  /** 仅后台管理员接口返回：编辑弹窗按密码框回显（默认隐藏，可切换显示）。 */
  token: string;
  extraConfig: unknown;
  lastTestStatus: TestStatus | null;
  lastTestAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * 后台配置视图：API Key 解密后供管理员编辑弹窗回显（密码框默认隐藏）。
 * 解密失败时返回空串，让管理员重新填写；密文本身不输出。
 */
export function toProviderConfigView(row: ProviderConfigRow): ProviderConfigView {
  let token = '';
  try {
    token = decryptToken(row.tokenEncrypted);
  } catch (error) {
    logger.warn({ err: error, configId: row.id }, 'admin view token decrypt failed');
  }

  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    adapterType: row.adapterType,
    providerType: row.providerType,
    apiMode: row.apiMode,
    defaultModel: row.defaultModel,
    timeoutSeconds: row.timeoutSeconds,
    enabled: row.enabled,
    isDefault: row.isDefault,
    hasToken: Boolean(row.tokenEncrypted),
    token,
    extraConfig: row.extraConfig ?? null,
    lastTestStatus: row.lastTestStatus,
    lastTestAt: row.lastTestAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listProviderConfigs(): Promise<ProviderConfigRow[]> {
  return prisma.providerConfig.findMany({
    select: providerConfigSelect,
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
}

export async function findProviderConfig(id: string): Promise<ProviderConfigRow | null> {
  return prisma.providerConfig.findUnique({ where: { id }, select: providerConfigSelect });
}

/**
 * 解密为适配器可用的配置。解密失败统一抛 AppError，对外只提示"配置异常"。
 */
export function resolveProviderConfig(row: ProviderConfigRow): ResolvedProviderConfig {
  ensureAdaptersRegistered();

  let apiKey: string;
  try {
    apiKey = decryptToken(row.tokenEncrypted);
  } catch (error) {
    logger.error({ err: error, configId: row.id }, 'token decrypt failed');
    throw new AppError('PROVIDER_UNAVAILABLE', {
      message: '生图服务配置异常，请联系管理员',
    });
  }

  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    apiKey,
    model: row.defaultModel,
    timeoutSeconds: row.timeoutSeconds,
    extraConfig: (row.extraConfig as Record<string, unknown> | null) ?? {},
  };
}

/** 默认配置：优先 isDefault，其次第一条启用的配置。 */
export async function findDefaultProviderRow(): Promise<ProviderConfigRow | null> {
  const preferred = await prisma.providerConfig.findFirst({
    where: { isDefault: true, enabled: true },
    select: providerConfigSelect,
  });
  if (preferred) return preferred;

  return prisma.providerConfig.findFirst({
    where: { enabled: true },
    select: providerConfigSelect,
    orderBy: { createdAt: 'asc' },
  });
}

export type TestOutcome = {
  ok: boolean;
  httpStatus?: number;
  latencyMs: number;
  errorCode?: string;
  message: string;
  testedAt: string;
};

function messageForCode(code: string): string {
  switch (code) {
    case 'PROVIDER_AUTH_FAILED':
      return '生图服务鉴权失败，请检查 Token';
    case 'PROVIDER_RATE_LIMITED':
      return '生图服务限流，请稍后再试';
    case 'PROVIDER_TIMEOUT':
      return '连接超时，请检查网络或 Base URL';
    case 'PROVIDER_UNAVAILABLE':
      return '服务暂时不可用，请检查网络或 Base URL';
    default:
      return '连接测试失败';
  }
}

/** 统一执行适配器连接测试，最多 15 秒（W08 §4.4）。 */
export async function runConnectionTest(input: {
  adapterType: AdapterType;
  config: ResolvedProviderConfig;
}): Promise<TestOutcome> {
  ensureAdaptersRegistered();
  const timeoutMs = 15_000;
  const startedAt = Date.now();

  try {
    const adapter = createAdapter({ ...input.config, adapterType: input.adapterType });
    const result: ProviderTestResult = await adapter.testConnection({
      signal: AbortSignal.timeout(timeoutMs),
      timeoutMs,
    });

    const errorCode = result.ok ? undefined : inferredCode(result);

    return {
      ok: result.ok,
      httpStatus: result.httpStatus,
      latencyMs: result.latencyMs,
      errorCode,
      message: result.message ?? (result.ok ? '连接正常' : messageForCode(errorCode ?? '')),
      testedAt: new Date().toISOString(),
    };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    if (error instanceof ProviderError) {
      return {
        ok: false,
        latencyMs,
        errorCode: error.code,
        message: messageForCode(error.code),
        testedAt: new Date().toISOString(),
      };
    }

    logger.warn({ err: error }, 'provider test failed unexpectedly');
    return {
      ok: false,
      latencyMs,
      errorCode: 'PROVIDER_UNAVAILABLE',
      message: '连接测试失败，请检查 Base URL 与网络',
      testedAt: new Date().toISOString(),
    };
  }
}

function inferredCode(result: ProviderTestResult): string {
  if (result.httpStatus === 401 || result.httpStatus === 403) return 'PROVIDER_AUTH_FAILED';
  if (result.httpStatus === 429) return 'PROVIDER_RATE_LIMITED';
  if (result.httpStatus && result.httpStatus >= 500) return 'PROVIDER_UNAVAILABLE';
  if (result.message?.includes('超时')) return 'PROVIDER_TIMEOUT';
  return 'PROVIDER_UNAVAILABLE';
}