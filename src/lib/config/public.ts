import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { capabilityPayloadFor } from '@/lib/providers/descriptors';
import { getSettings } from '@/lib/settings';

/**
 * 公共配置（W11 §5）。
 * 只输出站点文案、限制与能力，不暴露 Token、Base URL、模型名、Provider ID。
 * 路由与 Server Component 共用本函数；缓存靠响应头，前端立即生效。
 */

export type PublicConfig = {
  site: { title: string; description: string };
  limits: {
    maxSizeMb: number;
    maxPixels: number;
    promptMaxLength: number;
    allowedMimeTypes: string[];
    perMinute: number;
    dailyLimit: number;
  };
  privacyNotice: string;
  providerReady: boolean;
  capabilities: { supportsTextToImage: boolean; supportsImageToImage: boolean };
};

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

export async function getPublicConfig(): Promise<PublicConfig> {
  const settings = await getSettings();

  const base: PublicConfig = {
    site: { title: settings.siteTitle, description: settings.siteDescription },
    limits: {
      maxSizeMb: settings.uploadMaxSizeMb,
      maxPixels: settings.uploadMaxPixels,
      promptMaxLength: settings.promptMaxLength,
      allowedMimeTypes: ALLOWED_MIME_TYPES,
      perMinute: settings.generatePerMinute,
      dailyLimit: settings.generateDailyLimit,
    },
    privacyNotice: settings.privacyNotice,
    providerReady: false,
    capabilities: { supportsTextToImage: false, supportsImageToImage: false },
  };

  const provider = await prisma.providerConfig.findFirst({
    where: { isDefault: true },
    select: { id: true, adapterType: true, defaultModel: true, enabled: true },
  });

  if (!provider || !provider.enabled) return base;

  try {
    const capabilities = capabilityPayloadFor(provider.adapterType, provider.defaultModel);
    return {
      ...base,
      providerReady: true,
      capabilities: {
        supportsTextToImage: capabilities.supportsTextToImage,
        supportsImageToImage: capabilities.supportsImageToImage,
      },
    };
  } catch (error) {
    logger.warn({ err: error, providerId: provider.id }, 'failed to read provider capabilities');
    return base;
  }
}