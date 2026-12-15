import { Prisma, type GenerationTask } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';

import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { logger } from '@/lib/logger';
import { getStorage, mediaUrl } from '@/lib/storage';

/** 生成记录（W16 §4）。列表不返回 finalPrompt 与图片地址，减小体积。 */

const TZ = 'Asia/Shanghai';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RecordListQuery = {
  page: number;
  pageSize: number;
  status?: 'pending' | 'processing' | 'completed' | 'failed';
  mode?: 'style' | 'text_to_image' | 'image_to_image';
  styleId?: string;
  from?: string;
  to?: string;
  q?: string;
};

export type RecordListItem = {
  id: string;
  status: GenerationTask['status'];
  mode: GenerationTask['mode'];
  styleName: string | null;
  userPrompt: string;
  model: string;
  adapterType: GenerationTask['adapterType'];
  durationMs: number | null;
  errorCode: string | null;
  createdAt: string;
  completedAt: string | null;
};

export type RecordListResult = {
  items: RecordListItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

function dayStart(date: string): Date {
  return fromZonedTime(`${date}T00:00:00`, TZ);
}

function dayEndExclusive(date: string): Date {
  return fromZonedTime(`${date}T00:00:00`, TZ);
}

export function parseRecordQuery(searchParams: URLSearchParams): RecordListQuery {
  const page = Math.max(1, Number(searchParams.get('page') ?? 1) || 1);
  const rawPageSize = Number(searchParams.get('pageSize') ?? 20) || 20;
  const pageSize = Math.min(100, Math.max(1, rawPageSize));

  const status = searchParams.get('status');
  const mode = searchParams.get('mode');
  const styleId = searchParams.get('styleId');
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const q = searchParams.get('q')?.trim();

  return {
    page,
    pageSize,
    status:
      status === 'pending' || status === 'processing' || status === 'completed' || status === 'failed'
        ? status
        : undefined,
    mode:
      mode === 'style' || mode === 'text_to_image' || mode === 'image_to_image' ? mode : undefined,
    styleId: styleId && UUID_RE.test(styleId) ? styleId : undefined,
    from: from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : undefined,
    to: to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : undefined,
    q: q || undefined,
  };
}

function buildWhere(query: RecordListQuery): Prisma.GenerationTaskWhereInput {
  const where: Prisma.GenerationTaskWhereInput = {};
  if (query.status) where.status = query.status;
  if (query.mode) where.mode = query.mode;
  if (query.styleId) where.styleId = query.styleId;

  if (query.from || query.to) {
    where.createdAt = {};
    if (query.from) where.createdAt.gte = dayStart(query.from);
    if (query.to) {
      const end = dayEndExclusive(query.to);
      end.setUTCDate(end.getUTCDate() + 1);
      where.createdAt.lt = end;
    }
  }

  if (query.q) {
    // UUID 列不支持前缀匹配，只做完整 ID 命中；其余按风格名模糊查。
    where.OR = [
      ...(UUID_RE.test(query.q) ? [{ id: query.q }] : []),
      { styleNameSnapshot: { contains: query.q, mode: 'insensitive' as const } },
    ];
  }

  return where;
}

export async function listRecords(query: RecordListQuery): Promise<RecordListResult> {
  const where = buildWhere(query);
  const [total, rows] = await Promise.all([
    prisma.generationTask.count({ where }),
    prisma.generationTask.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        id: true,
        status: true,
        mode: true,
        styleNameSnapshot: true,
        userPrompt: true,
        modelName: true,
        adapterType: true,
        durationMs: true,
        errorCode: true,
        createdAt: true,
        completedAt: true,
      },
    }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      status: row.status,
      mode: row.mode,
      styleName: row.styleNameSnapshot,
      userPrompt: row.userPrompt.length > 80 ? `${row.userPrompt.slice(0, 80)}…` : row.userPrompt,
      model: row.modelName,
      adapterType: row.adapterType,
      durationMs: row.durationMs,
      errorCode: row.errorCode,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt?.toISOString() ?? null,
    })),
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export type RecordDetail = {
  id: string;
  status: GenerationTask['status'];
  mode: GenerationTask['mode'];
  styleId: string | null;
  styleName: string | null;
  stylePrompt: string | null;
  userPrompt: string;
  finalPrompt: string;
  inputImageUrl: string | null;
  outputImageUrl: string | null;
  outputThumbUrl: string | null;
  width: number | null;
  height: number | null;
  model: string;
  adapterType: GenerationTask['adapterType'];
  providerConfigName: string | null;
  providerTaskId: string | null;
  requestedSize: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attempts: number;
  durationMs: number | null;
  createdAt: string;
  completedAt: string | null;
};

export async function getRecordDetail(taskId: string): Promise<RecordDetail> {
  if (!UUID_RE.test(taskId)) throw new AppError('TASK_NOT_FOUND');

  const task = await prisma.generationTask.findUnique({
    where: { id: taskId },
    include: { providerConfig: { select: { name: true } } },
  });
  if (!task) throw new AppError('TASK_NOT_FOUND');

  const file = task.outputImageKey
    ? await prisma.uploadedFile.findUnique({
        where: { storageKey: task.outputImageKey },
        select: { width: true, height: true },
      })
    : null;

  return {
    id: task.id,
    status: task.status,
    mode: task.mode,
    styleId: task.styleId,
    styleName: task.styleNameSnapshot,
    stylePrompt: task.stylePromptSnapshot,
    userPrompt: task.userPrompt,
    finalPrompt: task.finalPrompt,
    inputImageUrl: task.inputImageKey ? mediaUrl(task.inputImageKey) : null,
    outputImageUrl: task.outputImageKey ? mediaUrl(task.outputImageKey) : null,
    outputThumbUrl: task.outputThumbKey ? mediaUrl(task.outputThumbKey) : null,
    width: file?.width ?? null,
    height: file?.height ?? null,
    model: task.modelName,
    adapterType: task.adapterType,
    providerConfigName: task.providerConfig.name,
    providerTaskId: task.providerTaskId,
    requestedSize: task.requestedSize,
    errorCode: task.errorCode,
    errorMessage: task.errorMessage,
    attempts: task.attempts,
    durationMs: task.durationMs,
    createdAt: task.createdAt.toISOString(),
    completedAt: task.completedAt?.toISOString() ?? null,
  };
}

/** 删除记录（W16 §4.3）：进行中禁止；输出对象删除失败时保留记录以便重试。 */
export async function deleteRecord(taskId: string): Promise<{ deletedOutput: string[] }> {
  if (!UUID_RE.test(taskId)) throw new AppError('TASK_NOT_FOUND');

  const task = await prisma.generationTask.findUnique({
    where: { id: taskId },
    select: { id: true, status: true, outputImageKey: true, outputThumbKey: true },
  });
  if (!task) throw new AppError('TASK_NOT_FOUND');
  if (task.status === 'pending' || task.status === 'processing') {
    throw new AppError('CONFLICT', { message: '进行中的任务不能删除' });
  }

  const keys = [task.outputImageKey, task.outputThumbKey].filter((key): key is string => Boolean(key));
  const deleted: string[] = [];
  let failed = false;

  const storage = getStorage();
  for (const key of keys) {
    try {
      await storage.delete(key);
      deleted.push(key);
    } catch (error) {
      failed = true;
      logger.warn({ err: error, taskId, key }, 'failed to delete output object');
    }
  }

  // 存储删除失败时不删除任务，避免留下无法回收的孤儿对象；管理员可稍后重试。
  if (failed) {
    throw new AppError('STORAGE_UNAVAILABLE', {
      message: '图片存储暂不可用，请稍后重试删除',
    });
  }

  await prisma.$transaction([
    prisma.uploadedFile.deleteMany({ where: { storageKey: { in: keys } } }),
    prisma.generationTask.delete({ where: { id: taskId } }),
  ]);

  return { deletedOutput: deleted };
}

/** 记录页筛选用的风格选项（含已删除风格的任务不参与，只列当前风格）。 */
export async function listStyleOptions(): Promise<{ id: string; name: string }[]> {
  return prisma.style.findMany({
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    select: { id: true, name: true },
  });
}