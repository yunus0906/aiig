import type { NextRequest } from 'next/server';

import { writeAuditLog } from '@/lib/audit';
import { requireAdminRequest } from '@/lib/auth/guard';
import { hashIdentifier } from '@/lib/crypto/hash';
import { AppError, fieldsFromZod } from '@/lib/http/errors';
import { getClientIp, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { styleInputSchema } from '@/lib/styles/schema';
import {
  createStyle,
  listAllStyles,
  resolveCoverFile,
  toAdminStyle,
} from '@/lib/styles/service';

export const runtime = 'nodejs';

/** GET /api/admin/styles —— 全部风格（含禁用），Prompt 只在后台返回。 */
export const GET = withApi('admin/styles:list', async (request: NextRequest) => {
  await requireAdminRequest(request);
  const rows = await listAllStyles();
  return apiSuccess(rows.map(toAdminStyle));
});

/** POST /api/admin/styles —— 新建，封面必填且必须由当前管理员上传。 */
export const POST = withApi('admin/styles:create', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);

  const body = await readJsonBody(request).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = styleInputSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', { fields: fieldsFromZod(parsed.error) });
  }

  if (!parsed.data.coverFileId) {
    throw new AppError('VALIDATION_ERROR', { fields: { coverFileId: '请上传风格封面' } });
  }

  const cover = await resolveCoverFile(parsed.data.coverFileId, admin.id);

  const style = await createStyle({
    name: parsed.data.name,
    description: parsed.data.description ?? '',
    prompt: parsed.data.prompt,
    enabled: parsed.data.enabled ?? true,
    sortOrder: parsed.data.sortOrder,
    cover,
  });

  await writeAuditLog({
    adminUserId: admin.id,
    action: 'style.create',
    targetType: 'style',
    targetId: style.id,
    meta: { name: style.name, enabled: style.enabled, sortOrder: style.sortOrder },
    ipHash: hashIdentifier(getClientIp(request)),
  });

  return apiSuccess(toAdminStyle(style), { status: 201 });
});