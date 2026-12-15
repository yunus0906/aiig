'use client';

import { useState, useSyncExternalStore } from 'react';
import { Copy, Download, ImageIcon } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { detectPlatform, isEmbeddedBrowser, type Platform } from '@/lib/site/platform';

const HINTS: Record<Platform, { title: string; steps: string[] }> = {
  ios: {
    title: '保存到相册',
    steps: [
      '长按上方图片',
      '在弹出的菜单中选择“存储到照片”',
      '打开相册即可查看保存的图片',
    ],
  },
  android: {
    title: '保存图片',
    steps: ['点击“下载原图”', '在通知栏或文件管理的“下载”目录中查看'],
  },
  desktop: {
    title: '保存图片',
    steps: ['点击“下载原图”直接下载', '或右键图片选择“图片另存为”'],
  },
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
  // `?save=1` 时直接以打开状态渲染保存提示抽屉。
  const [hintOpen, setHintOpen] = useState(autoSave);

  // 平台只在客户端可判断；服务端快照固定 desktop，避免 hydration 不一致。
  const platform = useSyncExternalStore<Platform>(
    () => () => {},
    () => detectPlatform(),
    () => 'desktop',
  );
  const embedded = useSyncExternalStore<boolean>(
    () => () => {},
    () => isEmbeddedBrowser(),
    () => false,
  );

  async function copyLink() {
    const url = `${window.location.origin}/image/${taskId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('链接已复制');
    } catch {
      toast.error('复制失败，请手动复制地址');
    }
  }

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

      <p className="text-xs text-muted-foreground">
        {embedded ? '当前为内置浏览器，建议在系统浏览器中打开后再保存。' : HINTS[platform].steps[0]}
        ；链接仅本人可打开。
      </p>

      <div className="flex flex-wrap gap-2">
        {platform === 'ios' ? (
          <Button onClick={() => setHintOpen(true)}>
            <Download aria-hidden="true" />
            查看保存方法
          </Button>
        ) : (
          <Button asChild>
            <a href={`/api/download/${taskId}`} download>
              <Download aria-hidden="true" />
              下载原图
            </a>
          </Button>
        )}
        <Button variant="outline" onClick={copyLink}>
          <Copy aria-hidden="true" />
          复制链接
        </Button>
        <Button variant="outline" asChild>
          <a href={`/image/${taskId}?save=1`} target="_blank" rel="noopener">
            在新页面打开
          </a>
        </Button>
      </div>

      <Sheet open={hintOpen} onOpenChange={setHintOpen}>
        <SheetContent side="bottom">
          <SheetHeader>
            <SheetTitle>{HINTS[platform].title}</SheetTitle>
            <SheetDescription>按下面的步骤保存原图。</SheetDescription>
          </SheetHeader>
          <ol className="list-decimal space-y-2 px-8 pb-6 text-sm text-muted-foreground">
            {HINTS[platform].steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </SheetContent>
      </Sheet>
    </div>
  );
}
