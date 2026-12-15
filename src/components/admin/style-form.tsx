'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { ImagePlus, Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { AdminStyle } from '@/lib/styles/service';

type FieldErrors = Record<string, string>;

class ApiError extends Error {
  code: string;
  fields?: FieldErrors;

  constructor(code: string, message: string, fields?: FieldErrors) {
    super(message);
    this.code = code;
    this.fields = fields;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json().catch(() => null)) as
    | { success: true; data: T }
    | {
        success: false;
        error: { code: string; message: string; details?: { fields?: FieldErrors } };
      }
    | null;

  if (!payload) throw new ApiError('NETWORK_ERROR', '网络异常，请稍后重试');
  if (!payload.success) {
    throw new ApiError(
      payload.error.code,
      payload.error.message,
      payload.error.details?.fields,
    );
  }
  return payload.data;
}

export function StyleForm({ initial }: { initial?: AdminStyle }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [prompt, setPrompt] = useState(initial?.prompt ?? '');
  const [sortOrder, setSortOrder] = useState<string>(initial ? String(initial.sortOrder) : '');
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [coverFileId, setCoverFileId] = useState<string | undefined>(undefined);
  const [coverUrl, setCoverUrl] = useState<string | null>(initial?.coverUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const hasCover = Boolean(coverFileId || coverUrl);
  const disabledReason = uploading
    ? '封面上传中…'
    : !hasCover
      ? '请先上传封面'
      : saving
        ? '保存中…'
        : null;

  async function handleFile(file: File) {
    setUploading(true);
    setFormError(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const data = await requestJson<{
        file: { id: string; key: string; thumbKey: string; width: number; height: number };
      }>('/api/admin/styles/cover', { method: 'POST', body });

      setCoverFileId(data.file.id);
      setCoverUrl(`/api/media/${data.file.key}`);
      setErrors((prev) => ({ ...prev, coverFileId: '' }));
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.code === 'STORAGE_UNAVAILABLE') {
          setFormError('图片存储暂不可用，请稍后重试');
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError('封面上传失败，请稍后重试');
      }
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function handleSubmit() {
    setSaving(true);
    setErrors({});
    setFormError(null);

    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        prompt: prompt.trim(),
        ...(coverFileId ? { coverFileId } : {}),
        ...(sortOrder.trim() === '' ? {} : { sortOrder: Number(sortOrder) }),
        enabled,
      };

      if (initial) {
        await requestJson(`/api/admin/styles/${initial.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        toast.success('风格已更新');
      } else {
        await requestJson('/api/admin/styles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        toast.success('风格已创建');
      }

      router.push('/admin/styles');
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        setErrors(error.fields ?? {});
      } else {
        setFormError('保存失败，请稍后重试');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          {initial ? '编辑风格' : '新增风格'}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          封面固定 3:4，保存时由服务端统一裁切为 900×1200。
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="space-y-5 rounded-xl border border-border bg-card p-4 shadow-card sm:p-6">
          <div className="space-y-2">
            <Label>封面</Label>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="relative aspect-3/4 w-32 overflow-hidden rounded-lg border border-dashed border-border bg-secondary/60 text-muted-foreground transition-colors hover:border-foreground/30"
                aria-label="上传封面"
              >
                {coverUrl ? (
                  <Image src={coverUrl} alt="风格封面预览" fill sizes="128px" className="object-cover" unoptimized />
                ) : (
                  <span className="flex h-full flex-col items-center justify-center gap-1 text-xs">
                    {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus aria-hidden="true" />}
                    {uploading ? '上传中' : '上传封面'}
                  </span>
                )}
              </button>
              <div className="space-y-2">
                <Button type="button" variant="outline" size="sm" onClick={() => fileInput.current?.click()} disabled={uploading}>
                  {uploading ? <Loader2 className="animate-spin" /> : <ImagePlus />}
                  {coverUrl ? '替换封面' : '选择图片'}
                </Button>
                <p className="text-xs text-muted-foreground">支持 JPG / PNG / WebP，建议竖版。</p>
                {errors.coverFileId ? (
                  <p className="text-xs text-destructive">{errors.coverFileId}</p>
                ) : null}
              </div>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="style-name">名称</Label>
            <Input
              id="style-name"
              value={name}
              maxLength={32}
              onChange={(event) => setName(event.target.value)}
              placeholder="例如：日系动漫"
              aria-invalid={Boolean(errors.name)}
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span className={errors.name ? 'text-destructive' : undefined}>{errors.name ?? '2–32 个字符'}</span>
              <span>{name.length}/32</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="style-description">简介</Label>
            <Textarea
              id="style-description"
              rows={2}
              maxLength={200}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="一句话说明风格特点（可留空）"
              aria-invalid={Boolean(errors.description)}
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span className={errors.description ? 'text-destructive' : undefined}>
                {errors.description ?? '最多 200 个字符'}
              </span>
              <span>{description.length}/200</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="style-prompt">风格 Prompt</Label>
            <Textarea
              id="style-prompt"
              rows={8}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="描述画面风格、线条、配色、光影、构图，不要写具体用户照片内容"
              aria-invalid={Boolean(errors.prompt)}
            />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span className={errors.prompt ? 'text-destructive' : undefined}>
                {errors.prompt ?? '10–4000 个字符'}
              </span>
              <span>{prompt.length}/4000</span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="style-sort">排序值</Label>
              <Input
                id="style-sort"
                type="number"
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value)}
                placeholder="留空自动排在最后"
                aria-invalid={Boolean(errors.sortOrder)}
              />
              {errors.sortOrder ? <p className="text-xs text-destructive">{errors.sortOrder}</p> : null}
            </div>

            <div className="flex items-center justify-between gap-3 self-end rounded-lg border border-border px-3 py-2.5">
              <Label htmlFor="style-enabled">启用</Label>
              <Switch id="style-enabled" checked={enabled} onCheckedChange={setEnabled} />
            </div>
          </div>

          {formError ? (
            <Alert variant="destructive">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="space-y-2 border-t border-border pt-4">
            {disabledReason ? <p className="text-xs text-muted-foreground">{disabledReason}</p> : null}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => router.push('/admin/styles')}>
                取消
              </Button>
              <Button onClick={handleSubmit} disabled={Boolean(disabledReason)}>
                {saving ? <Loader2 className="animate-spin" /> : <Save />}
                保存
              </Button>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">前台卡片预览</p>
          <div className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
            <div className="relative aspect-3/4 bg-secondary/60">
              {coverUrl ? (
                <Image src={coverUrl} alt="" fill sizes="280px" className="object-cover" unoptimized />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                  封面预览
                </div>
              )}
            </div>
            <div className="space-y-1 p-3">
              <p className="truncate text-sm font-medium">{name || '风格名称'}</p>
              <p className="line-clamp-2 text-xs text-muted-foreground">
                {description || '风格简介会显示在这里'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}