import type { NextRequest } from 'next/server';

import { requireAdminRequest } from '@/lib/auth/guard';
import { AppError } from '@/lib/http/errors';
import { apiSuccess, withApi } from '@/lib/http/response';
import { capabilityPayloadFor, isKnownAdapterType, recommendedModelFor } from '@/lib/providers/descriptors';

export const runtime = 'nodejs';

/**
 * GET /api/admin/config/capabilities?adapterType=&model=
 * 只读注册表，不访问外网，不产生费用（W08 §4.5）。
 */
export const GET = withApi('admin/config:capabilities', async (request: NextRequest) => {
  await requireAdminRequest(request);

  const params = new URL(request.url).searchParams;
  const adapterType = params.get('adapterType') ?? '';
  if (!isKnownAdapterType(adapterType)) {
    throw new AppError('VALIDATION_ERROR', {
      fields: { adapterType: '不支持的适配器类型' },
    });
  }

  const model = (params.get('model') ?? '').trim() || recommendedModelFor(adapterType);

  return apiSuccess({ capabilities: capabilityPayloadFor(adapterType, model) });
});