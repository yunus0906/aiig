'use client';

import { useState } from 'react';
import { ImageOff } from 'lucide-react';

/** 后台记录图片：加载失败按状态码给出 404 / 503 文案，不留破图。 */
export function RecordImage({ src, alt }: { src: string; alt: string }) {
  const [error, setError] = useState<number | null>(null);

  if (error !== null) {
    return (
      <div className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border bg-muted/40 p-4 text-center text-xs text-muted-foreground">
        <ImageOff className="size-4" aria-hidden="true" />
        {error === 404 ? '图片已过期或不存在' : error === 503 ? 'S3 存储暂不可用' : '图片加载失败'}
      </div>
    );
  }

  return (
    // 私有原图走鉴权代理，不用 next/image
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      className="max-h-80 w-full rounded-lg border border-border object-contain"
      onError={() => {
        fetch(src, { method: 'HEAD' })
          .then((response) => setError(response.status))
          .catch(() => setError(0));
      }}
    />
  );
}