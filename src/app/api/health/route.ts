import { prisma } from '@/lib/db';
import { logger } from '@/lib/logger';
import { APP_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

/**
 * 健康检查（W01 §3.8 / W02 §5.8）
 * - 数据库可用：200 status=ok
 * - 数据库不可用：503 status=degraded
 * 不暴露连接串、依赖版本或环境变量内容。
 */
export async function GET(): Promise<Response> {
  let databaseOk = true;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    databaseOk = false;
    logger.error({ err: error }, 'health check: database unavailable');
  }

  const body = {
    success: databaseOk,
    data: {
      status: databaseOk ? 'ok' : 'degraded',
      database: databaseOk ? 'ok' : 'error',
      version: APP_VERSION,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    },
  };

  return new Response(JSON.stringify(body), {
    status: databaseOk ? 200 : 503,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}