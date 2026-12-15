import { randomUUID } from 'node:crypto';
import type { GenerationTask } from '@prisma/client';
import sharp from 'sharp';

import { decryptToken } from '@/lib/crypto/token';
import { sha256Hex } from '@/lib/crypto/hash';
import { prisma } from '@/lib/db';
import { AppError, type ErrorCode } from '@/lib/http/errors';
import { createThumbnail } from '@/lib/images/process';
import { logger } from '@/lib/logger';
import { downloadImage } from '@/lib/providers/http';
import { ProviderError } from '@/lib/providers/errors';
import { createAdapter } from '@/lib/providers/registry';
import { ensureAdaptersRegistered } from '@/lib/providers';
import type { InputImage, ProviderAdapter, ResolvedProviderConfig } from '@/lib/providers/types';
import { getStorage } from '@/lib/storage';
import { outputImageKey, outputThumbKey } from '@/lib/storage/keys';
import type { StorageDriver } from '@/lib/storage/types';

import {
  markPendingRetry,
  markTaskCompleted,
  markTaskFailed,
  pollRetryDelayMs,
  retryDelayMs,
  schedulePollRetry,
  shouldRetry,
  shouldRetryPoll,
} from './queue';

/**
 * Worker 执行器（W10 §6.2–§6.4）。
 * 事务里不调用上游；S3 写入失败按可重试处理。
 */

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_OUTPUT_PIXELS = 40_000_000;
const INPUT_MAX_EDGE = 2048;

export type ExecuteDeps = {
  storage?: StorageDriver;
};

function retryOrFail(
  task: GenerationTask,
  code: ErrorCode,
  message?: string,
  retryable = true,
): Promise<void> {
  if (shouldRetry(task.attempts, retryable)) {
    return markPendingRetry(task, code, retryDelayMs(task.attempts));
  }
  return markTaskFailed(task, code, message);
}

/**
 * 轮询失败处理：保持 processing 与 provider_task_id，只做退避重试；
 * 连续 3 次失败或错误不可重试时才终止任务。
 */
async function handlePollError(
  task: GenerationTask,
  code: ErrorCode,
  retryable: boolean,
): Promise<void> {
  if (!retryable || !shouldRetryPoll(task.pollAttempts)) {
    await markTaskFailed(task, code);
    return;
  }

  await schedulePollRetry(task, code, pollRetryDelayMs(task.pollAttempts + 1));
}

async function loadProviderConfig(task: GenerationTask): Promise<ResolvedProviderConfig & { adapterType: GenerationTask['adapterType'] }> {
  const row = await prisma.providerConfig.findUnique({
    where: { id: task.providerConfigId },
    select: {
      id: true,
      name: true,
      baseUrl: true,
      tokenEncrypted: true,
      adapterType: true,
      defaultModel: true,
      timeoutSeconds: true,
      enabled: true,
      extraConfig: true,
    },
  });

  if (!row) throw new AppError('PROVIDER_NOT_CONFIGURED');
  if (!row.enabled) throw new AppError('PROVIDER_DISABLED');

  let apiKey: string;
  try {
    apiKey = decryptToken(row.tokenEncrypted);
  } catch (error) {
    logger.error({ err: error, taskId: task.id }, 'decrypt provider token failed');
    throw new AppError('PROVIDER_AUTH_FAILED', { message: '生图服务配置异常' });
  }

  return {
    id: row.id,
    name: row.name,
    baseUrl: row.baseUrl,
    apiKey,
    model: task.modelName || row.defaultModel,
    timeoutSeconds: row.timeoutSeconds,
    extraConfig: (row.extraConfig as Record<string, unknown> | null) ?? {},
    adapterType: row.adapterType,
  };
}

/** 读取输入图并按 W10 §6.2 归一：最长边 2048，PNG 保留 PNG，其余转 JPEG。 */
export async function prepareInputImage(
  key: string,
  storage: StorageDriver,
): Promise<InputImage> {
  const object = await storage.get(key);
  if (!object) throw new AppError('FILE_NOT_FOUND');

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of object.body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buffer.byteLength;
    if (total > MAX_INPUT_BYTES) throw new AppError('IMAGE_TOO_LARGE_FOR_EDIT');
    chunks.push(buffer);
  }

  const raw = Buffer.concat(chunks);

  let metadata;
  try {
    metadata = await sharp(raw, { failOn: 'error' }).metadata();
  } catch {
    throw new AppError('UPLOAD_INVALID_IMAGE');
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  const keepPng = metadata.format === 'png';

  let pipeline = sharp(raw, { failOn: 'error' }).rotate();
  if (Math.max(width, height) > INPUT_MAX_EDGE) {
    pipeline = pipeline.resize({
      width: INPUT_MAX_EDGE,
      height: INPUT_MAX_EDGE,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  const buffer = keepPng
    ? await pipeline.png({ compressionLevel: 6 }).toBuffer()
    : await pipeline.jpeg({ quality: 90, mozjpeg: true }).toBuffer();

  const outputMeta = await sharp(buffer).metadata();

  return {
    buffer,
    mime: keepPng ? 'image/png' : 'image/jpeg',
    filename: keepPng ? 'input.png' : 'input.jpg',
    width: outputMeta.width ?? width,
    height: outputMeta.height ?? height,
  };
}

type OutputImage = { buffer: Buffer; mime: string };

/** 再次校验输出图：可解码、像素上限、非常用格式转 PNG。 */
async function normalizeOutput(image: OutputImage): Promise<{ buffer: Buffer; ext: 'png' | 'jpg' | 'webp'; mime: string }> {
  let metadata;
  try {
    metadata = await sharp(image.buffer, { failOn: 'error' }).metadata();
  } catch {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: '输出图片无法解码' });
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width * height > MAX_OUTPUT_PIXELS) {
    throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: '输出图片像素过大' });
  }

  const format = metadata.format;
  if (format === 'png') return { buffer: image.buffer, ext: 'png', mime: 'image/png' };
  if (format === 'jpeg') return { buffer: image.buffer, ext: 'jpg', mime: 'image/jpeg' };
  if (format === 'webp') return { buffer: image.buffer, ext: 'webp', mime: 'image/webp' };

  const converted = await sharp(image.buffer, { failOn: 'error' }).png({ compressionLevel: 6 }).toBuffer();
  return { buffer: converted, ext: 'png', mime: 'image/png' };
}

async function persistOutput(
  task: GenerationTask,
  image: OutputImage,
  storage: StorageDriver,
): Promise<void> {
  const normalized = await normalizeOutput(image);
  const assetId = randomUUID();

  const imageKey = outputImageKey(task.visitorId, task.id, normalized.ext);
  const thumbKey = outputThumbKey(task.visitorId, task.id);

  const thumb = await createThumbnail(normalized.buffer, 480);

  await storage.put({
    key: imageKey,
    body: normalized.buffer,
    contentType: normalized.mime,
    cacheControl: 'private, max-age=3600',
  });

  try {
    await storage.put({
      key: thumbKey,
      body: thumb,
      contentType: 'image/webp',
      cacheControl: 'private, max-age=3600',
    });

    const meta = await sharp(normalized.buffer).metadata();

    await prisma.uploadedFile.create({
      data: {
        storageKey: imageKey,
        thumbKey,
        purpose: 'output',
        mimeType: normalized.mime,
        sizeBytes: normalized.buffer.byteLength,
        width: meta.width ?? 0,
        height: meta.height ?? 0,
        sha256: sha256Hex(normalized.buffer),
        visitorId: task.visitorId,
      },
    });
  } catch (error) {
    // 不留下半条记录：尽力清理已写入的对象
    await storage.delete(imageKey).catch(() => undefined);
    await storage.delete(thumbKey).catch(() => undefined);
    throw error;
  }

  void assetId;
  await markTaskCompleted(task, { imageKey, thumbKey });
}

function buildAdapter(
  config: ResolvedProviderConfig & { adapterType: GenerationTask['adapterType'] },
): ProviderAdapter {
  ensureAdaptersRegistered();
  return createAdapter(config);
}

export async function executeTask(
  task: GenerationTask,
  deps: ExecuteDeps = {},
): Promise<void> {
  // 已提交到上游的任务只能继续轮询，绝不可重新提交（防御历史数据/异常路径）。
  if (task.providerTaskId) {
    await pollTask(task, deps);
    return;
  }

  const storage = deps.storage ?? getStorage();

  let config: ResolvedProviderConfig & { adapterType: GenerationTask['adapterType'] };
  try {
    config = await loadProviderConfig(task);
  } catch (error) {
    const code: ErrorCode = error instanceof AppError ? error.code : 'PROVIDER_NOT_CONFIGURED';
    await markTaskFailed(task, code);
    return;
  }

  try {
    let inputImage: InputImage | undefined;
    if (task.inputImageKey) {
      inputImage = await prepareInputImage(task.inputImageKey, storage);
    }

    const adapter = buildAdapter(config);
    const timeoutMs = (config.timeoutSeconds + 10) * 1000;

    const startedAt = Date.now();
    const result = await adapter.generate({
      prompt: task.finalPrompt,
      model: task.modelName,
      size: task.requestedSize ?? undefined,
      inputImage,
      signal: AbortSignal.timeout(timeoutMs),
      timeoutMs,
    });

    if (result.kind === 'inline') {
      const first = result.images[0];
      if (!first) throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: '无输出图片' });
      await persistOutput(task, { buffer: first.buffer, mime: first.mime }, storage);
      logger.info(
        { taskId: task.id, status: 'completed', durationMs: Date.now() - startedAt },
        'generation finished',
      );
      return;
    }

    // 异步：记录上游任务 ID，等待轮询
    await prisma.generationTask.update({
      where: { id: task.id },
      data: {
        providerTaskId: result.providerTaskId,
        nextPollAt: result.nextPollAt ?? new Date(Date.now() + 2000),
        pollAttempts: 0,
        lockedAt: null,
        lockedBy: null,
      },
    });

    logger.info(
      { taskId: task.id, providerTaskId: result.providerTaskId, status: 'processing' },
      'generation task submitted upstream',
    );
  } catch (error) {
    if (error instanceof ProviderError) {
      await retryOrFail(task, error.code, undefined, error.retryable);
      return;
    }
    if (error instanceof AppError) {
      const code: ErrorCode =
        error.code === 'FILE_NOT_FOUND'
          ? 'INTERNAL_ERROR'
          : (error.code as ErrorCode);
      await retryOrFail(task, code);
      return;
    }
    if (error instanceof Error && error.name === 'StorageUnavailableError') {
      await retryOrFail(task, 'STORAGE_UNAVAILABLE');
      return;
    }

    logger.error({ err: error, taskId: task.id }, 'generation task crashed');
    await retryOrFail(task, 'INTERNAL_ERROR');
  }
}

/** 异步任务轮询（W10 §6.3）。 */
export async function pollTask(task: GenerationTask, deps: ExecuteDeps = {}): Promise<void> {
  const storage = deps.storage ?? getStorage();

  if (!task.providerTaskId) return;

  let config: ResolvedProviderConfig & { adapterType: GenerationTask['adapterType'] };
  try {
    config = await loadProviderConfig(task);
  } catch (error) {
    const code: ErrorCode = error instanceof AppError ? error.code : 'PROVIDER_NOT_CONFIGURED';
    await markTaskFailed(task, code);
    return;
  }

  try {
    const adapter = buildAdapter(config);
    if (!adapter.poll) {
      await markTaskFailed(task, 'PROVIDER_BAD_REQUEST', '该适配器不支持异步任务');
      return;
    }

    const timeoutMs = (config.timeoutSeconds + 10) * 1000;
    const outcome = await adapter.poll(task.providerTaskId, {
      signal: AbortSignal.timeout(timeoutMs),
      timeoutMs,
    });

    if (outcome.kind === 'done') {
      const first = outcome.images[0];
      if (!first) throw new ProviderError('PROVIDER_BAD_RESPONSE', { message: '无输出图片' });
      await persistOutput(task, { buffer: first.buffer, mime: first.mime }, storage);
      return;
    }

    if (outcome.kind === 'failed') {
      await markTaskFailed(task, outcome.code, outcome.message);
      return;
    }

    await prisma.generationTask.update({
      where: { id: task.id },
      data: {
        nextPollAt: outcome.nextPollAt ?? new Date(Date.now() + 2000),
        errorCode: null,
        errorMessage: null,
        pollAttempts: 0,
        lockedAt: null,
        lockedBy: null,
      },
    });
  } catch (error) {
    if (error instanceof ProviderError) {
      await handlePollError(task, error.code, error.retryable);
      return;
    }
    if (error instanceof Error && error.name === 'StorageUnavailableError') {
      await handlePollError(task, 'STORAGE_UNAVAILABLE', true);
      return;
    }

    logger.error({ err: error, taskId: task.id }, 'generation poll crashed');
    await handlePollError(task, 'INTERNAL_ERROR', true);
  }
}

/** 下载上游返回的 URL 图片（W10 §6.4），带 30MB 限制。 */
export async function fetchOutputFromUrl(url: string): Promise<OutputImage> {
  const { buffer, mime } = await downloadImage(url, {
    timeoutMs: 60_000,
    maxBytes: 30 * 1024 * 1024,
  });
  return { buffer, mime };
}