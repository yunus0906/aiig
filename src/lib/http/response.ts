import type { NextRequest } from 'next/server';
import type { Logger } from 'pino';
import { ZodError } from 'zod';

import { assertSameOrigin } from '@/lib/auth/csrf';
import { createRequestLogger, newRequestId } from '@/lib/logger';
import { StorageUnavailableError } from '@/lib/storage/types';

import { AppError, fieldsFromZod } from './errors';

export type ApiContext = {
  requestId: string;
  logger: Logger;
  /** 动态路由参数（`[id]` 等），由 Next.js 传入 */
  params?: Record<string, string>;
};

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

/**
 * 成功响应：{ success: true, data }
 * requestId 一并写入 X-Request-Id，便于用户截图反馈时定位日志。
 */
export function apiSuccess<T>(
  data: T,
  options: { status?: number; requestId?: string; headers?: Record<string, string> } = {},
): Response {
  const headers: Record<string, string> = { ...BASE_HEADERS, ...options.headers };
  if (options.requestId) headers['X-Request-Id'] = options.requestId;

  return new Response(JSON.stringify({ success: true, data }), {
    status: options.status ?? 200,
    headers,
  });
}

function appErrorResponse(error: AppError, requestId: string): Response {
  const body = {
    success: false,
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields ? { details: { fields: error.fields } } : {}),
    },
  };

  const headers: Record<string, string> = { ...BASE_HEADERS, 'X-Request-Id': requestId };
  if (error.status === 429) {
    const resetAt = error.details?.resetAt;
    const resetTime = typeof resetAt === 'string' ? new Date(resetAt).getTime() : Number.NaN;
    if (Number.isFinite(resetTime)) {
      headers['Retry-After'] = String(Math.max(1, Math.ceil((resetTime - Date.now()) / 1000)));
    }
  }

  return new Response(JSON.stringify(body), {
    status: error.status,
    headers,
  });
}

/**
 * 失败响应：{ success: false, error: { code, message, fields? } }
 * 未知错误只返回 INTERNAL_ERROR，详情进服务端日志。
 */
export function apiFailure(
  error: unknown,
  context: { requestId: string; route: string; logger?: Logger },
): Response {
  const logger = context.logger ?? createRequestLogger(context.requestId);

  if (error instanceof AppError) {
    return appErrorResponse(error, context.requestId);
  }

  // 存储层错误统一映射 503，避免上传/封面/媒体接口返回 500。
  if (
    error instanceof StorageUnavailableError ||
    (error instanceof Error && error.name === 'StorageUnavailableError')
  ) {
    logger.warn({ err: error, route: context.route }, 'storage unavailable');
    return appErrorResponse(new AppError('STORAGE_UNAVAILABLE'), context.requestId);
  }

  if (error instanceof ZodError) {
    const fields = fieldsFromZod(error);
    const body = {
      success: false,
      error: { code: 'VALIDATION_ERROR', message: '请求参数有误', details: { fields } },
    };
    return new Response(JSON.stringify(body), {
      status: 400,
      headers: { ...BASE_HEADERS, 'X-Request-Id': context.requestId },
    });
  }

  logger.error({ err: error, route: context.route }, 'unhandled api error');
  const body = {
    success: false,
    error: { code: 'INTERNAL_ERROR', message: '服务器开小差了，请稍后再试' },
  };
  return new Response(JSON.stringify(body), {
    status: 500,
    headers: { ...BASE_HEADERS, 'X-Request-Id': context.requestId },
  });
}

type Handler = (request: NextRequest, context: ApiContext) => Promise<Response>;

/**
 * 路由包装：生成 requestId、统一错误处理、非 GET 请求做同源校验。
 * `csrf: false` 仅用于确实无法携带 Origin 的入口（当前没有）。
 */
export function withApi(route: string, handler: Handler, options: { csrf?: boolean } = {}) {
  return async function routeHandler(
    request: NextRequest,
    routeContext?: { params?: Promise<Record<string, string>> },
  ): Promise<Response> {
    const requestId = newRequestId();
    const logger = createRequestLogger(requestId);

    try {
      if (options.csrf !== false) {
        assertSameOrigin(request);
      }
      const params = routeContext?.params ? await routeContext.params : undefined;
      return await handler(request, { requestId, logger, params });
    } catch (error) {
      return apiFailure(error, { requestId, route, logger });
    }
  };
}