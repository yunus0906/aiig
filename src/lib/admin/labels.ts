import type { TaskMode, TaskStatus } from '@prisma/client';

/** 后台展示用的中文标签与徽标色（服务端与客户端共用）。 */

export const STATUS_LABEL: Record<TaskStatus, string> = {
  pending: '排队中',
  processing: '生成中',
  completed: '已完成',
  failed: '失败',
};

export const STATUS_VARIANT: Record<
  TaskStatus,
  'secondary' | 'warning' | 'success' | 'destructive'
> = {
  pending: 'secondary',
  processing: 'warning',
  completed: 'success',
  failed: 'destructive',
};

export const MODE_LABEL: Record<TaskMode, string> = {
  style: '风格生成',
  text_to_image: '文生图',
  image_to_image: '图生图',
};

export const ADAPTER_LABEL: Record<string, string> = {
  openai_images: 'OpenAI Images',
  custom_http: '自定义 HTTP',
  mock: 'Mock 演示',
};

export function formatDuration(ms: number | null): string {
  if (ms === null) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatDateTime(value: string | Date | null): string {
  if (!value) return '—';
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}