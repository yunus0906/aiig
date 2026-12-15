'use client';

import { useCallback, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { AdminStyle } from '@/lib/styles/service';

class ApiError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json().catch(() => null)) as
    | { success: true; data: T }
    | { success: false; error: { code: string; message: string } }
    | null;

  if (!payload) throw new ApiError('NETWORK_ERROR', '网络异常，请稍后重试');
  if (!payload.success) throw new ApiError(payload.error.code, payload.error.message);
  return payload.data;
}

export function StyleListManager({
  initialStyles,
  supportsImageToImage,
  hasProvider,
}: {
  initialStyles: AdminStyle[];
  supportsImageToImage: boolean;
  hasProvider: boolean;
}) {
  const router = useRouter();
  const [styles, setStyles] = useState(initialStyles);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AdminStyle | null>(null);

  const reload = useCallback(async () => {
    const data = await requestJson<AdminStyle[]>('/api/admin/styles');
    setStyles(data);
    router.refresh();
  }, [router]);

  async function patchStyle(id: string, body: Record<string, unknown>): Promise<boolean> {
    setBusyId(id);
    try {
      await requestJson(`/api/admin/styles/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      await reload();
      return true;
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '操作失败');
      return false;
    } finally {
      setBusyId(null);
    }
  }

  async function toggleEnabled(item: AdminStyle, enabled: boolean) {
    setStyles((prev) => prev.map((style) => (style.id === item.id ? { ...style, enabled } : style)));
    const ok = await patchStyle(item.id, { enabled });
    if (!ok) {
      setStyles((prev) =>
        prev.map((style) => (style.id === item.id ? { ...style, enabled: !enabled } : style)),
      );
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    try {
      await requestJson(`/api/admin/styles/${deleting.id}`, { method: 'DELETE' });
      toast.success('风格已删除');
      setDeleting(null);
      await reload();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '删除失败');
    }
  }

  const warning = !hasProvider
    ? '当前还没有可用的生图服务，前台暂时无法生成；可以先把风格配置好。'
    : !supportsImageToImage
      ? '当前生图服务不支持参考图，启用风格后前台将无法生成。'
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">风格管理</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            前台按排序值从小到大展示，只有启用的风格会出现在首页。
          </p>
        </div>
        <Button asChild className="w-full sm:w-auto">
          <Link href="/admin/styles/new">
            <Plus aria-hidden="true" />
            新增风格
          </Link>
        </Button>
      </div>

      {warning ? (
        <Alert variant="warning">
          <AlertDescription>{warning}</AlertDescription>
        </Alert>
      ) : null}

      {styles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center shadow-card">
          <p className="text-sm font-medium">还没有风格</p>
          <p className="mt-1 text-sm text-muted-foreground">创建一个风格后用户即可一键套用。</p>
          <Button asChild className="mt-4">
            <Link href="/admin/styles/new">新增风格</Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">封面</TableHead>
                  <TableHead>名称 / 简介</TableHead>
                  <TableHead className="w-24">排序</TableHead>
                  <TableHead className="w-24">状态</TableHead>
                  <TableHead className="w-40 text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {styles.map((style, index) => (
                  <TableRow key={style.id}>
                    <TableCell>
                      <div className="relative h-16 w-12 overflow-hidden rounded-md bg-secondary">
                        <Image src={style.coverThumbUrl} alt="" fill sizes="48px" className="object-cover" unoptimized />
                      </div>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{style.name}</p>
                      <p className="line-clamp-1 text-xs text-muted-foreground">{style.description || '—'}</p>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <span className="w-8 text-sm text-muted-foreground">{style.sortOrder}</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label="上移"
                          disabled={index === 0 || busyId !== null}
                          onClick={() => patchStyle(style.id, { move: 'up' })}
                        >
                          <ArrowUp />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label="下移"
                          disabled={index === styles.length - 1 || busyId !== null}
                          onClick={() => patchStyle(style.id, { move: 'down' })}
                        >
                          <ArrowDown />
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={style.enabled}
                        onCheckedChange={(checked) => toggleEnabled(style, checked)}
                        aria-label={`${style.name} 启用状态`}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" asChild>
                          <Link href={`/admin/styles/${style.id}`}>
                            <Pencil />
                            编辑
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleting(style)}
                        >
                          <Trash2 />
                          删除
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="space-y-3 md:hidden">
            {styles.map((style, index) => (
              <div key={style.id} className="flex gap-3 rounded-xl border border-border bg-card p-3 shadow-card">
                <div className="relative h-24 w-18 shrink-0 overflow-hidden rounded-md bg-secondary">
                  <Image src={style.coverThumbUrl} alt="" fill sizes="72px" className="object-cover" unoptimized />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{style.name}</p>
                      <p className="line-clamp-2 text-xs text-muted-foreground">{style.description || '—'}</p>
                    </div>
                    <Switch
                      checked={style.enabled}
                      onCheckedChange={(checked) => toggleEnabled(style, checked)}
                      aria-label={`${style.name} 启用状态`}
                    />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    <Button variant="outline" size="sm" disabled={index === 0 || busyId !== null} onClick={() => patchStyle(style.id, { move: 'up' })} aria-label="上移">
                      <ArrowUp />
                    </Button>
                    <Button variant="outline" size="sm" disabled={index === styles.length - 1 || busyId !== null} onClick={() => patchStyle(style.id, { move: 'down' })} aria-label="下移">
                      <ArrowDown />
                    </Button>
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/admin/styles/${style.id}`}>编辑</Link>
                    </Button>
                    <Button variant="outline" size="sm" className="text-destructive" onClick={() => setDeleting(style)}>
                      删除
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <AlertDialog open={Boolean(deleting)} onOpenChange={(value) => !value && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除风格「{deleting?.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              删除后封面会一并清理，历史生成记录不受影响（仍显示当时的风格名称与 Prompt 快照）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete}>删除</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}