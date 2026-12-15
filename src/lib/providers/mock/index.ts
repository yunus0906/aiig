import { randomUUID } from 'node:crypto';

import sharp from 'sharp';

import { ProviderError, type ProviderErrorCode } from '../errors';
import type {
  ProviderAdapter,
  ProviderCapabilities,
  ProviderGenerateInput,
  ProviderGenerateResult,
  ProviderPollResult,
  ResolvedProviderConfig,
} from '../types';

/**
 * Mock 适配器（W05 §3.9）。
 * 用途：本地与 CI 跑通"提交 → 队列 → 执行 → 落 S3 → 前台展示"的完整链路，不消耗真实额度。
 * 生产环境默认不注册（除非显式 ALLOW_MOCK_IN_PRODUCTION=true）。
 */

type MockOptions = {
  async: boolean;
  latencyMs: number;
  asyncMs: number;
  failRate: number;
  failMode: 'none' | 'always' | 'once';
};

type MockPendingTask = {
  createdAt: number;
  prompt: string;
  size?: string;
  asyncMs: number;
};

/**
 * 异步任务的待轮询状态必须跨适配器实例共享：
 * Worker 每次执行/轮询都会 createAdapter，实例级 Map 会导致轮询查不到任务。
 * Mock 仅用于开发/测试与单 Worker 进程，进程内共享即可。
 */
const pendingTasks = new Map<string, MockPendingTask>();
let failOnceConsumed = false;

function parseOptions(extraConfig: Record<string, unknown>): MockOptions {
  const number = (value: unknown, fallback: number): number => {
    const parsed = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  return {
    async: extraConfig.async === true || process.env.MOCK_ASYNC === 'true',
    latencyMs: number(extraConfig.latencyMs, number(process.env.MOCK_LATENCY_MS, 300)),
    asyncMs: number(extraConfig.asyncMs, 1500),
    failRate: Math.min(1, Math.max(0, number(extraConfig.failRate, number(process.env.MOCK_FAIL_RATE, 0)))),
    failMode: extraConfig.failMode === 'always' ? 'always' : extraConfig.failMode === 'once' ? 'once' : 'none',
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function parseSize(size: string | undefined): { width: number; height: number } {
  const match = size?.match(/^(\d{2,5})x(\d{2,5})$/);
  if (!match) return { width: 1024, height: 1024 };
  return { width: Number(match[1]), height: Number(match[2]) };
}

/** 生成一张带提示词摘要的渐变占位图，便于肉眼确认链路。 */
async function renderPlaceholder(prompt: string, size?: string): Promise<Buffer> {
  const { width, height } = parseSize(size);
  const summary = escapeXml(prompt.replace(/\s+/g, ' ').slice(0, 42));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1c1917"/>
        <stop offset="55%" stop-color="#57534e"/>
        <stop offset="100%" stop-color="#a8a29e"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <text x="50%" y="47%" fill="#fafafa" font-family="sans-serif" font-size="${Math.round(width / 20)}" text-anchor="middle">MOCK</text>
    <text x="50%" y="57%" fill="#e7e5e4" font-family="sans-serif" font-size="${Math.round(width / 38)}" text-anchor="middle">${summary}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).png({ compressionLevel: 6 }).toBuffer();
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new ProviderError('PROVIDER_TIMEOUT', { message: 'mock aborted' }));
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function createMockAdapter(config: ResolvedProviderConfig): ProviderAdapter {
  const options = parseOptions(config.extraConfig ?? {});

  const capabilities: ProviderCapabilities = {
    textToImage: true,
    imageToImage: true,
    mask: false,
    sizes: ['1024x1024', '768x1024', '1024x768'],
    maxImagesPerRequest: 1,
    supportsAsync: options.async,
    supportedModels: ['mock-image-v1'],
  };

  function maybeFail(): void {
    if (options.failMode === 'always') {
      throw new ProviderError('PROVIDER_UNAVAILABLE', { message: 'mock always fails' });
    }
    if (options.failMode === 'once' && !failOnceConsumed) {
      failOnceConsumed = true;
      throw new ProviderError('PROVIDER_UNAVAILABLE', { message: 'mock fails once' });
    }
    if (options.failRate > 0 && Math.random() < options.failRate) {
      throw new ProviderError('PROVIDER_UNAVAILABLE', { message: 'mock random failure' });
    }
  }

  return {
    type: 'mock',
    capabilities,

    async generate(input: ProviderGenerateInput): Promise<ProviderGenerateResult> {
      await delay(options.latencyMs, input.signal);
      maybeFail();

      if (options.async) {
        const providerTaskId = randomUUID();
        pendingTasks.set(providerTaskId, {
          createdAt: Date.now(),
          prompt: input.prompt,
          size: input.size,
          asyncMs: options.asyncMs,
        });
        return {
          kind: 'pending',
          providerTaskId,
          nextPollAt: new Date(Date.now() + 500),
        };
      }

      const buffer = await renderPlaceholder(input.prompt, input.size);
      return { kind: 'inline', images: [{ buffer, mime: 'image/png' }] };
    },

    async poll(
      providerTaskId: string,
      pollOptions: { signal: AbortSignal; timeoutMs: number },
    ): Promise<ProviderPollResult> {
      const task = pendingTasks.get(providerTaskId);
      if (!task) {
        return {
          kind: 'failed',
          code: 'PROVIDER_BAD_RESPONSE' as ProviderErrorCode,
          message: 'mock task not found',
        };
      }

      const elapsed = Date.now() - task.createdAt;
      if (elapsed < task.asyncMs) {
        await delay(Math.min(200, task.asyncMs - elapsed), pollOptions.signal);
        return { kind: 'pending', nextPollAt: new Date(Date.now() + 500) };
      }

      pendingTasks.delete(providerTaskId);
      const buffer = await renderPlaceholder(task.prompt, task.size);
      return { kind: 'done', images: [{ buffer, mime: 'image/png' }] };
    },

    async testConnection() {
      return {
        ok: true,
        httpStatus: 200,
        latencyMs: 1,
        message: `Mock 适配器（异步=${options.async}，延迟=${options.latencyMs}ms）`,
      };
    },
  };
}