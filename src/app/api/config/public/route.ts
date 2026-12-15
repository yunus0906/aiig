import { apiSuccess, withApi } from '@/lib/http/response';
import { getPublicConfig } from '@/lib/config/public';

export const runtime = 'nodejs';

/**
 * GET /api/config/public —— 前台渲染所需的非敏感配置（W11 §5）。
 * 无需登录，不写 Cookie；Provider 未配置时仍返回 200，只是 providerReady=false。
 */
export const GET = withApi(
  'config:public',
  async () => {
    const config = await getPublicConfig();
    return apiSuccess(config, {
      headers: { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' },
    });
  },
  { csrf: false },
);