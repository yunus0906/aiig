import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { getEnv } from '@/lib/env';

/**
 * Token 加密（W08 §3.1）。
 * 存储格式：v1.<iv_b64url>.<tag_b64url>.<ciphertext_b64url>
 * 只在服务端使用；任何接口、日志、审计都不得输出明文或密文。
 */

const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const ALGORITHM = 'aes-256-gcm';

/** 解密失败统一抛该类，调用方映射为 TOKEN_DECRYPT_FAILED，不返回部分明文。 */
export class TokenDecryptError extends Error {
  constructor(message = 'token decrypt failed') {
    super(message);
    this.name = 'TokenDecryptError';
  }
}

function loadKey(): Buffer {
  const key = Buffer.from(getEnv().TOKEN_ENCRYPTION_KEY, 'base64');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY 必须是 base64 编码的 32 字节密钥');
  }
  return key;
}

export function encryptToken(plain: string): string {
  if (!plain) throw new Error('token 不能为空');

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, loadKey(), iv, { authTagLength: TAG_BYTES });
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    VERSION,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

export function decryptToken(encrypted: string): string {
  const parts = encrypted.split('.');
  if (parts.length !== 4) throw new TokenDecryptError('malformed payload');
  const [version, ivPart, tagPart, dataPart] = parts as [string, string, string, string];

  if (version !== VERSION) throw new TokenDecryptError(`unsupported version: ${version}`);

  let iv: Buffer;
  let tag: Buffer;
  let data: Buffer;
  try {
    iv = Buffer.from(ivPart, 'base64url');
    tag = Buffer.from(tagPart, 'base64url');
    data = Buffer.from(dataPart, 'base64url');
  } catch {
    throw new TokenDecryptError('invalid base64 segment');
  }

  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new TokenDecryptError('invalid iv or tag length');
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, loadKey(), iv, { authTagLength: TAG_BYTES });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    throw new TokenDecryptError('auth tag mismatch');
  }
}

/** 是否形如本模块产出的密文（用于断言"库里没有明文"）。 */
export function isEncryptedToken(value: string): boolean {
  return /^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
}