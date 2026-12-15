import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';

import { findSessionAdmin, readSessionTokenFromRequest } from '@/lib/auth/session';
import { optionalVisitorId } from '@/lib/auth/visitor-request';
import { downloadFileName } from '@/lib/generation/filename';
import { prisma } from '@/lib/db';
import { AppError } from '@/lib/http/errors';
import { enforceRateLimit } from '@/lib/http/rate-limit';
import { apiFailure } from '@/lib/http/response';
import { newRequestId } from '@/lib/logger';
import { getStorage } from '@/lib/storage';
import { mimeFromStorageKey } from '@/lib/storage/keys';
import { StorageUnavailableError } from '@/lib/storage/types';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ taskId: string }> };

async function handle(request: NextRequest, context: RouteContext, withBody: boolean) {
  const requestId = newRequestId();

  try {
    const { taskId } = await context.params;
    if (!UUID.test(taskId)) {
      throw new AppError('VALIDATION_ERROR', { fields: { taskId: '任务 ID 不合法' } });
    }

    const visitorId = await optionalVisitorId(request);
    const token = readSessionTokenFromRequest(request);
    const admin = token ? await findSessionAdmin(token) : null;

    const task = await prisma.generationTask.findUnique({ where: { id: taskId } });
    if (!task || (!admin && (!visitorId || task.visitorId !== visitorId))) {
      throw new AppError('TASK_NOT_FOUND');
    }

    if (visitorId) {
      await enforceRateLimit('RATE_LIMITED', {
        bucket: 'download',
        key: visitorId,
        limit: 60,
        windowSeconds: 3600,
      });
    }

    if (task.status !== 'completed' || !task.outputImageKey) {
      throw new AppError('CONFLICT', {
        message:
          task.status === 'failed'
            ? '本次生成失败，无图片可下载'
            : '图片尚未生成完成，请稍候',
      });
    }

    const storage = getStorage();
    let object;
    try {
      object = await storage.get(task.outputImageKey);
    } catch (error) {
      if (error instanceof StorageUnavailableError) {
        throw new AppError('STORAGE_UNAVAILABLE');
      }
      throw error;
    }

    if (!object) {
      throw new AppError('FILE_NOT_FOUND', { message: '图片已过期或不存在' });
    }

    const mime = object.contentType ?? mimeFromStorageKey(task.outputImageKey) ?? 'image/png';
    const headers = new Headers({
      'Content-Type': mime,
      'Content-Disposition': `attachment; filename="${downloadFileName(task.completedAt, mime)}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    if (object.contentLength) headers.set('Content-Length', String(object.contentLength));

    if (!withBody) {
      return new Response(null, { status: 200, headers });
    }

    const stream = Readable.toWeb(object.body) as unknown as ReadableStream<Uint8Array>;
    return new Response(stream, { status: 200, headers });
  } catch (error) {
    return apiFailure(error, { requestId, route: 'download' });
  }
}

export async function GET(request: NextRequest, context: RouteContext) {
  return handle(request, context, true);
}

export async function HEAD(request: NextRequest, context: RouteContext) {
  return handle(request, context, false);
}