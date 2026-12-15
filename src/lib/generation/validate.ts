import type { AdapterType, Style } from '@prisma/client';

import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { capabilityPayloadFor, type CapabilityPayload } from '@/lib/providers/descriptors';
import { getSettings } from '@/lib/settings';

import { MAX_FINAL_PROMPT_LENGTH, composePrompt } from './prompt';

/**
 * 生成前校验矩阵（W10 §3）。
 * 服务端独立执行，完全不信任前端；任何一步命中即抛出带错误码的 AppError。
 */

export type GenerationInput = {
  styleId?: string;
  prompt?: string;
  fileId?: string;
  size?: string;
  idempotencyKey?: string;
};

export type ValidatedFile = {
  id: string;
  storageKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
};

export type ValidatedGeneration = {
  mode: 'style' | 'text_to_image' | 'image_to_image';
  style: Style | null;
  userPrompt: string;
  finalPrompt: string;
  file: ValidatedFile | null;
  size: string;
  provider: { id: string; adapterType: AdapterType; model: string };
  capabilities: CapabilityPayload;
};

function assertPromptAllowed(prompt: string, denylist: string[]): void {
  if (denylist.length === 0) return;
  const normalized = prompt.toLowerCase();
  const hit = denylist.find((word) => word && normalized.includes(word.toLowerCase()));
  if (hit) {
    throw new AppError('CONTENT_BLOCKED');
  }
}

export async function validateGenerationRequest(
  input: GenerationInput,
  visitorId: string,
): Promise<ValidatedGeneration> {
  const settings = await getSettings();
  const userPrompt = (input.prompt ?? '').trim();

  let style: Style | null = null;
  if (input.styleId) {
    style = await prisma.style.findUnique({ where: { id: input.styleId } });
    if (!style) throw new AppError('STYLE_NOT_FOUND');
    if (!style.enabled) throw new AppError('STYLE_DISABLED');
    if (!input.fileId) throw new AppError('IMAGE_REQUIRED_FOR_STYLE');
  } else if (!userPrompt) {
    throw new AppError('PROMPT_REQUIRED');
  }

  let file: ValidatedFile | null = null;
  if (input.fileId) {
    const record = await prisma.uploadedFile.findUnique({
      where: { id: input.fileId },
      select: {
        id: true,
        storageKey: true,
        mimeType: true,
        width: true,
        height: true,
        sizeBytes: true,
        purpose: true,
        visitorId: true,
        expiresAt: true,
      },
    });

    if (!record || record.purpose !== 'input') throw new AppError('FILE_NOT_FOUND');
    if (record.expiresAt && record.expiresAt.getTime() < Date.now()) {
      throw new AppError('FILE_NOT_FOUND');
    }
    if (record.visitorId !== visitorId) throw new AppError('FILE_FORBIDDEN');

    file = {
      id: record.id,
      storageKey: record.storageKey,
      mimeType: record.mimeType,
      width: record.width,
      height: record.height,
      sizeBytes: record.sizeBytes,
    };
  }

  const mode: ValidatedGeneration['mode'] = style
    ? 'style'
    : file
      ? 'image_to_image'
      : 'text_to_image';

  const finalPrompt = composePrompt({
    mode,
    stylePrompt: style?.prompt,
    userPrompt,
  });

  if (userPrompt.length > settings.promptMaxLength) {
    throw new AppError('PROMPT_TOO_LONG', {
      message: `描述最多 ${settings.promptMaxLength} 个字符`,
      fields: { prompt: `描述最多 ${settings.promptMaxLength} 个字符` },
    });
  }

  if (finalPrompt.length > MAX_FINAL_PROMPT_LENGTH) {
    throw new AppError('PROMPT_TOO_LONG', { message: '组合后的描述过长，请精简内容' });
  }

  assertPromptAllowed(finalPrompt, settings.contentDenylist);

  const providerRow = await prisma.providerConfig.findFirst({
    where: { isDefault: true },
    select: { id: true, adapterType: true, defaultModel: true, enabled: true },
  });

  if (!providerRow) throw new AppError('PROVIDER_NOT_CONFIGURED');
  if (!providerRow.enabled) throw new AppError('PROVIDER_DISABLED');

  const capabilities = capabilityPayloadFor(providerRow.adapterType, providerRow.defaultModel);

  if (mode === 'text_to_image' && !capabilities.supportsTextToImage) {
    throw new AppError('UNSUPPORTED_CAPABILITY', { message: '当前模型不支持文生图' });
  }

  if ((mode === 'style' || mode === 'image_to_image') && !capabilities.supportsImageToImage) {
    throw new AppError('UNSUPPORTED_CAPABILITY', { message: '当前生图服务不支持参考图生成' });
  }

  const requestedSize = (input.size ?? '').trim();
  const size = requestedSize || capabilities.defaultSize;

  if (!capabilities.sizes.some((item) => item.value === size)) {
    throw new AppError('SIZE_UNSUPPORTED', {
      fields: { size: '当前模型不支持该尺寸' },
    });
  }

  return {
    mode,
    style,
    userPrompt,
    finalPrompt,
    file,
    size,
    provider: {
      id: providerRow.id,
      adapterType: providerRow.adapterType,
      model: providerRow.defaultModel,
    },
    capabilities,
  };
}