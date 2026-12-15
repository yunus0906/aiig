import Link from 'next/link';
import { Search } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { listRecords, listStyleOptions, parseRecordQuery } from '@/lib/admin/records';
import {
  formatDateTime,
  formatDuration,
  MODE_LABEL,
  STATUS_LABEL,
  STATUS_VARIANT,
} from '@/lib/admin/labels';

export const dynamic = 'force-dynamic';

const fieldClass =
  'h-10 rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25';

function buildQuery(current: Record<string, string | undefined>, patch: Record<string, string | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...current, ...patch })) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `/admin/records?${query}` : '/admin/records';
}

export default async function AdminRecordsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const flat: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(raw)) {
    flat[key] = Array.isArray(value) ? value[0] : value;
  }

  const query = parseRecordQuery(new URLSearchParams(flat as Record<string, string>));
  const [result, styles] = await Promise.all([listRecords(query), listStyleOptions()]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">生成记录</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          共 {result.total} 条，按创建时间倒序。列表不展示完整 Prompt。
        </p>
      </div>

      <Card>
        <CardContent>
          <form className="flex flex-wrap items-end gap-3" action="/admin/records" method="get">
            <div className="space-y-1">
              <label htmlFor="status" className="text-xs text-muted-foreground">
                状态
              </label>
              <select id="status" name="status" defaultValue={query.status ?? ''} className={fieldClass}>
                <option value="">全部</option>
                <option value="pending">排队中</option>
                <option value="processing">生成中</option>
                <option value="completed">已完成</option>
                <option value="failed">失败</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="mode" className="text-xs text-muted-foreground">
                模式
              </label>
              <select id="mode" name="mode" defaultValue={query.mode ?? ''} className={fieldClass}>
                <option value="">全部</option>
                <option value="style">风格生成</option>
                <option value="text_to_image">文生图</option>
                <option value="image_to_image">图生图</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="styleId" className="text-xs text-muted-foreground">
                风格
              </label>
              <select
                id="styleId"
                name="styleId"
                defaultValue={query.styleId ?? ''}
                className={fieldClass}
              >
                <option value="">全部</option>
                {styles.map((style) => (
                  <option key={style.id} value={style.id}>
                    {style.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="from" className="text-xs text-muted-foreground">
                起始日
              </label>
              <Input id="from" name="from" type="date" defaultValue={query.from ?? ''} className="h-10" />
            </div>

            <div className="space-y-1">
              <label htmlFor="to" className="text-xs text-muted-foreground">
                结束日
              </label>
              <Input id="to" name="to" type="date" defaultValue={query.to ?? ''} className="h-10" />
            </div>

            <div className="min-w-40 flex-1 space-y-1">
              <label htmlFor="q" className="text-xs text-muted-foreground">
                任务 ID 或风格名
              </label>
              <Input id="q" name="q" defaultValue={query.q ?? ''} placeholder="搜索…" className="h-10" />
            </div>

            <input type="hidden" name="pageSize" value={String(query.pageSize)} />
            <Button type="submit">
              <Search aria-hidden="true" />
              筛选
            </Button>
            <Button variant="ghost" asChild>
              <Link href="/admin/records">重置</Link>
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          {result.items.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">没有符合条件的记录。</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>状态</TableHead>
                  <TableHead>模式 / 风格</TableHead>
                  <TableHead className="hidden lg:table-cell">用户描述</TableHead>
                  <TableHead className="hidden md:table-cell">模型</TableHead>
                  <TableHead className="hidden sm:table-cell">耗时</TableHead>
                  <TableHead>创建时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <Badge variant={STATUS_VARIANT[item.status]}>{STATUS_LABEL[item.status]}</Badge>
                      {item.errorCode ? (
                        <span className="mt-1 block text-[10px] text-red-600">{item.errorCode}</span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <span>{MODE_LABEL[item.mode]}</span>
                      {item.styleName ? (
                        <span className="block text-xs text-muted-foreground">{item.styleName}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden max-w-64 truncate text-xs text-muted-foreground lg:table-cell">
                      {item.userPrompt || '—'}
                    </TableCell>
                    <TableCell className="hidden max-w-40 truncate text-xs md:table-cell">
                      {item.model}
                    </TableCell>
                    <TableCell className="hidden text-xs sm:table-cell">
                      {formatDuration(item.durationMs)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {formatDateTime(item.createdAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/admin/records/${item.id}`}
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

      <div className="flex items-center justify-between text-sm">
        <span className="text-xs text-muted-foreground">
          第 {result.page} / {result.totalPages} 页
        </span>
        <div className="flex gap-2">
          {result.page <= 1 ? (
            <Button variant="outline" size="sm" disabled>
              上一页
            </Button>
          ) : (
            <Button variant="outline" size="sm" asChild>
              <Link href={buildQuery(flat, { page: String(result.page - 1) })}>上一页</Link>
            </Button>
          )}
          {result.page >= result.totalPages ? (
            <Button variant="outline" size="sm" disabled>
              下一页
            </Button>
          ) : (
            <Button variant="outline" size="sm" asChild>
              <Link href={buildQuery(flat, { page: String(result.page + 1) })}>下一页</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}