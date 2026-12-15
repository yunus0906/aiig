import Link from 'next/link';
import { Sparkles } from 'lucide-react';

/** 前台头部（W12 §3）：56px，移动端与桌面一致。 */
export function SiteHeader({ title }: { title: string }) {
  return (
    <header className="flex h-14 items-center">
      <Link href="/" className="flex items-center gap-2" aria-label={`${title} 首页`}>
        <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Sparkles className="size-4" aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold tracking-tight">{title}</span>
      </Link>
    </header>
  );
}