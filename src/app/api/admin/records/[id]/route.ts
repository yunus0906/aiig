import type { NextRequest } from 'next/server';

import { writeAuditLog } from '@/lib/audit';
import { deleteRecord, getRecordDetail } from '@/lib/admin/records';
import { requireAdminRequest } from '@/lib/auth/guard';
import { hashIdentifier } from '@/lib/crypto/hash';
import { getClientIp } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';

export const runtime = 'nodejs';

/** GET /api/admin/records/:id —— 记录详情（W16 §4.2）。 */
export const GET = withApi('admin/records:detail', async (request: NextRequest, context) => {
  await requireAdminRequest(request);
  const id = context.params?.id ?? '';
  return apiSuccess(await getRecordDetail(id));
});

/** DELETE /api/admin/records/:id —— 物理删除，进行中任务返回 409（W16 §4.3）。 */
export const DELETE = withApi('admin/records:delete', async (request: NextRequest, context) => {
  const admin = await requireAdminRequest(request);
  const id = context.params?.id ?? '';
  const result = await deleteRecord(id);

  await writeAuditLog({
    adminUserId: admin.id,
    action: 'record.delete',
    targetType: 'generation_task',
    targetId: id,
    meta: { taskId: id, deletedOutput: result.deletedOutput },
    ipHash: hashIdentifier(getClientIp(request)),
  });

  return apiSuccess({ deleted: true, ...result });
});