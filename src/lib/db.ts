import { PrismaClient } from '@prisma/client';
import { databaseUrlWithPool, getEnv } from './env';

/**
 * PrismaClient 单例（W02 §5.7）。
 * 开发环境挂到 globalThis，避免 Next 热更新反复创建连接池。
 */

const globalForPrisma = globalThis as unknown as { __aiigPrisma?: PrismaClient };

function createClient(): PrismaClient {
  const env = getEnv();
  return new PrismaClient({
    datasourceUrl: databaseUrlWithPool(env.DATABASE_URL),
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export const prisma: PrismaClient = globalForPrisma.__aiigPrisma ?? createClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__aiigPrisma = prisma;
}

export type { PrismaClient };