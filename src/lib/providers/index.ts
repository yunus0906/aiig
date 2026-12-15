import { isMockAllowed } from '@/lib/env';

import { createCustomHttpAdapter } from './custom-http';
import { createMockAdapter } from './mock';
import { createOpenAIAdapter } from './openai';
import { listRegisteredAdapters, registerAdapter } from './registry';

/**
 * 适配器注册入口（W05 §3.4）。
 * 采用惰性注册：避免在模块加载阶段读取环境变量（构建期没有 .env）。
 */

let initialized = false;

export function ensureAdaptersRegistered(): void {
  if (initialized) return;

  registerAdapter('openai_images', createOpenAIAdapter);
  registerAdapter('custom_http', createCustomHttpAdapter);

  if (isMockAllowed()) {
    registerAdapter('mock', createMockAdapter);
  }

  initialized = true;
}

export function availableAdapterTypes(): string[] {
  ensureAdaptersRegistered();
  return listRegisteredAdapters();
}

export * from './types';
export * from './errors';
export { createAdapter } from './registry';
export { CUSTOM_HTTP_EXAMPLES } from './custom-http/examples';
export { openAICapabilitiesFor, KNOWN_OPENAI_IMAGE_MODELS } from './openai/capabilities';