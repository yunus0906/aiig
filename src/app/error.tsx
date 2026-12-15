'use client';

import { useEffect } from 'react';
import { RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * 全局错误边界：只展示可读文案与重试，绝不暴露堆栈或上游报文。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // 详细错误只进服务端日志，这里仅保留 digest 便于用户反馈时定位
    console.error('[aiig] client error boundary', error.digest);
  }, [error]);

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-16">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-card">
        <h1 className="text-lg font-semibold">页面出错了</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          请稍后重试。如果反复出现，请把当前页面地址反馈给管理员。
        </p>
        <Button className="mt-6 w-full" onClick={() => reset()}>
          <RotateCcw aria-hidden="true" />
          重试
        </Button>
      </div>
    </div>
  );
}