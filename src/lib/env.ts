import { z } from 'zod';

/**
 * 全局环境变量校验（W01 §3.5）。
 * - 首次调用 `getEnv()` 时解析并缓存；解析失败抛出包含变量名的错误。
 * - `SKIP_ENV_VALIDATION=1` 时使用占位值，保证 Docker 构建阶段不需要运行时密钥。
 */

const isBuildSkipping = () => process.env.SKIP_ENV_VALIDATION === '1';

const boolFromString = z.preprocess((value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off', ''].includes(normalized)) return false;
  }
  return value;
}, z.boolean());

const optionalBool = (fallback: boolean) => boolFromString.default(fallback);

const intFromString = (fallback: number, min: number, max: number) =>
  z.preprocess(
    (value) => (value === undefined || value === '' ? undefined : Number(value)),
    z.number().int().min(min).max(max).default(fallback),
  );

const optionalString = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.string().optional(),
);

const httpUrl = z.url({ protocol: /^https?$/ });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_URL: httpUrl,
  APP_SECRET: z.string().min(32, 'APP_SECRET 至少 32 字节'),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((value) => value.startsWith('postgresql://') || value.startsWith('postgres://'), {
      message: 'DATABASE_URL 必须是 postgresql:// 连接串',
    }),
  TOKEN_ENCRYPTION_KEY: z.string().refine(
    (value) => {
      try {
        return Buffer.from(value, 'base64').length === 32;
      } catch {
        return false;
      }
    },
    { message: 'TOKEN_ENCRYPTION_KEY 必须是 base64 编码的 32 字节密钥' },
  ),
  SESSION_TTL_HOURS: intFromString(12, 1, 720),

  ADMIN_INITIAL_USERNAME: optionalString,
  ADMIN_INITIAL_PASSWORD: optionalString,
  ADMIN_RESET_USERNAME: optionalString,
  ADMIN_RESET_PASSWORD: optionalString,

  STORAGE_BUCKET: z.string().min(1),
  STORAGE_ENDPOINT: httpUrl,
  STORAGE_REGION: z.string().min(1).default('auto'),
  STORAGE_ACCESS_KEY: z.string().min(1),
  STORAGE_SECRET_KEY: z.string().min(1),
  STORAGE_FORCE_PATH_STYLE: optionalBool(false),
  STORAGE_PUBLIC_BASE_URL: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    httpUrl.optional(),
  ),
  STORAGE_TIMEOUT_MS: intFromString(30000, 1000, 300000),

  WORKER_CONCURRENCY: intFromString(2, 1, 10),
  WORKER_POLL_INTERVAL_MS: intFromString(2000, 250, 60000),
  WORKER_LOCK_TIMEOUT_MS: intFromString(900000, 60000, 7200000),
  MAX_TASK_SECONDS: intFromString(600, 30, 3600),

  MOCK_MODE: optionalBool(false),
  ALLOW_MOCK_IN_PRODUCTION: optionalBool(false),
  ALLOW_PRIVATE_PROVIDER_HOSTS: optionalBool(false),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TZ: z.string().default('Asia/Shanghai'),
}).superRefine((env, ctx) => {
  if (env.WORKER_LOCK_TIMEOUT_MS <= env.MAX_TASK_SECONDS * 1000 + 60_000) {
    ctx.addIssue({
      code: 'custom',
      path: ['WORKER_LOCK_TIMEOUT_MS'],
      message: '必须大于 MAX_TASK_SECONDS + 60 秒，避免长任务被误回收',
    });
  }
});

export type AppEnv = z.infer<typeof envSchema>;

let cached: AppEnv | null = null;

function buildTimeFallback(): AppEnv {
  return {
    NODE_ENV: 'production',
    APP_URL: 'http://localhost:3000',
    APP_SECRET: 'build-time-placeholder-secret-value-0123456789',
    DATABASE_URL: 'postgresql://build:build@127.0.0.1:5432/build',
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
    SESSION_TTL_HOURS: 12,
    STORAGE_BUCKET: 'build-time',
    STORAGE_ENDPOINT: 'https://example.com',
    STORAGE_REGION: 'auto',
    STORAGE_ACCESS_KEY: 'build-time',
    STORAGE_SECRET_KEY: 'build-time',
    STORAGE_FORCE_PATH_STYLE: false,
    STORAGE_TIMEOUT_MS: 30000,
    WORKER_CONCURRENCY: 2,
    WORKER_POLL_INTERVAL_MS: 2000,
    WORKER_LOCK_TIMEOUT_MS: 900000,
    MAX_TASK_SECONDS: 600,
    MOCK_MODE: false,
    ALLOW_MOCK_IN_PRODUCTION: false,
    ALLOW_PRIVATE_PROVIDER_HOSTS: false,
    LOG_LEVEL: 'info',
    TZ: 'Asia/Shanghai',
  };
}

/**
 * 读取并缓存环境变量。生产环境启动即调用，缺失或非法时直接失败。
 */
export function getEnv(): AppEnv {
  if (cached) return cached;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    if (isBuildSkipping()) {
      cached = buildTimeFallback();
      return cached;
    }
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n  - ');
    throw new Error(`环境变量配置错误，请检查 .env：\n  - ${issues}`);
  }

  cached = parsed.data;
  return cached;
}

/** 仅测试使用：清空缓存，便于同一进程内验证不同的环境变量组合。 */
export function resetEnvCacheForTests(): void {
  cached = null;
}

/**
 * 数据库连接串追加连接池参数。业务代码不得绕过本函数自行拼装连接串。
 */
export function databaseUrlWithPool(rawUrl: string): string {
  const url = new URL(rawUrl);
  if (!url.searchParams.has('connection_limit')) {
    url.searchParams.set('connection_limit', '5');
  }
  if (!url.searchParams.has('pool_timeout')) {
    url.searchParams.set('pool_timeout', '10');
  }
  return url.toString();
}

/** 是否允许注册 Mock 适配器（生产默认禁止）。 */
export function isMockAllowed(env: AppEnv = getEnv()): boolean {
  if (env.NODE_ENV === 'production' && !env.ALLOW_MOCK_IN_PRODUCTION) return false;
  return env.MOCK_MODE || env.NODE_ENV !== 'production';
}