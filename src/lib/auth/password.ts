import { hash, verify } from '@node-rs/argon2';

/**
 * 密码哈希（W03 §3.1）：argon2id，参数按 OWASP 2024 推荐
 * （memoryCost 19 MiB、timeCost 2、parallelism 1）。
 */
const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export const PASSWORD_MIN_LENGTH = 10;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

/**
 * 用户不存在时也执行一次等价的哈希计算，避免通过响应时间枚举账号。
 */
export async function burnPasswordTime(password: string): Promise<void> {
  try {
    await hashPassword(password);
  } catch {
    // 忽略：仅用于对齐耗时
  }
}

/** 服务端校验密码强度（后台初始化与重置脚本共用）。 */
export function validatePasswordStrength(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `密码至少 ${PASSWORD_MIN_LENGTH} 位`;
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
    return '密码需同时包含大小写字母';
  }
  if (!/[0-9]/.test(password)) {
    return '密码需包含数字';
  }
  return null;
}