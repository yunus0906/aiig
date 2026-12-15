import { apiSuccess, withApi } from '@/lib/http/response';
import { listPublicStyles } from '@/lib/styles/service';

export const runtime = 'nodejs';

/**
 * GET /api/styles —— 前台风格列表（仅启用，按 sort_order）。
 * 不返回 prompt，避免风格资产被直接复制（W09 §4.1）。
 */
export const GET = withApi(
  'styles:public',
  async () => {
    const styles = await listPublicStyles();
    return apiSuccess(styles, {
      headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' },
    });
  },
  { csrf: false },
);