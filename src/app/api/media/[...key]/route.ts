import { Readable } from 'node:stream';
import type { NextRequest } from 'next/server';

import { readSessionTokenFromRequest, findSessionAdmin } from '@/lib/auth/session';
import { optionalVisitorId } from '@/lib/auth/visitor-request';
import { prisma } from '@/lib/db';
import { newRequestId } from '@/lib/logger';
import { AppError } from '@/lib/http/errors';
import { apiFailure } from '@/lib/http/response';
import { getStorage } from '@/lib/storage';
import { isValidStorageKey, mimeFromStorageKey } from '@/lib/storage/keys';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ key: string[] }> };

function cacheControlFor(key: string): string {
  if (key.startsWith('styles/')) return 'public, max-age=31536000, immutable';
  if (key.startsWith('input/')) return 'private, no-store';
  return 'private, max-age=3600';
}

/**
 * 媒体鉴权（W04 §3.10）。
 * - styles/**: 公开（风格封面需要出现在前台列表）
 * - input|output/{visitorId}/**: 目录中的 visitorId 必须与签名 Cookie 一致，或管理员会话有效
 * - 其余一律 404，避免通过 403/404 差异枚举 key
 */
async function ensureReadable(request: NextRequest, key: string): Promise<void> {
  if (key.startsWith('styles/')) return;

  const visitorId = await optionalVisitorId(request);
  const segments = key.split('/');
  if (visitorId && segments[1] === visitorId) {
    // 反向查库确认对象确实属于该访客，避免仅凭 URL 路径放行。
    const file = await prisma.uploadedFile.findFirst({
      where: {
        visitorId,
        OR: [{ storageKey: key }, { thumbKey: key }],
      },
      select: { id: true },
    });
    if (file) return;
  }

  const token = readSessionTokenFromRequest(request);
  if (token) {
    const admin = await findSessionAdmin(token);
    if (admin) return;
  }

  throw new AppError('FILE_NOT_FOUND');
}

async function handle(request: NextRequest, context: RouteContext, withBody: boolean) {
  const requestId = newRequestId();

  try {
    const { key: segments } = await context.params;
    const key = segments.join('/');

    if (!isValidStorageKey(key)) {
      throw new AppError('FILE_NOT_FOUND');
    }

    await ensureReadable(request, key);

    const storage = getStorage();
    const info = await storage.head(key);
    if (!info) {
      throw new AppError('FILE_NOT_FOUND');
    }

    const headers = new Headers({
      'Content-Type': info.contentType ?? mimeFromStorageKey(key) ?? 'application/octet-stream',
      'Cache-Control': cacheControlFor(key),
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename="${key.split('/').pop() ?? 'image.webp'}"`,
      'Accept-Ranges': 'none',
    });
    if (info.etag) headers.set('ETag', info.etag);
    if (info.lastModified) headers.set('Last-Modified', info.lastModified.toUTCString());
    if (info.contentLength) headers.set('Content-Length', String(info.contentLength));

    const ifNoneMatch = request.headers.get('if-none-match');
    if (info.etag && ifNoneMatch && ifNoneMatch === info.etag) {
      return new Response(null, { status: 304, headers });
    }

    if (!withBody) {
      return new Response(null, { status: 200, headers });
    }

    const object = await storage.get(key);
    if (!object) {
      throw new AppError('FILE_NOT_FOUND');
    }

    const stream = Readable.toWeb(object.body) as unknown as ReadableStream<Uint8Array>;
    return new Response(stream, { status: 200, headers });
  } catch (error) {
    return apiFailure(error, { requestId, route: 'media' });
  }
}

export async function GET(request: NextRequest, context: RouteContext) {
  return handle(request, context, true);
}

export async function HEAD(request: NextRequest, context: RouteContext) {
  return handle(request, context, false);
}