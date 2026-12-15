import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Sparkles } from 'lucide-react';

import { LoginForm } from '@/components/admin/login-form';
import { getCurrentAdmin } from '@/lib/auth/guard';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '管理员登录',
  robots: { index: false, follow: false },
};

/** 只允许跳回后台内部路径，避免开放重定向。 */
function sanitizeNext(value: string | undefined): string {
  if (!value) return '/admin';
  if (!value.startsWith('/admin') || value.startsWith('//')) return '/admin';
  return value;
}

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const admin = await getCurrentAdmin();
  if (admin) redirect('/admin');

  const params = await searchParams;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="size-4" aria-hidden="true" />
          </span>
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-tight">AI 图片风格生成平台</p>
            <p className="text-xs text-muted-foreground">管理后台</p>
          </div>
        </div>

        <LoginForm next={sanitizeNext(params.next)} />

        <p className="mt-6 text-center text-xs text-muted-foreground">
          仅限管理员访问，登录行为会被记录。
        </p>
      </div>
    </div>
  );
}