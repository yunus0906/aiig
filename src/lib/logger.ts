import { randomUUID } from 'node:crypto';
import pino, { type Logger } from 'pino';
import pretty from 'pino-pretty';
import { getEnv } from './env';

/**
 * 结构化日志（W01 §3.6）。
 * 脱敏路径覆盖 Authorization、Cookie、Token、密码等敏感字段；
 * 生产环境输出纯 JSON 到 stdout，由容器收集。
 */

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'headers.authorization',
  'headers.cookie',
  'authorization',
  'cookie',
  'token',
  'tokenEncrypted',
  'token_encrypted',
  'password',
  'passwordHash',
  'password_hash',
  'secret',
  'apiKey',
  '*.token',
  '*.tokenEncrypted',
  '*.token_encrypted',
  '*.password',
  '*.passwordHash',
  '*.secret',
  '*.apiKey',
];

/** 供测试与自定义 logger 复用同一份脱敏规则。 */
export const LOG_REDACT_PATHS = REDACT_PATHS;

function buildLogger(): Logger {
  const env = getEnv();
  const options = {
    level: env.LOG_LEVEL,
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[REDACTED]' },
  } as const;

  if (env.NODE_ENV === 'development') {
    const stream = pretty({
      colorize: true,
      singleLine: true,
      translateTime: 'SYS:HH:MM:ss',
      ignore: 'pid,hostname',
    });
    return pino(options, stream);
  }

  return pino(options);
}

const globalForLogger = globalThis as unknown as { __aiigLogger?: Logger };

export const logger: Logger = globalForLogger.__aiigLogger ?? buildLogger();

if (process.env.NODE_ENV !== 'production') {
  globalForLogger.__aiigLogger = logger;
}

export function newRequestId(): string {
  return randomUUID();
}

/** 为单次请求创建带 requestId 的子 logger。 */
export function createRequestLogger(requestId: string): Logger {
  return logger.child({ requestId });
}