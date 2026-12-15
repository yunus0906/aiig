import Link from 'next/link';

import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-16">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-card">
        <p className="text-xs font-medium tracking-widest text-muted-foreground">404</p>
        <h1 className="mt-2 text-lg font-semibold">页面不存在</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          链接可能已失效，或者你没有权限访问这张图片。
        </p>
        <Button asChild className="mt-6 w-full">
          <Link href="/">返回首页</Link>
        </Button>
      </div>
    </div>
  );
}