import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DeleteRecordButton } from '@/components/admin/delete-record-button';
import { RecordImage } from '@/components/admin/record-image';
import { getRecordDetail } from '@/lib/admin/records';
import {
  ADAPTER_LABEL,
  formatDateTime,
  formatDuration,
  MODE_LABEL,
  STATUS_LABEL,
  STATUS_VARIANT,
} from '@/lib/admin/labels';
import { AppError } from '@/lib/http/errors';

export const dynamic = 'force-dynamic';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right break-words">{children}</span>
    </div>
  );
}

export default async function AdminRecordDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let record;
  try {
    record = await getRecordDetail(id);
  } catch (error) {
    if (error instanceof AppError && error.code === 'TASK_NOT_FOUND') notFound();
    throw error;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/admin/records"
            className="mb-1 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            返回记录列表
          </Link>
          <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
            生成详情
            <Badge variant={STATUS_VARIANT[record.status]}>{STATUS_LABEL[record.status]}</Badge>
          </h1>
          <p className="mt-1 font-mono text-xs text-muted-foreground">{record.id}</p>
        </div>
        <DeleteRecordButton taskId={record.id} status={record.status} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">图片</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">输入图</p>
              {record.inputImageUrl ? (
                <RecordImage src={record.inputImageUrl} alt="输入图" />
              ) : (
                <div className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                  纯文生图，无输入图
                </div>
              )}
            </div>
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">输出图</p>
              {record.outputImageUrl ? (
                <RecordImage src={record.outputImageUrl} alt="输出图" />
              ) : (
                <div className="flex aspect-square items-center justify-center rounded-lg border border-dashed border-border text-xs text-muted-foreground">
                  暂无输出
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">任务信息</CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            <Row label="模式">{MODE_LABEL[record.mode]}</Row>
            <Row label="风格">{record.styleName ?? '—'}</Row>
            <Row label="模型">{record.model}</Row>
            <Row label="适配器">{ADAPTER_LABEL[record.adapterType] ?? record.adapterType}</Row>
            <Row label="Provider">{record.providerConfigName ?? '—'}</Row>
            <Row label="上游任务 ID">
              <span className="font-mono text-xs">{record.providerTaskId ?? '—'}</span>
            </Row>
            <Row label="请求尺寸">{record.requestedSize ?? '—'}</Row>
            <Row label="尝试次数">{record.attempts}</Row>
            <Row label="耗时">{formatDuration(record.durationMs)}</Row>
            <Row label="创建时间">{formatDateTime(record.createdAt)}</Row>
            <Row label="完成时间">{formatDateTime(record.completedAt)}</Row>
          </CardContent>
        </Card>
      </div>

      {record.status === 'failed' ? (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle className="text-sm text-red-700">失败原因</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-mono text-xs text-red-700">{record.errorCode ?? 'UNKNOWN'}</p>
            <p className="text-muted-foreground">{record.errorMessage ?? '未记录详细信息'}</p>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Prompt 快照</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <p className="mb-1 text-xs text-muted-foreground">用户输入</p>
            <p className="rounded-lg bg-muted/40 p-3 text-sm whitespace-pre-wrap">
              {record.userPrompt || '（空）'}
            </p>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">风格 Prompt</p>
            <p className="rounded-lg bg-muted/40 p-3 text-sm whitespace-pre-wrap">
              {record.stylePrompt ?? '（无）'}
            </p>
          </div>
          <div>
            <p className="mb-1 text-xs text-muted-foreground">最终 Prompt</p>
            <details>
              <summary className="cursor-pointer text-xs text-muted-foreground">
                展开查看（{record.finalPrompt.length} 字）
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto rounded-lg bg-muted/40 p-3 text-xs whitespace-pre-wrap">
                {record.finalPrompt}
              </pre>
            </details>
          </div>
          <p className="text-xs text-amber-700">最终 Prompt 可能包含用户输入，请勿公开分享。</p>
        </CardContent>
      </Card>

      <div>
        <Button variant="ghost" asChild>
          <Link href="/admin/records">返回列表</Link>
        </Button>
      </div>
    </div>
  );
}