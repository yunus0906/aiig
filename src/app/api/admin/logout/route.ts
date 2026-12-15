import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';

import { writeAuditLog } from '@/lib/audit';
import {
  ADMIN_SESSION_COOKIE,
  destroySessionByToken,
  findSessionAdmin,
  readSessionTokenFromRequest,
} from '@/lib/auth/session';
import { hashIdentifier } from '@/lib/crypto/hash';
import { getClientIp } from '@/lib/http/request';
import { apiSuccess, withApi } from '@/lib/http/response';

/**
 * POST /api/admin/logout
 * 删除服务端会话并清除 Cookie。未登录时同样返回成功（幂等）。
 */
export const POST = withApi('admin/logout', async (request: NextRequest) => {
  const token = readSessionTokenFromRequest(request);
  const admin = token ? await findSessionAdmin(token) : null;

  if (token) {
    await destroySessionByToken(token);
  }

  if (admin) {
    await writeAuditLog({
      adminUserId: admin.id,
      action: 'admin.logout',
      ipHash: hashIdentifier(getClientIp(request)),
    });
  }

  const cookieStore = await cookies();
  cookieStore.delete(ADMIN_SESSION_COOKIE);

  return apiSuccess({ loggedOut: true });
});