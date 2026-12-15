import type { NextRequest } from 'next/server';

import { listRecords, parseRecordQuery } from '@/lib/admin/records';
import { requireAdminRequest } from '@/lib/auth/guard';
import { apiSuccess, withApi } from '@/lib/http/response';

export const runtime = 'nodejs';

/** GET /api/admin/records —— 分页与筛选（W16 §4.1）。 */
export const GET = withApi('admin/records:list', async (request: NextRequest) => {
  await requireAdminRequest(request);
  const query = parseRecordQuery(new URL(request.url).searchParams);
  return apiSuccess(await listRecords(query));
});