import type { NextRequest } from 'next/server';

import { writeAuditLog } from '@/lib/audit';
import { requireAdminRequest } from '@/lib/auth/guard';
import { hashIdentifier } from '@/lib/crypto/hash';
import { AppError, fieldsFromZod } from '@/lib/http/errors';
import { getClientIp, readJsonBody } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';
import { stylePatchSchema } from '@/lib/styles/schema';
import {
  deleteStyle,
  findStyle,
  moveStyle,
  purgeCoverAssets,
  resolveCoverFile,
  toAdminStyle,
  updateStyle,
} from '@/lib/styles/service';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readId(params?: Record<string, string>): string {
  const id = params?.id ?? '';
  if (!UUID.test(id)) throw new AppError('STYLE_NOT_FOUND');
  return id;
}

/**
 * PUT /api/admin/styles/:id
 * - 普通字段：局部更新
 * - { move: 'up' | 'down' }：与相邻风格交换 sort_order（单独调用）
 */
export const PUT = withApi('admin/styles:update', async (request: NextRequest, context) => {
  const admin = await requireAdminRequest(request);
  const id = readId(context.params);

  const body = await readJsonBody(request).catch(() => {
    throw new AppError('VALIDATION_ERROR', { message: '请求体不是合法的 JSON' });
  });

  const parsed = stylePatchSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', { fields: fieldsFromZod(parsed.error) });
  }

  const patch = parsed.data;
  const ipHash = hashIdentifier(getClientIp(request));

  if (patch.move) {
    if (Object.keys(patch).length > 1) {
      throw new AppError('VALIDATION_ERROR', {
        message: '排序操作不能同时修改其他字段',
        fields: { move: '请单独调用排序' },
      });
    }

    const moved = await moveStyle(id, patch.move);
    await writeAuditLog({
      adminUserId: admin.id,
      action: 'style.reorder',
      targetType: 'style',
      targetId: id,
      meta: { direction: patch.move, to: moved.sortOrder },
      ipHash,
    });
    return apiSuccess(toAdminStyle(moved));
  }

  let cover: { storageKey: string; thumbKey: string | null } | undefined;
  if (patch.coverFileId) {
    cover = await resolveCoverFile(patch.coverFileId, admin.id);
  }

  const { style, replacedCoverKey, replacedThumbKey } = await updateStyle(id, patch, cover);

  if (cover) {
    void purgeCoverAssets([replacedCoverKey, replacedThumbKey]);
  }

  const changed = Object.keys(patch).filter((key) => key !== 'coverFileId');
  if (cover) changed.push('cover');

  const onlyToggle = patch.enabled !== undefined && changed.length === 1;

  await writeAuditLog({
    adminUserId: admin.id,
    action: onlyToggle ? 'style.toggle' : 'style.update',
    targetType: 'style',
    targetId: id,
    meta: { name: style.name, changed, enabled: style.enabled },
    ipHash,
  });

  return apiSuccess(toAdminStyle(style));
});

/** DELETE /api/admin/styles/:id —— 删除风格，历史任务靠快照保留。 */
export const DELETE = withApi('admin/styles:delete', async (request: NextRequest, context) => {
  const admin = await requireAdminRequest(request);
  const id = readId(context.params);

  const existing = await findStyle(id);
  if (!existing) throw new AppError('STYLE_NOT_FOUND');

  await deleteStyle(id);
  void purgeCoverAssets([existing.coverKey, existing.coverThumbKey]);

  await writeAuditLog({
    adminUserId: admin.id,
    action: 'style.delete',
    targetType: 'style',
    targetId: id,
    meta: { name: existing.name },
    ipHash: hashIdentifier(getClientIp(request)),
  });

  return apiSuccess(null);
});