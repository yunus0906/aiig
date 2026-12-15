import type { Prisma } from '@prisma/client';

import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { logger } from '@/lib/logger';
import { getStorage, styleCoverUrl } from '@/lib/storage';

import type { StylePatch } from './schema';

/**
 * 风格领域逻辑（W09）。
 * 约定：封面 key 位于 styles/ 前缀，公开可读；Prompt 只在后台返回，前台接口不含。
 */

export const styleSelect = {
  id: true,
  name: true,
  coverKey: true,
  coverThumbKey: true,
  description: true,
  prompt: true,
  sortOrder: true,
  enabled: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.StyleSelect;

export type StyleRow = Prisma.StyleGetPayload<{ select: typeof styleSelect }>;

export type PublicStyle = {
  id: string;
  name: string;
  coverUrl: string;
  coverThumbUrl: string;
  description: string;
};

export type AdminStyle = PublicStyle & {
  prompt: string;
  sortOrder: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export function toPublicStyle(row: StyleRow): PublicStyle {
  return {
    id: row.id,
    name: row.name,
    coverUrl: styleCoverUrl(row.coverKey),
    coverThumbUrl: styleCoverUrl(row.coverThumbKey ?? row.coverKey),
    description: row.description,
  };
}

export function toAdminStyle(row: StyleRow): AdminStyle {
  return {
    ...toPublicStyle(row),
    prompt: row.prompt,
    sortOrder: row.sortOrder,
    enabled: row.enabled,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listPublicStyles(): Promise<PublicStyle[]> {
  const rows = await prisma.style.findMany({
    where: { enabled: true },
    select: styleSelect,
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
  });
  return rows.map(toPublicStyle);
}

export async function listAllStyles(): Promise<StyleRow[]> {
  return prisma.style.findMany({
    select: styleSelect,
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
  });
}

export async function findStyle(id: string): Promise<StyleRow | null> {
  return prisma.style.findUnique({ where: { id }, select: styleSelect });
}

/**
 * 校验封面归属：必须是 style_cover 用途、由当前管理员上传的记录。
 * 返回存储 key，供 Style 落库。
 */
export async function resolveCoverFile(
  fileId: string,
  adminId: string,
): Promise<{ storageKey: string; thumbKey: string | null }> {
  const file = await prisma.uploadedFile.findUnique({
    where: { id: fileId },
    select: {
      storageKey: true,
      thumbKey: true,
      purpose: true,
      createdByAdminId: true,
    },
  });

  if (!file || file.purpose !== 'style_cover' || file.createdByAdminId !== adminId) {
    throw new AppError('VALIDATION_ERROR', {
      fields: { coverFileId: '封面不存在或不属于当前账号，请重新上传' },
    });
  }

  return { storageKey: file.storageKey, thumbKey: file.thumbKey };
}

async function assertStyleNameAvailable(name: string, excludeId?: string): Promise<void> {
  const existing = await prisma.style.findFirst({
    where: { name, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  if (existing) {
    throw new AppError('STYLE_NAME_EXISTS');
  }
}

/** 新建风格：排序值缺省为当前最大值 + 10。 */
export async function createStyle(input: {
  name: string;
  description: string;
  prompt: string;
  enabled: boolean;
  sortOrder?: number;
  cover: { storageKey: string; thumbKey: string | null };
}): Promise<StyleRow> {
  await assertStyleNameAvailable(input.name);

  let sortOrder = input.sortOrder;
  if (sortOrder === undefined) {
    const max = await prisma.style.aggregate({ _max: { sortOrder: true } });
    sortOrder = (max._max.sortOrder ?? 0) + 10;
  }

  return prisma.style.create({
    data: {
      name: input.name,
      description: input.description,
      prompt: input.prompt,
      coverKey: input.cover.storageKey,
      coverThumbKey: input.cover.thumbKey,
      enabled: input.enabled,
      sortOrder,
    },
    select: styleSelect,
  });
}

/** 上移/下移：与相邻一条交换 sort_order；已在首/尾则原样返回。 */
export async function moveStyle(id: string, direction: 'up' | 'down'): Promise<StyleRow> {
  const current = await findStyle(id);
  if (!current) throw new AppError('STYLE_NOT_FOUND');

  const neighbour = await prisma.style.findFirst({
    where:
      direction === 'up'
        ? { sortOrder: { lt: current.sortOrder } }
        : { sortOrder: { gt: current.sortOrder } },
    select: { id: true, sortOrder: true },
    orderBy: [{ sortOrder: direction === 'up' ? 'desc' : 'asc' }],
  });

  if (!neighbour) return current;

  const [updated] = await prisma.$transaction([
    prisma.style.update({
      where: { id: current.id },
      data: { sortOrder: neighbour.sortOrder },
      select: styleSelect,
    }),
    prisma.style.update({
      where: { id: neighbour.id },
      data: { sortOrder: current.sortOrder },
    }),
  ]);

  return updated;
}

export type UpdateStyleResult = {
  style: StyleRow;
  replacedCoverKey: string | null;
  replacedThumbKey: string | null;
};

export async function updateStyle(
  id: string,
  patch: StylePatch,
  cover?: { storageKey: string; thumbKey: string | null },
): Promise<UpdateStyleResult> {
  const existing = await findStyle(id);
  if (!existing) throw new AppError('STYLE_NOT_FOUND');

  if (patch.name !== undefined && patch.name !== existing.name) {
    await assertStyleNameAvailable(patch.name, id);
  }

  const data: Prisma.StyleUpdateInput = {};
  if (patch.name !== undefined) data.name = patch.name;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.prompt !== undefined) data.prompt = patch.prompt;
  if (patch.enabled !== undefined) data.enabled = patch.enabled;
  if (patch.sortOrder !== undefined) data.sortOrder = patch.sortOrder;

  let replacedCoverKey: string | null = null;
  let replacedThumbKey: string | null = null;

  if (cover) {
    data.coverKey = cover.storageKey;
    data.coverThumbKey = cover.thumbKey;
    replacedCoverKey = existing.coverKey;
    replacedThumbKey = existing.coverThumbKey;
  }

  const style = await prisma.style.update({ where: { id }, data, select: styleSelect });
  return { style, replacedCoverKey, replacedThumbKey };
}

/** 删除风格：任务侧 onDelete: SetNull，历史快照保留；封面对象尽力删除。 */
export async function deleteStyle(id: string): Promise<{ deleted: StyleRow }> {
  const existing = await findStyle(id);
  if (!existing) throw new AppError('STYLE_NOT_FOUND');

  await prisma.style.delete({ where: { id } });
  return { deleted: existing };
}

/** 尽力删除对象与上传记录，失败只记日志（清理任务兜底）。 */
export async function purgeCoverAssets(keys: Array<string | null>): Promise<void> {
  const storage = getStorage();
  for (const key of keys) {
    if (!key) continue;
    try {
      await storage.delete(key);
    } catch (error) {
      logger.warn({ err: error, key }, 'failed to delete style cover object');
    }
  }

  const valid = keys.filter((key): key is string => Boolean(key));
  if (valid.length > 0) {
    try {
      await prisma.uploadedFile.deleteMany({ where: { storageKey: { in: valid } } });
    } catch (error) {
      logger.warn({ err: error }, 'failed to delete style cover records');
    }
  }
}