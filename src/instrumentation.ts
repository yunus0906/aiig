/**
 * Next.js 启动钩子：生产环境启动时即校验环境变量，避免首个请求才报错。
 * Edge 运行时无法访问 Node API，跳过。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  const { getEnv } = await import('./lib/env');
  getEnv();
}