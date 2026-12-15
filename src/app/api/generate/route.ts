import type { NextRequest } from 'next/server';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { z } from 'zod';

import { optionalVisitorId } from '@/lib/auth/visitor-request';
import { createGenerationTask } from '@/lib/generation/service';
import { prisma } from '@/lib/db';
import { ERROR_DEFINITIONS, AppError, fieldsFromZod } from '@/lib/http/errors';
import { consumeRateLimit } from '@/lib/http/rate-limit';
import { getClientIp, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { getSettings } from '@/lib/settings';
import { hashIdentifier } from '@/lib/crypto/hash';

export const runtime = 'nodejs';
export const maxDuration = 30;

const TZ = 'Asia/Shanghai';

export const generateSchema = z.object({
  styleId: z.uuid().optional(),
  prompt: z.string().max(20_000).optional(),
  fileId: z.uuid().optional(),
  size: z.string().max(32).optional(),
  idempotencyKey: z.uuid().optional(),
});

function jsonError(code: keyof typeof ERROR_DEFINITIONS, retryAfterSeconds?: number): Response {
  const definition = ERROR_DEFINITIONS[code];
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (retryAfterSeconds !== undefined) {
    headers['Retry-After'] = String(Math.max(1, Math.ceil(retryAfterSeconds)));
  }

  return new Response(
    JSON.stringify({ success: false, error: { code, message: definition.message } }),
    { status: definition.status, headers },
  );
}

function shanghaiDayStart(now = new Date()): Date {
  const zoned = toZonedTime(now, TZ);
  zoned.setHours(0, 0, 0, 0);
  return fromZonedTime(zoned, TZ);
}

function secondsUntilNextShanghaiDay(now = new Date()): number {
  const start = shanghaiDayStart(now);
  const next = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return (next.getTime() - now.getTime()) / 1000;
}

/**
 * POST /api/generate（W11 §3）
 * 只做鉴权、限流、校验与建任务，不调用上游。
 */
export const POST = withApi('generate:create', async (request: NextRequest) => {
  const visitorId = await optionalVisitorId(request);
  if (!visitorId) throw new AppError('VISITOR_REQUIRED');

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new AppError('VALIDATION_ERROR', { message: '请求格式必须是 application/json' });
  }

  const body = await readJsonBody(request, 16 * 1024).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = generateSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', { fields: fieldsFromZod(parsed.error) });
  }

  const input = parsed.data;
  const settings = await getSettings();

  // 幂等预查：命中直接返回原任务，且不消耗限流与配额
  if (input.idempotencyKey) {
    const existing = await prisma.generationTask.findUnique({
      where: {
        visitorId_idempotencyKey: {
          visitorId,
          idempotencyKey: input.idempotencyKey,
        },
      },
      select: { id: true, status: true, createdAt: true },
    });

    if (existing) {
      return apiSuccess(
        {
          taskId: existing.id,
          status: existing.status,
          createdAt: existing.createdAt.toISOString(),
        },
        { status: 200 },
      );
    }
  }

  const ip = getClientIp(request);
  const ipHash = hashIdentifier(ip);

  const minute = await consumeRateLimit({
    bucket: 'generate_minute',
    key: `${visitorId}:${ipHash}`,
    limit: settings.generatePerMinute,
    windowSeconds: 60,
  });

  if (!minute.allowed) {
    return jsonError('RATE_LIMITED', (minute.resetAt.getTime() - Date.now()) / 1000);
  }

  const dayStart = shanghaiDayStart();
  const usedToday = await prisma.generationTask.count({
    where: { visitorId, createdAt: { gte: dayStart } },
  });

  if (usedToday >= settings.generateDailyLimit) {
    return jsonError('DAILY_QUOTA_EXCEEDED', secondsUntilNextShanghaiDay());
  }

  const result = await createGenerationTask(input, {
    visitorId,
    ipHash,
    idempotencyKey: input.idempotencyKey,
  });

  return apiSuccess(
    {
      taskId: result.taskId,
      status: result.status,
      createdAt: result.createdAt,
    },
    { status: result.existed ? 200 : 201 },
  );
});