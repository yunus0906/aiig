'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';

/** 删除记录（W16 §4.3）：二次确认写明物理删除，进行中任务由服务端 409。 */
export function DeleteRecordButton({ taskId, status }: { taskId: string; status: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const disabled = status === 'pending' || status === 'processing';

  async function remove() {
    setPending(true);
    try {
      const response = await fetch(`/api/admin/records/${taskId}`, { method: 'DELETE' });
      const payload = (await response.json().catch(() => null)) as
        | { success: true; data: { cleanupFailed: boolean } }
        | { success: false; error: { message: string } }
        | null;

      if (!response.ok || !payload || !payload.success) {
        toast.error(payload && !payload.success ? payload.error.message : '删除失败，请重试');
        return;
      }

      if (payload.data.cleanupFailed) {
        toast.warning('记录已删除，部分图片可能残留在存储中');
      } else {
        toast.success('记录已删除');
      }
      router.push('/admin/records');
      router.refresh();
    } catch {
      toast.error('删除失败，请检查网络');
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled} title={disabled ? '进行中的任务不能删除' : undefined}>
          <Trash2 aria-hidden="true" />
          删除记录
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>确认删除这条记录？</AlertDialogTitle>
          <AlertDialogDescription>
            任务 {taskId.slice(0, 8)}（{status}）将被永久删除，输出图片也会一并清理，无法恢复。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction onClick={remove} disabled={pending}>
            {pending ? '删除中…' : '删除记录'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}