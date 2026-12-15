/**
 * 上传（W13 §5.3）：必须使用 XHR 才能拿到上传进度。
 * 错误码 → 中文文案集中在这里，组件不自行拼文案。
 */

export type UploadedImage = {
  fileId: string;
  key: string;
  thumbKey: string | null;
  width: number;
  height: number;
  previewUrl: string;
};

export class UploadError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const UPLOAD_MESSAGES: Record<string, string> = {
  UPLOAD_INVALID_TYPE: '仅支持 JPG、PNG、WEBP 格式',
  UPLOAD_TOO_LARGE: '图片体积超出限制',
  UPLOAD_INVALID_IMAGE: '图片无法识别，请更换文件',
  UPLOAD_IMAGE_TOO_LARGE: '图片分辨率过大，请换一张',
  UPLOAD_RATE_LIMITED: '上传太频繁，请稍后再试',
  STORAGE_UNAVAILABLE: '图片存储暂不可用，请稍后重试',
  VISITOR_REQUIRED: '会话已过期，请刷新页面重试',
};

export function uploadErrorMessage(code: string, fallback: string): string {
  return UPLOAD_MESSAGES[code] ?? fallback;
}

export async function uploadImage(
  file: File,
  options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {},
): Promise<UploadedImage> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const form = new FormData();
    form.append('file', file);

    xhr.open('POST', '/api/upload');
    xhr.responseType = 'text';
    xhr.timeout = 60_000;

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      options.onProgress?.(Math.round((event.loaded / event.total) * 100));
    };

    xhr.onload = () => {
      let payload: unknown = null;
      try {
        payload = JSON.parse(xhr.responseText);
      } catch {
        payload = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        const data = (payload as { data?: { file?: Record<string, unknown> } } | null)?.data?.file;
        if (!data || typeof data.id !== 'string') {
          reject(new UploadError('UPLOAD_INVALID_RESPONSE', '上传失败，请稍后重试'));
          return;
        }

        resolve({
          fileId: data.id,
          key: String(data.key ?? ''),
          thumbKey: (data.thumbKey as string | null) ?? null,
          width: Number(data.width ?? 0),
          height: Number(data.height ?? 0),
          previewUrl: `/api/media/${String(data.key ?? '')}`,
        });
        return;
      }

      const error = (payload as { error?: { code?: string; message?: string } } | null)?.error;
      const code = error?.code ?? 'UPLOAD_FAILED';
      reject(new UploadError(code, uploadErrorMessage(code, error?.message ?? '上传失败，请检查网络后重试')));
    };

    xhr.onerror = () => reject(new UploadError('NETWORK_ERROR', '上传失败，请检查网络后重试'));
    xhr.ontimeout = () => reject(new UploadError('TIMEOUT', '上传超时，请重试'));
    xhr.onabort = () => reject(new UploadError('ABORTED', '已取消上传'));

    options.signal?.addEventListener('abort', () => xhr.abort(), { once: true });

    xhr.send(form);
  });
}