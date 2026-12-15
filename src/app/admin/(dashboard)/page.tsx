import Link from 'next/link';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Images,
  Palette,
  Plug,
  Sparkles,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { getAdminStats } from '@/lib/admin/stats';
import {
  formatDateTime,
  formatDuration,
  MODE_LABEL,
  STATUS_LABEL,
  STATUS_VARIANT,
} from '@/lib/admin/labels';

export const dynamic = 'force-dynamic';

function relative(value: string | null): string {
  if (!value) return '尚未心跳';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '尚未心跳';
  return formatDistanceToNow(date, { locale: zhCN, addSuffix: true });
}

export default async function AdminDashboardPage() {
  const stats = await getAdminStats();
  const successRate =
    stats.tasks.successRate7d === null ? '—' : `${Math.round(stats.tasks.successRate7d * 100)}%`;

  const checklist: { key: string; text: string; href: string; label: string }[] = [];
  if (!stats.provider.configured) {
    checklist.push({
      key: 'provider',
      text: '还没有配置生图服务，前台无法生成。',
      href: '/admin/config',
      label: '配置生图服务',
    });
  } else if (stats.provider.lastTestStatus !== 'success') {
    checklist.push({
      key: 'test',
      text: '生图服务尚未通过连接测试。',
      href: '/admin/config',
      label: '去测试',
    });
  }
  if (stats.styles.enabled === 0) {
    checklist.push({
      key: 'style',
      text: '还没有启用中的风格，前台只能纯文生图。',
      href: '/admin/styles/new',
      label: '创建第一个风格',
    });
  }
  if (!stats.worker.healthy) {
    checklist.push({
      key: 'worker',
      text: 'Worker 超过 60 秒没有心跳，生成任务不会被处理，请检查 worker 容器。',
      href: '/admin/records',
      label: '查看记录',
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">仪表盘</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            服务状态、生成量与最近任务，数据实时读取。
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/" target="_blank">
            打开前台
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Plug className="size-3.5" aria-hidden="true" />
              生图服务
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-lg font-semibold">
              {stats.provider.configured ? (stats.provider.enabled ? '已启用' : '已停用') : '未配置'}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {stats.provider.configured
                ? `${stats.provider.name} · ${stats.provider.model}`
                : '请到 AI 配置添加'}
            </p>
            {stats.provider.configured ? (
              <Badge
                variant={
                  stats.provider.lastTestStatus === 'success'
                    ? 'success'
                    : stats.provider.lastTestStatus === 'failed'
                      ? 'destructive'
                      : 'secondary'
                }
              >
                {stats.provider.lastTestStatus === 'success'
                  ? '测试通过'
                  : stats.provider.lastTestStatus === 'failed'
                    ? '测试失败'
                    : '未测试'}
              </Badge>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Palette className="size-3.5" aria-hidden="true" />
              风格
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-lg font-semibold">{stats.styles.total} 个</p>
            <p className="text-xs text-muted-foreground">启用中 {stats.styles.enabled} 个</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Images className="size-3.5" aria-hidden="true" />
              今日生成
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-lg font-semibold">{stats.tasks.today} 张</p>
            <p className="text-xs text-muted-foreground">7 日成功率 {successRate}</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-0">
            <CardTitle className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Activity className="size-3.5" aria-hidden="true" />
              Worker
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-lg font-semibold">
              {stats.worker.healthy ? (
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
                  运行中
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <CircleAlert className="size-4 text-amber-600" aria-hidden="true" />
                  异常
                </span>
              )}
            </p>
            <p className="text-xs text-muted-foreground">心跳 {relative(stats.worker.lastSeenAt)}</p>
          </CardContent>
        </Card>
      </div>

      {checklist.length > 0 ? (
        <Card className="border-amber-200 bg-amber-50/60">
          <CardHeader>
            <CardTitle className="text-sm">还需要几步就能开始使用</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {checklist.map((item) => (
              <div key={item.key} className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-amber-900">{item.text}</p>
                <Button variant="outline" size="sm" asChild>
                  <Link href={item.href}>{item.label}</Link>
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle className="text-sm">最近生成</CardTitle>
          <Link
            href="/admin/records"
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            全部记录
          </Link>
        </CardHeader>
        <CardContent>
          {stats.recentTasks.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              <Sparkles className="mx-auto mb-2 size-5" aria-hidden="true" />
              还没有生成记录，
              <Link href="/" className="underline underline-offset-4">
                去前台试一张
              </Link>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>状态</TableHead>
                  <TableHead>模式</TableHead>
                  <TableHead className="hidden sm:table-cell">风格</TableHead>
                  <TableHead className="hidden md:table-cell">模型</TableHead>
                  <TableHead className="hidden sm:table-cell">耗时</TableHead>
                  <TableHead>时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {stats.recentTasks.map((task) => (
                  <TableRow key={task.id}>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[task.status]}>{STATUS_LABEL[task.status]}</Badge>
                    </TableCell>
                    <TableCell>{MODE_LABEL[task.mode]}</TableCell>
                    <TableCell className="hidden sm:table-cell">{task.styleName ?? '—'}</TableCell>
                    <TableCell className="hidden max-w-40 truncate md:table-cell">
                      {task.model}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {formatDuration(task.durationMs)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTime(task.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/admin/records/${task.id}`}
                        className="text-xs underline-offset-2 hover:underline"
                      >
                        详情
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}