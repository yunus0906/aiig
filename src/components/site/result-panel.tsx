'use client';

import { useEffect, useRef, useState } from 'react';
import { Copy, Download, ImageIcon, RefreshCw, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import type { TaskViewPayload } from '@/hooks/use-task-polling';

/** 结果展示（W14 §7 / §8）：原始比例、不裁切、支持灯箱与重新生成。 */
export function ResultPanel({
  view,
  seconds,
  onRegenerate,
  onSave,
  onCopyLink,
}: {
  view: TaskViewPayload;
  seconds: number;
  onRegenerate: () => void;
  onSave: () => void;
  onCopyLink: () => void;
}) {
  const [lightbox, setLightbox] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [origin, setOrigin] = useState('50% 50%');
  const [imageError, setImageError] = useState<{ code: number | null } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const sectionRef = useRef<HTMLElement>(null);

  const imageUrl = view.imageUrl ? `${view.imageUrl}?v=${reloadKey}` : null;

  // W14 §7：移动端结果出现后滚动到可视区域
  useEffect(() => {
    if (!window.matchMedia('(max-width: 767px)').matches) return;
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <section ref={sectionRef} aria-label="生成结果" className="space-y-3 scroll-mt-4">
      <div className="relative flex min-h-48 items-center justify-center overflow-hidden rounded-xl border border-border bg-stone-100">
        {imageError ? (
          <div className="flex flex-col items-center gap-2 p-8 text-center">
            <ImageIcon className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              {imageError.code === 404 ? '图片已过期或不存在' : '图片存储暂不可用，请稍后重试'}
            </p>
            {imageError.code !== 404 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setImageError(null);
                  setReloadKey((value) => value + 1);
                }}
              >
                <RotateCcw aria-hidden="true" />
                重新加载
              </Button>
            ) : null}
          </div>
        ) : imageUrl ? (
          <button
            type="button"
            onClick={() => {
              setZoomed(false);
              setLightbox(true);
            }}
            className="block w-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            aria-label="查看大图"
          >
            {/* 结果图是私有原图，不走 next/image 优化 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt="生成结果"
              width={view.width ?? undefined}
              height={view.height ?? undefined}
              className="mx-auto max-h-[70vh] w-auto max-w-full object-contain"
              onError={() => {
                if (!imageUrl) return;
                fetch(imageUrl, { method: 'HEAD' })
                  .then((response) => setImageError({ code: response.status }))
                  .catch(() => setImageError({ code: null }));
              }}
            />
          </button>
        ) : (
          <Skeleton className="aspect-square w-full max-w-sm" />
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button onClick={onSave}>
          <Download aria-hidden="true" />
          保存图片
        </Button>
        <Button variant="outline" onClick={onRegenerate}>
          <RefreshCw aria-hidden="true" />
          重新生成
        </Button>
        <Button variant="ghost" onClick={onCopyLink}>
          <Copy aria-hidden="true" />
          复制链接
        </Button>
      </div>

      <p className="text-xs text-muted-foreground">
        生成耗时 {Math.round((view.durationMs ?? seconds * 1000) / 1000)}s
      </p>

      <Dialog open={lightbox} onOpenChange={setLightbox}>
        <DialogContent
          className="flex h-dvh max-h-dvh w-screen max-w-none items-center justify-center border-0 bg-stone-950/95 p-0"
          showCloseButton
        >
          <DialogTitle className="sr-only">生成结果大图</DialogTitle>
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt="生成结果大图"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setOrigin(
                  `${((event.clientX - rect.left) / rect.width) * 100}% ${
                    ((event.clientY - rect.top) / rect.height) * 100
                  }%`,
                );
                setZoomed((value) => !value);
              }}
              style={{ transformOrigin: origin }}
              className={`max-h-[95vh] max-w-[95vw] object-contain transition-transform duration-200 ${
                zoomed ? 'scale-200 cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}