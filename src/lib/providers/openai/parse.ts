import { downloadImage } from '../http';
import type { InputImage, ProviderImage } from '../types';

export type OpenAIImagesPayload = {
  data?: Array<{ b64_json?: string; url?: string; revised_prompt?: string }>;
  error?: { message?: string; type?: string; code?: string };
};

const MAX_IMAGES = 4;

/**
 * 解析 /images/generations 与 /images/edits 的响应（W06 §3.4）。
 * 支持 b64_json 与 url 两种返回；任何字段缺失都视为 PROVIDER_BAD_RESPONSE。
 */
export async function parseOpenAIImages(
  payload: OpenAIImagesPayload,
  options: { signal: AbortSignal; timeoutMs: number },
): Promise<ProviderImage[]> {
  const items = payload.data;
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('EMPTY_IMAGES');
  }

  const images: ProviderImage[] = [];

  for (const item of items.slice(0, MAX_IMAGES)) {
    if (item.b64_json) {
      const buffer = Buffer.from(item.b64_json, 'base64');
      if (buffer.byteLength === 0) throw new Error('EMPTY_BASE64');
      images.push({ buffer, mime: 'image/png' });
      continue;
    }

    if (item.url) {
      images.push(await downloadImage(item.url, options));
      continue;
    }

    throw new Error('MISSING_IMAGE_FIELD');
  }

  if (images.length === 0) throw new Error('EMPTY_IMAGES');
  return images;
}

/** 把用户上传的图片转为 edits 接口需要的 Blob。 */
export function toImageBlob(image: InputImage): Blob {
  const bytes = new Uint8Array(image.buffer);
  return new Blob([bytes], { type: image.mime });
}