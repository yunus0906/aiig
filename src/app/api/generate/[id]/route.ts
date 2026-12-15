import type { NextRequest } from 'next/server';

import { findSessionAdmin, readSessionTokenFromRequest } from '@/lib/auth/session';
import { optionalVisitorId } from '@/lib/auth/visitor-request';
import { findTaskForViewer, getTaskView } from '@/lib/generation/service';
import { AppError } from '@/lib/http/errors';
import { apiSuccess, withApi } from '@/lib/http/response';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/generate/:id（W11 §4）
 * 任务不存在或不属于当前访客且非管理员 → 统一 404，避免探测。
 */
export const GET = withApi(
  'generate:get',
  async (request: NextRequest, context) => {
    const id = context.params?.id ?? '';
    if (!UUID.test(id)) {
      throw new AppError('VALIDATION_ERROR', { fields: { id: '任务 ID 不合法' } });
    }

    const visitorId = await optionalVisitorId(request);
    const token = readSessionTokenFromRequest(request);
    const admin = token ? await findSessionAdmin(token) : null;

    const task = await findTaskForViewer(id, {
      visitorId,
      isAdmin: Boolean(admin),
    });

    const view = await getTaskView(task);
    return apiSuccess(view, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
  { csrf: false },
);