'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Save } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { SettingsView } from '@/lib/admin/settings';

type FieldProps = {
  id: string;
  label: string;
  unit?: string;
  children: React.ReactNode;
};

function Field({ id, label, unit, children }: FieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
        {unit ? <span className="ml-1 text-muted-foreground/70">（{unit}）</span> : null}
      </Label>
      {children}
    </div>
  );
}

export function SettingsForm({ initial }: { initial: SettingsView }) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [denylistText, setDenylistText] = useState(initial.content.denylist.join('\n'));
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function set<K extends keyof SettingsView>(group: K, patch: Partial<SettingsView[K]>) {
    setForm((current) => ({ ...current, [group]: { ...current[group], ...patch } }));
  }

  async function save() {
    setPending(true);
    setErrors({});
    try {
      const payload = {
        site: form.site,
        upload: form.upload,
        prompt: form.prompt,
        generate: form.generate,
        retention: form.retention,
        content: { denylist: denylistText.split('\n').map((line) => line.trim()).filter(Boolean) },
        privacy: form.privacy,
        mock: form.mock.editable ? { enabled: form.mock.enabled } : undefined,
      };

      const response = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = (await response.json().catch(() => null)) as
        | { success: true; data: { changedKeys: string[] } }
        | {
            success: false;
            error: { message: string; details?: { fields?: Record<string, string> } };
          }
        | null;

      if (!response.ok || !result || !result.success) {
        const error = result && !result.success ? result.error : null;
        setErrors(error?.details?.fields ?? {});
        toast.error(error?.message ?? '保存失败，请重试');
        return;
      }

      toast.success(result.data.changedKeys.length ? '已保存，立即生效' : '没有需要保存的修改');
      router.refresh();
    } catch {
      toast.error('保存失败，请检查网络');
    } finally {
      setPending(false);
    }
  }

  const fieldError = (key: string) =>
    errors[key] ? <p className="text-xs text-destructive">{errors[key]}</p> : null;

  return (
    <form
      className="space-y-4 pb-24"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">站点信息</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field id="site-title" label="站点标题" unit="2–40 字">
            <Input
              id="site-title"
              value={form.site.title}
              maxLength={40}
              onChange={(event) => set('site', { title: event.target.value })}
            />
            {fieldError('site.title')}
          </Field>
          <Field id="site-description" label="站点说明" unit="≤120 字">
            <Input
              id="site-description"
              value={form.site.description}
              maxLength={120}
              onChange={(event) => set('site', { description: event.target.value })}
            />
            {fieldError('site.description')}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">上传与 Prompt</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field id="upload-size" label="单图上限" unit="MB，1–50">
            <Input
              id="upload-size"
              type="number"
              min={1}
              max={50}
              value={form.upload.maxSizeMb}
              onChange={(event) => set('upload', { maxSizeMb: Number(event.target.value) })}
            />
            {fieldError('upload.maxSizeMb')}
          </Field>
          <Field id="upload-pixels" label="最大像素" unit="100 万–1 亿">
            <Input
              id="upload-pixels"
              type="number"
              min={1_000_000}
              max={100_000_000}
              step={1_000_000}
              value={form.upload.maxPixels}
              onChange={(event) => set('upload', { maxPixels: Number(event.target.value) })}
            />
            {fieldError('upload.maxPixels')}
          </Field>
          <Field id="upload-hour" label="每小时上传次数" unit="1–500">
            <Input
              id="upload-hour"
              type="number"
              min={1}
              max={500}
              value={form.upload.perHour}
              onChange={(event) => set('upload', { perHour: Number(event.target.value) })}
            />
            {fieldError('upload.perHour')}
          </Field>
          <Field id="prompt-length" label="Prompt 长度" unit="字，100–10000">
            <Input
              id="prompt-length"
              type="number"
              min={100}
              max={10_000}
              value={form.prompt.maxLength}
              onChange={(event) => set('prompt', { maxLength: Number(event.target.value) })}
            />
            {fieldError('prompt.maxLength')}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">生成限制与保留</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <Field id="per-minute" label="每分钟生成" unit="次，1–60">
            <Input
              id="per-minute"
              type="number"
              min={1}
              max={60}
              value={form.generate.perMinute}
              onChange={(event) => set('generate', { perMinute: Number(event.target.value) })}
            />
            {fieldError('generate.perMinute')}
          </Field>
          <Field id="daily-limit" label="每日生成上限" unit="次，1–1000">
            <Input
              id="daily-limit"
              type="number"
              min={1}
              max={1000}
              value={form.generate.dailyLimit}
              onChange={(event) => set('generate', { dailyLimit: Number(event.target.value) })}
            />
            {fieldError('generate.dailyLimit')}
          </Field>
          <Field id="retention" label="记录保留天数" unit="1–365">
            <Input
              id="retention"
              type="number"
              min={1}
              max={365}
              value={form.retention.days}
              onChange={(event) => set('retention', { days: Number(event.target.value) })}
            />
            {fieldError('retention.days')}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">内容安全</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1.5">
          <Label htmlFor="denylist" className="text-xs text-muted-foreground">
            敏感词黑名单（一行一个，最多 200 条）
          </Label>
          <Textarea
            id="denylist"
            rows={5}
            value={denylistText}
            placeholder={'例如：\n身份证\n银行卡'}
            onChange={(event) => setDenylistText(event.target.value)}
          />
          {fieldError('content.denylist')}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">隐私提示与开发选项</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="privacy" className="text-xs text-muted-foreground">
              首页隐私提示（≤200 字）
            </Label>
            <Textarea
              id="privacy"
              rows={3}
              maxLength={200}
              value={form.privacy.uploadNotice}
              onChange={(event) => set('privacy', { uploadNotice: event.target.value })}
            />
            {fieldError('privacy.uploadNotice')}
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border p-3">
            <div>
              <p className="text-sm font-medium">Mock 演示模式</p>
              <p className="text-xs text-muted-foreground">
                {form.mock.editable
                  ? '开启后使用内置 Mock 适配器，不调用真实服务。'
                  : '生产环境不可修改。'}
              </p>
            </div>
            <Switch
              checked={form.mock.enabled}
              disabled={!form.mock.editable || pending}
              onCheckedChange={(checked) => set('mock', { enabled: checked })}
              aria-label="Mock 演示模式"
            />
          </div>
          {fieldError('mock.enabled')}
        </CardContent>
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 px-4 py-3 backdrop-blur md:left-60">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">修改立即生效，无需重启服务。</p>
          <Button type="submit" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
            保存设置
          </Button>
        </div>
      </div>
    </form>
  );
}