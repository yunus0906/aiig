import { Prisma, type GenerationTask } from '@prisma/client';

import { prisma } from '@/lib/db';
import { ERROR_DEFINITIONS, AppError, type ErrorCode } from '@/lib/http/errors';
import { logger } from '@/lib/logger';
import { mediaUrl } from '@/lib/storage';

import { validateGenerationRequest, type GenerationInput } from './validate';

/**
 * 任务创建与查询（W10 §5 / W11 §4）。
 * 创建只在数据库落一条 pending 记录，绝不在这里调用上游。
 */

export type CreateTaskContext = {
  visitorId: string;
  ipHash?: string;
  idempotencyKey?: string;
};

export type CreateTaskResult = {
  taskId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  createdAt: string;
  existed: boolean;
};

export async function createGenerationTask(
  input: GenerationInput,
  context: CreateTaskContext,
): Promise<CreateTaskResult> {
  if (context.idempotencyKey) {
    const existing = await prisma.generationTask.findUnique({
      where: {
        visitorId_idempotencyKey: {
          visitorId: context.visitorId,
          idempotencyKey: context.idempotencyKey,
        },
      },
      select: { id: true, status: true, createdAt: true },
    });

    if (existing) {
      return {
        taskId: existing.id,
        status: existing.status,
        createdAt: existing.createdAt.toISOString(),
        existed: true,
      };
    }
  }

  const validated = await validateGenerationRequest(input, context.visitorId);

  try {
    const task = await prisma.generationTask.create({
      data: {
        status: 'pending',
        mode: validated.mode,
        styleId: validated.style?.id ?? null,
        styleNameSnapshot: validated.style?.name ?? null,
        stylePromptSnapshot: validated.style?.prompt ?? null,
        userPrompt: validated.userPrompt,
        finalPrompt: validated.finalPrompt,
        inputImageKey: validated.file?.storageKey ?? null,
        modelName: validated.provider.model,
        adapterType: validated.provider.adapterType,
        providerConfigId: validated.provider.id,
        requestedSize: validated.size,
        visitorId: context.visitorId,
        ipHash: context.ipHash ?? null,
        idempotencyKey: context.idempotencyKey ?? null,
      },
      select: { id: true, status: true, createdAt: true },
    });

    logger.info(
      {
        taskId: task.id,
        mode: validated.mode,
        adapterType: validated.provider.adapterType,
        model: validated.provider.model,
        hasInputImage: Boolean(validated.file),
        promptLength: validated.finalPrompt.length,
      },
      'generation task created',
    );

    return {
      taskId: task.id,
      status: task.status,
      createdAt: task.createdAt.toISOString(),
      existed: false,
    };
  } catch (error) {
    // 并发下唯一索引兜底：回查并返回已有任务
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      if (context.idempotencyKey) {
        const existing = await prisma.generationTask.findUnique({
          where: {
            visitorId_idempotencyKey: {
              visitorId: context.visitorId,
              idempotencyKey: context.idempotencyKey,
            },
          },
          select: { id: true, status: true, createdAt: true },
        });

        if (existing) {
          logger.info({ taskId: existing.id, idempotencyKey: context.idempotencyKey }, 'idempotency conflict resolved');
          return {
            taskId: existing.id,
            status: existing.status,
            createdAt: existing.createdAt.toISOString(),
            existed: true,
          };
        }
      }
    }

    throw error;
  }
}

export type TaskView = {
  taskId: string;
  status: GenerationTask['status'];
  mode: GenerationTask['mode'];
  styleName: string | null;
  imageUrl: string | null;
  thumbUrl: string | null;
  width: number | null;
  height: number | null;
  error: { code: string; message: string } | null;
  createdAt: string;
  completedAt: string | null;
  durationMs: number | null;
};

function errorPayload(code: string | null): { code: string; message: string } | null {
  if (!code) return null;
  const definition = ERROR_DEFINITIONS[code as ErrorCode];
  return {
    code,
    message: definition?.message ?? '生成失败，请重试',
  };
}

export async function getTaskView(task: GenerationTask): Promise<TaskView> {
  let width: number | null = null;
  let height: number | null = null;

  if (task.outputImageKey) {
    const file = await prisma.uploadedFile.findUnique({
      where: { storageKey: task.outputImageKey },
      select: { width: true, height: true },
    });
    width = file?.width ?? null;
    height = file?.height ?? null;
  }

  const completed = task.status === 'completed';

  return {
    taskId: task.id,
    status: task.status,
    mode: task.mode,
    styleName: task.styleNameSnapshot,
    imageUrl: completed && task.outputImageKey ? mediaUrl(task.outputImageKey) : null,
    thumbUrl: completed && task.outputThumbKey ? mediaUrl(task.outputThumbKey) : null,
    width,
    height,
    error: task.status === 'failed' ? errorPayload(task.errorCode) : null,
    createdAt: task.createdAt.toISOString(),
    completedAt: completed && task.completedAt ? task.completedAt.toISOString() : null,
    durationMs: completed ? task.durationMs : null,
  };
}

export async function findTaskForViewer(
  taskId: string,
  viewer: { visitorId: string | null; isAdmin: boolean },
): Promise<GenerationTask> {
  const task = await prisma.generationTask.findUnique({ where: { id: taskId } });
  if (!task) throw new AppError('TASK_NOT_FOUND');

  if (viewer.isAdmin) return task;
  if (!viewer.visitorId || task.visitorId !== viewer.visitorId) {
    throw new AppError('TASK_NOT_FOUND');
  }

  return task;
}