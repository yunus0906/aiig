import type { AdapterType } from '@prisma/client';

import type { ProviderAdapter, ProviderCapabilities, ResolvedProviderConfig } from './types';

/**
 * 适配器注册表（W05 §3.4）。
 * 适配器在 `providers/index.ts` 中显式注册；不在注册表中的类型直接报错，
 * 避免数据库里出现一个"看起来能选、实际跑不通"的 adapter_type。
 */

export type ProviderAdapterFactory = (config: ResolvedProviderConfig) => ProviderAdapter;

const registry = new Map<AdapterType, ProviderAdapterFactory>();

export function registerAdapter(type: AdapterType, factory: ProviderAdapterFactory): void {
  registry.set(type, factory);
}

export function hasAdapter(type: AdapterType): boolean {
  return registry.has(type);
}

export function listRegisteredAdapters(): AdapterType[] {
  return [...registry.keys()];
}

export function createAdapter(
  config: ResolvedProviderConfig & { adapterType: AdapterType },
): ProviderAdapter {
  const factory = registry.get(config.adapterType);
  if (!factory) {
    throw new Error(`未注册的适配器类型: ${config.adapterType}`);
  }

  const { adapterType: _adapterType, ...rest } = config;
  return factory(rest);
}

/** 用于后台展示能力矩阵：未注册的类型返回保守能力。 */
export function capabilitiesOf(adapter: ProviderAdapter): ProviderCapabilities {
  return adapter.capabilities;
}