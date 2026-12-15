import type { NextRequest } from 'next/server';

import { requireAdminRequest } from '@/lib/auth/guard';
import { apiSuccess, withApi } from '@/lib/http/response';

/**
 * GET /api/admin/session
 * 前端用于判断登录态与渲染账号菜单。
 */
export const GET = withApi('admin/session', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);
  return apiSuccess({ admin: { id: admin.id, username: admin.username } });
});