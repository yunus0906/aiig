import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

import { getCurrentAdmin } from '@/lib/auth/guard';
import { readVisitorIdFromCookieHeader } from '@/lib/auth/visitor';
import { AppError } from '@/lib/http/errors';
import { findTaskForViewer, getTaskView, type TaskView } from '@/lib/generation/service';
import { ImageViewer } from '@/components/site/image-viewer';
import { SiteHeader } from '@/components/site/site-header';
import { getSettings } from '@/lib/settings';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '查看生成结果',
  robots: { index: false, follow: false },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ImageViewerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ save?: string }>;
}) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const [cookieStore, admin, settings, query] = await Promise.all([
    cookies(),
    getCurrentAdmin(),
    getSettings(),
    searchParams,
  ]);

  const visitorId = await readVisitorIdFromCookieHeader(cookieStore.toString());

  let view: TaskView;
  try {
    const task = await findTaskForViewer(id, { visitorId, isAdmin: Boolean(admin) });
    view = await getTaskView(task);
  } catch (error) {
    if (error instanceof AppError && error.code === 'TASK_NOT_FOUND') notFound();
    throw error;
  }

  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 md:px-6">
      <SiteHeader title={settings.siteTitle} />

      <main className="pb-12">
        <div className="mt-4 mb-4 flex items-center justify-between">
          <h1 className="text-lg font-semibold">生成结果</h1>
          <Link href="/" className="text-sm text-muted-foreground underline-offset-2 hover:underline">
            再生成一张
          </Link>
        </div>

        {view.status === 'completed' && view.imageUrl ? (
          <ImageViewer
            taskId={view.taskId}
            imageUrl={view.imageUrl}
            width={view.width}
            height={view.height}
            autoSave={query.save === '1'}
          />
        ) : (
          <div className="rounded-xl border border-border bg-card p-6 text-sm">
            <p className="font-medium">
              {view.status === 'failed' ? '这张图生成失败了' : '这张图还在生成中'}
            </p>
            <p className="mt-1 text-muted-foreground">
              {view.status === 'failed'
                ? (view.error?.message ?? '请回到首页重新生成')
                : '稍后刷新本页查看结果。'}
            </p>
            <Link
              href="/"
              className="mt-3 inline-block text-sm underline underline-offset-4 hover:no-underline"
            >
              回到首页
            </Link>
          </div>
        )}

        {view.styleName ? (
          <p className="mt-3 text-xs text-muted-foreground">风格：{view.styleName}</p>
        ) : null}
      </main>
    </div>
  );
}