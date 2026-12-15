import type { NextRequest } from 'next/server';

import { getAdminStats } from '@/lib/admin/stats';
import { requireAdminRequest } from '@/lib/auth/guard';
import { apiSuccess, withApi } from '@/lib/http/response';

export const runtime = 'nodejs';

/** GET /api/admin/stats —— 仪表盘实时统计（W16 §3.1）。 */
export const GET = withApi('admin/stats', async (request: NextRequest) => {
  await requireAdminRequest(request);
  return apiSuccess(await getAdminStats());
});