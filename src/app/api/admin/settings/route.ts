import type { NextRequest } from 'next/server';
import type { Prisma } from '@prisma/client';
import { revalidatePath } from 'next/cache';

import { settingsPatchSchema, toSettingsView, updateSettings } from '@/lib/admin/settings';
import { writeAuditLog } from '@/lib/audit';
import { requireAdminRequest } from '@/lib/auth/guard';
import { hashIdentifier } from '@/lib/crypto/hash';
import { AppError, fieldsFromZod } from '@/lib/http/errors';
import { getClientIp, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { getSettings } from '@/lib/settings';

export const runtime = 'nodejs';

/** GET /api/admin/settings —— 分组设置（W16 §5.1）。 */
export const GET = withApi('admin/settings:get', async (request: NextRequest) => {
  await requireAdminRequest(request);
  return apiSuccess(toSettingsView(await getSettings()));
});

/** PUT /api/admin/settings —— 部分更新，立即生效（W16 §5.2）。 */
export const PUT = withApi('admin/settings:update', async (request: NextRequest) => {
  const admin = await requireAdminRequest(request);

  const body = await readJsonBody(request).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = settingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError('SETTINGS_INVALID', { fields: fieldsFromZod(parsed.error) });
  }

  const { settings, changedKeys, before } = await updateSettings(parsed.data, admin.id);

  if (changedKeys.length > 0) {
    await writeAuditLog({
      adminUserId: admin.id,
      action: 'settings.update',
      targetType: 'system_setting',
      meta: { changedKeys, before } as Prisma.InputJsonValue,
      ipHash: hashIdentifier(getClientIp(request)),
    });

    // 前台为动态渲染，这里仍标记布局失效，避免将来引入缓存后不一致。
    revalidatePath('/', 'layout');
  }

  return apiSuccess({ settings: toSettingsView(settings), changedKeys });
});
