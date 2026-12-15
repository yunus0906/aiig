'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, ImageIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { detectPlatform, type Platform } from '@/lib/site/platform';

const HINT: Record<Platform, string> = {
  ios: 'iPhone / iPad：长按图片选择“存储到照片”，或点下方按钮打开新页面后再长按保存。',
  android: 'Android：点“保存图片”直接下载到相册或“下载”目录。',
  desktop: '桌面浏览器：点“保存图片”下载，或右键图片选择“图片另存为”。',
};

/** 保存图片页（W15 §3/§4）：不裁切、可保存、按平台给出不同提示。 */
export function ImageViewer({
  taskId,
  imageUrl,
  width,
  height,
  autoSave,
}: {
  taskId: string;
  imageUrl: string;
  width: number | null;
  height: number | null;
  autoSave: boolean;
}) {
  const [failed, setFailed] = useState(false);

  // 平台只在客户端可判断；服务端快照固定 desktop，避免 hydration 不一致。
  const platform = useSyncExternalStore<Platform>(
    () => () => {},
    () => detectPlatform(),
    () => 'desktop',
  );

  useEffect(() => {
    if (!autoSave || platform === 'ios') return;
    const timer = setTimeout(() => {
      const link = document.createElement('a');
      link.href = `/api/download/${taskId}`;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }, 300);
    return () => clearTimeout(timer);
  }, [autoSave, platform, taskId]);

  return (
    <div className="space-y-4">
      <div className="flex min-h-48 items-center justify-center overflow-hidden rounded-xl border border-border bg-stone-100">
        {failed ? (
          <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden="true" />
            图片加载失败，可能已过期
          </div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt="生成的图片"
            width={width ?? undefined}
            height={height ?? undefined}
            className="mx-auto max-h-[75vh] w-auto max-w-full object-contain"
            onError={() => setFailed(true)}
          />
        )}
      </div>

      <p className="text-xs text-muted-foreground">{HINT[platform]}</p>

      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={`/api/download/${taskId}`} download>
            <Download aria-hidden="true" />
            保存图片
          </a>
        </Button>
        <Button variant="outline" asChild>
          <a href={`/image/${taskId}?save=1`} target="_blank" rel="noopener">
            在新页面打开
          </a>
        </Button>
      </div>
    </div>
  );
}