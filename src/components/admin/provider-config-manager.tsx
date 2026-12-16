'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ApiMode, ProviderType } from '@prisma/client';
import { Loader2, Pencil, PlugZap, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { ModelListDialog } from '@/components/admin/model-list-dialog';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { CUSTOM_HTTP_EXAMPLES } from '@/lib/providers/custom-http/examples';
import { customHttpConfigSchema } from '@/lib/providers/custom-http/schema';
import {
  API_MODE_OPTIONS,
  providerTypeMeta,
  type ProviderTypeMeta,
} from '@/lib/providers/provider-types';

export type ProviderConfigItem = {
  id: string;
  name: string;
  baseUrl: string;
  adapterType: 'openai_images' | 'custom_http' | 'mock';
  providerType: ProviderType;
  apiMode: ApiMode;
  defaultModel: string;
  timeoutSeconds: number;
  enabled: boolean;
  isDefault: boolean;
  hasToken: boolean;
  /** 已保存的 API Key（编辑弹窗按密码框回显，默认隐藏） */
  token: string;
  extraConfig: unknown;
  lastTestStatus: 'success' | 'failed' | null;
  lastTestAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdapterOption = {
  value: ProviderConfigItem['adapterType'];
  label: string;
  description: string;
  recommendedModel: string;
  modelSuggestions: string[];
  capabilities: { supportsTextToImage: boolean; supportsImageToImage: boolean };
};

type Capabilities = {
  supportsTextToImage: boolean;
  supportsImageToImage: boolean;
  inputMimeTypes: string[];
  sizes: { value: string; label: string; aspectRatio: string }[];
  defaultSize: string;
  executionMode: 'sync' | 'async';
  notes: string | null;
};

type TestResult = {
  ok: boolean;
  httpStatus?: number;
  latencyMs: number;
  errorCode?: string;
  message: string;
  testedAt: string;
};

type FormState = {
  id?: string;
  name: string;
  baseUrl: string;
  adapterType: ProviderConfigItem['adapterType'];
  providerType: ProviderType;
  apiMode: ApiMode;
  defaultModel: string;
  token: string;
  timeoutSeconds: number;
  enabled: boolean;
  isDefault: boolean;
  extraConfigText: string;
  hasToken: boolean;
};

const DEFAULT_PROVIDER = providerTypeMeta('openai');

const EMPTY_FORM: FormState = {
  name: '',
  baseUrl: DEFAULT_PROVIDER.defaultBaseUrl,
  adapterType: 'openai_images',
  providerType: 'openai',
  apiMode: 'images',
  defaultModel: DEFAULT_PROVIDER.defaultModel,
  token: '',
  timeoutSeconds: 120,
  enabled: true,
  isDefault: true,
  extraConfigText: '',
  hasToken: false,
};

class ApiError extends Error {
  code: string;
  fields?: Record<string, string>;

  constructor(code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.code = code;
    this.fields = fields;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const payload = (await response.json().catch(() => null)) as
    | { success: true; data: T }
    | {
        success: false;
        error: { code: string; message: string; details?: { fields?: Record<string, string> } };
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

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function relativeTime(iso: string | null): string {
  if (!iso) return '未测试';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

export function ProviderConfigManager({
  initialConfigs,
  adapters,
  providerTypes,
}: {
  initialConfigs: ProviderConfigItem[];
  adapters: AdapterOption[];
  providerTypes: ProviderTypeMeta[];
}) {
  const router = useRouter();
  const [configs, setConfigs] = useState(initialConfigs);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ProviderConfigItem | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [capabilityError, setCapabilityError] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testDraft, setTestDraft] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [exampleIndex, setExampleIndex] = useState(0);
  const [modelDialogOpen, setModelDialogOpen] = useState(false);
  const capabilityTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeAdapter = useMemo(
    () => adapters.find((item) => item.value === form.adapterType) ?? adapters[0],
    [adapters, form.adapterType],
  );

  const activeProvider = useMemo(
    () => providerTypes.find((item) => item.value === form.providerType) ?? DEFAULT_PROVIDER,
    [providerTypes, form.providerType],
  );

  const refresh = useCallback(async () => {
    const data = await requestJson<{ configs: ProviderConfigItem[] }>('/api/admin/config');
    setConfigs(data.configs);
    router.refresh();
  }, [router]);

  useEffect(() => {
    if (!open) return;
    if (capabilityTimer.current) clearTimeout(capabilityTimer.current);

    capabilityTimer.current = setTimeout(() => {
      const params = new URLSearchParams({
        adapterType: form.adapterType,
        model: form.defaultModel,
      });
      setCapabilityError(false);
      requestJson<{ capabilities: Capabilities }>(`/api/admin/config/capabilities?${params}`)
        .then((data) => setCapabilities(data.capabilities))
        .catch(() => {
          setCapabilities(null);
          setCapabilityError(true);
        });
    }, 300);

    return () => {
      if (capabilityTimer.current) clearTimeout(capabilityTimer.current);
    };
  }, [open, form.adapterType, form.defaultModel]);

  function openCreate() {
    setForm({ ...EMPTY_FORM, isDefault: configs.length === 0 });
    setFieldErrors({});
    setFormError(null);
    setTestResult(null);
    setShowToken(false);
    setModelDialogOpen(false);
    setOpen(true);
  }

  function openEdit(item: ProviderConfigItem) {
    setForm({
      id: item.id,
      name: item.name,
      baseUrl: item.baseUrl,
      adapterType: item.adapterType,
      providerType: item.providerType,
      apiMode: item.apiMode,
      defaultModel: item.defaultModel,
      token: item.token,
      timeoutSeconds: item.timeoutSeconds,
      enabled: item.enabled,
      isDefault: item.isDefault,
      extraConfigText: item.extraConfig ? JSON.stringify(item.extraConfig, null, 2) : '',
      hasToken: Boolean(item.token),
    });
    setFieldErrors({});
    setFormError(null);
    setTestResult(null);
    setShowToken(false);
    setModelDialogOpen(false);
    setOpen(true);
  }

  function handleProviderTypeChange(value: string) {
    const next = providerTypes.find((item) => item.value === value);
    if (!next) return;
    setForm((prev) => ({
      ...prev,
      providerType: next.value,
      apiMode: next.supportsResponses ? prev.apiMode : 'images',
      baseUrl: next.defaultBaseUrl,
      defaultModel: next.defaultModel,
    }));
    setFieldErrors((prev) => ({
      ...prev,
      providerType: '',
      apiMode: '',
      baseUrl: '',
      defaultModel: '',
    }));
  }

  function parseExtraConfig(): { ok: true; value: unknown } | { ok: false; message: string } {
    if (form.adapterType !== 'custom_http') return { ok: true, value: null };
    const text = form.extraConfigText.trim();
    if (!text) return { ok: false, message: '自定义适配器需要填写高级配置 JSON' };
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch (error) {
      return { ok: false, message: `JSON 格式错误：${(error as Error).message}` };
    }
  }

  function fillExample() {
    const example = CUSTOM_HTTP_EXAMPLES[exampleIndex];
    if (!example) return;
    setForm((prev) => ({
      ...prev,
      extraConfigText: JSON.stringify(example.config, null, 2),
    }));
    setFieldErrors((prev) => ({ ...prev, extraConfigText: '' }));
  }

  function formatExtraConfig() {
    const parsed = parseExtraConfig();
    if (!parsed.ok) {
      setFieldErrors((prev) => ({ ...prev, extraConfigText: parsed.message }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      extraConfigText: JSON.stringify(parsed.value, null, 2),
    }));
    setFieldErrors((prev) => ({ ...prev, extraConfigText: '' }));
  }

  function validateExtraConfig() {
    const parsed = parseExtraConfig();
    if (!parsed.ok) {
      setFieldErrors((prev) => ({ ...prev, extraConfigText: parsed.message }));
      return false;
    }

    const result = customHttpConfigSchema.safeParse(parsed.value);
    if (!result.success) {
      const first = result.error.issues[0];
      setFieldErrors((prev) => ({
        ...prev,
        extraConfigText: `${first?.path.join('.') ?? ''} ${first?.message ?? '配置不合法'}`.trim(),
      }));
      return false;
    }

    setFieldErrors((prev) => ({ ...prev, extraConfigText: '' }));
    toast.success('配置结构校验通过');
    return true;
  }

  function effectiveApiMode(): ApiMode {
    return activeProvider.supportsResponses ? form.apiMode : 'images';
  }

  function buildPayload() {
    const extra = parseExtraConfig();
    if (!extra.ok) {
      setFieldErrors({ extraConfigText: extra.message });
      throw new ApiError('VALIDATION_ERROR', extra.message);
    }

    return {
      id: form.id,
      name: form.name,
      baseUrl: form.baseUrl,
      ...(form.token.trim() ? { token: form.token.trim() } : {}),
      adapterType: form.adapterType,
      providerType: form.providerType,
      apiMode: effectiveApiMode(),
      defaultModel: form.defaultModel,
      timeoutSeconds: form.timeoutSeconds,
      enabled: form.enabled,
      isDefault: form.isDefault,
      extraConfig: extra.value,
    };
  }

  async function handleSave() {
    setSaving(true);
    setFieldErrors({});
    setFormError(null);
    try {
      const payload = buildPayload();
      await requestJson('/api/admin/config', { method: 'PUT', body: JSON.stringify(payload) });
      toast.success(form.id ? '配置已更新' : '配置已创建');
      setOpen(false);
      await refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        setFieldErrors(error.fields ?? {});
      } else {
        setFormError('保存失败，请稍后重试');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleTestDraft() {
    setTestingId('draft');
    setTestResult(null);
    setFormError(null);
    try {
      const payload = buildPayload();
      const data = await requestJson<{ result: TestResult }>('/api/admin/config/test', {
        method: 'POST',
        body: JSON.stringify({
          draft: {
            baseUrl: payload.baseUrl,
            adapterType: payload.adapterType,
            providerType: payload.providerType,
            apiMode: payload.apiMode,
            defaultModel: payload.defaultModel,
            timeoutSeconds: payload.timeoutSeconds,
            token: form.token.trim(),
            extraConfig: payload.extraConfig,
            existingId: form.id,
          },
        }),
      });
      setTestResult(data.result);
      setTestDraft(true);
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        setFieldErrors(error.fields ?? {});
      } else {
        setFormError('测试失败，请稍后重试');
      }
    } finally {
      setTestingId(null);
    }
  }

  async function handleTestSaved(item: ProviderConfigItem) {
    setTestingId(item.id);
    try {
      const data = await requestJson<{ result: TestResult }>('/api/admin/config/test', {
        method: 'POST',
        body: JSON.stringify({ id: item.id }),
      });
      // openEdit 会清空 testResult，必须先打开再写入测试结果。
      openEdit(item);
      setTestResult(data.result);
      setTestDraft(false);
      await refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '测试失败');
    } finally {
      setTestingId(null);
    }
  }

  async function handleSetDefault(item: ProviderConfigItem) {
    try {
      await requestJson('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify({
          id: item.id,
          name: item.name,
          baseUrl: item.baseUrl,
          adapterType: item.adapterType,
          providerType: item.providerType,
          apiMode: item.apiMode,
          defaultModel: item.defaultModel,
          timeoutSeconds: item.timeoutSeconds,
          enabled: true,
          isDefault: true,
          extraConfig: item.extraConfig,
        }),
      });
      toast.success(`已将「${item.name}」设为默认`);
      await refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '操作失败');
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    try {
      await requestJson(`/api/admin/config?id=${deleting.id}`, { method: 'DELETE' });
      toast.success('配置已删除');
      setDeleting(null);
      await refresh();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : '删除失败');
    }
  }

  function providerDisplay(item: ProviderConfigItem): string {
    const providerLabel =
      providerTypes.find((entry) => entry.value === item.providerType)?.label ??
      providerTypeMeta(item.providerType).label;
    const adapterLabel = adapters.find((entry) => entry.value === item.adapterType)?.label;
    const suffix =
      item.adapterType !== 'openai_images' && adapterLabel ? ` · ${adapterLabel}` : '';
    return `${providerLabel}${suffix}`;
  }

  function modelDisplay(item: ProviderConfigItem): string {
    return item.apiMode === 'responses' ? `${item.defaultModel} · Responses API` : item.defaultModel;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">AI 配置</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            API Key 加密保存在服务端，编辑时默认隐藏显示。
          </p>
        </div>
        <Button onClick={openCreate} className="w-full sm:w-auto">
          <Plus aria-hidden="true" />
          新增配置
        </Button>
      </div>

      {configs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center shadow-card">
          <p className="text-sm font-medium">还没有生图服务</p>
          <p className="mt-1 text-sm text-muted-foreground">添加配置后即可开始生成。</p>
          <Button className="mt-4" onClick={openCreate}>
            <Plus aria-hidden="true" />
            新增配置
          </Button>
        </div>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-card md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>名称</TableHead>
                  <TableHead>服务商 / 模型</TableHead>
                  <TableHead>Host</TableHead>
                  <TableHead>最近测试</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {configs.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{item.name}</span>
                        {item.isDefault ? <Badge variant="secondary">默认</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">{providerDisplay(item)}</div>
                      <div className="text-xs text-muted-foreground">{modelDisplay(item)}</div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{hostOf(item.baseUrl)}</TableCell>
                    <TableCell>
                      {item.lastTestStatus ? (
                        <div className="flex items-center gap-2">
                          <Badge variant={item.lastTestStatus === 'success' ? 'success' : 'destructive'}>
                            {item.lastTestStatus === 'success' ? '成功' : '失败'}
                          </Badge>
                          <span className="text-xs text-muted-foreground">{relativeTime(item.lastTestAt)}</span>
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">未测试</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant={item.enabled ? 'outline' : 'secondary'}>
                        {item.enabled ? '启用' : '停用'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => handleTestSaved(item)} disabled={testingId !== null}>
                          {testingId === item.id ? <Loader2 className="animate-spin" /> : <PlugZap />}
                          测试
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => openEdit(item)}>
                          <Pencil />
                          编辑
                        </Button>
                        {!item.isDefault && item.enabled ? (
                          <Button variant="ghost" size="sm" onClick={() => handleSetDefault(item)}>
                            <Star />
                            设为默认
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => setDeleting(item)}
                          disabled={item.isDefault}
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
            {configs.map((item) => (
              <div key={item.id} className="rounded-xl border border-border bg-card p-4 shadow-card">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{item.name}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {providerDisplay(item)} · {modelDisplay(item)}
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {item.isDefault ? <Badge variant="secondary">默认</Badge> : null}
                    <Badge variant={item.enabled ? 'outline' : 'secondary'}>
                      {item.enabled ? '启用' : '停用'}
                    </Badge>
                  </div>
                </div>
                <p className="mt-2 truncate text-xs text-muted-foreground">{hostOf(item.baseUrl)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => handleTestSaved(item)} disabled={testingId !== null}>
                    <PlugZap />
                    测试
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => openEdit(item)}>
                    <Pencil />
                    编辑
                  </Button>
                  {!item.isDefault && item.enabled ? (
                    <Button variant="outline" size="sm" onClick={() => handleSetDefault(item)}>
                      <Star />
                      设为默认
                    </Button>
                  ) : null}
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-destructive"
                    onClick={() => setDeleting(item)}
                    disabled={item.isDefault}
                  >
                    <Trash2 />
                    删除
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{form.id ? '编辑配置' : '新增配置'}</DialogTitle>
            <DialogDescription>
              填写配置名称、服务商、API URL、API Key、接口与模型 ID，保存前可先测试连通性。API Key 加密保存，默认隐藏显示。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="provider-name">配置名称</Label>
              <Input
                id="provider-name"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
                placeholder="例如：OpenAI 主账号"
                aria-invalid={Boolean(fieldErrors.name)}
              />
              {fieldErrors.name ? <p className="text-xs text-destructive">{fieldErrors.name}</p> : null}
            </div>

            <div className="space-y-1.5">
              <Label>服务商类型</Label>
              <Select value={form.providerType} onValueChange={handleProviderTypeChange}>
                <SelectTrigger aria-invalid={Boolean(fieldErrors.providerType)}>
                  <SelectValue placeholder="选择服务商" />
                </SelectTrigger>
                <SelectContent>
                  {providerTypes.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.providerType ? (
                <p className="text-xs text-destructive">{fieldErrors.providerType}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="provider-base-url">API URL</Label>
              <Input
                id="provider-base-url"
                value={form.baseUrl}
                onChange={(event) => setForm((prev) => ({ ...prev, baseUrl: event.target.value }))}
                placeholder={activeProvider.baseUrlPlaceholder}
                aria-invalid={Boolean(fieldErrors.baseUrl)}
              />
              <p className="text-xs text-muted-foreground">{activeProvider.urlHint}</p>
              {fieldErrors.baseUrl ? <p className="text-xs text-destructive">{fieldErrors.baseUrl}</p> : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="provider-token">API Key</Label>
              <div className="flex gap-2">
                <Input
                  id="provider-token"
                  type={showToken ? 'text' : 'password'}
                  value={form.token}
                  onChange={(event) => setForm((prev) => ({ ...prev, token: event.target.value }))}
                  placeholder={
                    form.hasToken ? '已配置，留空保持不变' : activeProvider.keyPlaceholder
                  }
                  autoComplete="off"
                  aria-invalid={Boolean(fieldErrors.token)}
                />
                <Button type="button" variant="outline" onClick={() => setShowToken((prev) => !prev)}>
                  {showToken ? '隐藏' : '显示'}
                </Button>
              </div>
              {fieldErrors.token ? <p className="text-xs text-destructive">{fieldErrors.token}</p> : null}
            </div>

            {activeProvider.supportsResponses ? (
              <div className="space-y-1.5">
                <Label htmlFor="provider-api-mode">API 接口</Label>
                <Select
                  value={form.apiMode}
                  onValueChange={(value) =>
                    setForm((prev) => ({ ...prev, apiMode: value as ApiMode }))
                  }
                >
                  <SelectTrigger id="provider-api-mode" aria-invalid={Boolean(fieldErrors.apiMode)}>
                    <SelectValue placeholder="选择 API 接口" />
                  </SelectTrigger>
                  <SelectContent>
                    {API_MODE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">{activeProvider.endpointDescription}</p>
                {fieldErrors.apiMode ? (
                  <p className="text-xs text-destructive">{fieldErrors.apiMode}</p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="provider-model">模型 ID</Label>
                <button
                  type="button"
                  onClick={() => setModelDialogOpen(true)}
                  className="text-xs font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                >
                  获取模型列表
                </button>
              </div>
              <Input
                id="provider-model"
                list="provider-model-suggestions"
                value={form.defaultModel}
                onChange={(event) => setForm((prev) => ({ ...prev, defaultModel: event.target.value }))}
                placeholder={activeProvider.defaultModel}
                aria-invalid={Boolean(fieldErrors.defaultModel)}
              />
              <datalist id="provider-model-suggestions">
                {(activeAdapter?.modelSuggestions ?? []).map((model) => (
                  <option key={model} value={model} />
                ))}
              </datalist>
              {fieldErrors.defaultModel ? (
                <p className="text-xs text-destructive">{fieldErrors.defaultModel}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label>适配器类型</Label>
              <Select
                value={form.adapterType}
                onValueChange={(value) =>
                  setForm((prev) => ({
                    ...prev,
                    adapterType: value as FormState['adapterType'],
                    defaultModel:
                      adapters.find((item) => item.value === value)?.recommendedModel ?? prev.defaultModel,
                    baseUrl:
                      value === 'openai_images' ? 'https://api.openai.com/v1' : prev.baseUrl,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="选择适配器" />
                </SelectTrigger>
                <SelectContent>
                  {adapters.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {activeAdapter ? (
                <p className="text-xs text-muted-foreground">{activeAdapter.description}</p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="provider-timeout">超时（秒）</Label>
                <Input
                  id="provider-timeout"
                  type="number"
                  min={10}
                  max={300}
                  value={form.timeoutSeconds}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, timeoutSeconds: Number(event.target.value) }))
                  }
                  aria-invalid={Boolean(fieldErrors.timeoutSeconds)}
                />
                {fieldErrors.timeoutSeconds ? (
                  <p className="text-xs text-destructive">{fieldErrors.timeoutSeconds}</p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <Switch
                  id="provider-enabled"
                  checked={form.enabled}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
                />
                <Label htmlFor="provider-enabled">启用</Label>
              </div>
              <div className="flex items-center gap-3">
                <Switch
                  id="provider-default"
                  checked={form.isDefault}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, isDefault: checked }))}
                />
                <Label htmlFor="provider-default">设为默认</Label>
              </div>
            </div>

            {capabilities || capabilityError ? (
              <div className="rounded-lg bg-secondary/60 p-3 text-xs text-muted-foreground">
                {capabilityError || !capabilities ? (
                  '能力未知（不影响保存）'
                ) : (
                  <div className="space-y-1">
                    <p>
                      能力：文生图 {capabilities.supportsTextToImage ? '✓' : '✗'} · 图生图{' '}
                      {capabilities.supportsImageToImage ? '✓' : '✗'} ·{' '}
                      {capabilities.executionMode === 'async' ? '异步' : '同步'}
                    </p>
                    <p>尺寸：{capabilities.sizes.map((size) => size.label).join('、') || '未知'}</p>
                    {capabilities.notes ? <p>{capabilities.notes}</p> : null}
                  </div>
                )}
              </div>
            ) : null}

            {form.adapterType === 'custom_http' ? (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={exampleIndex}
                    onChange={(event) => setExampleIndex(Number(event.target.value))}
                    className="h-9 rounded-md border border-input bg-card px-2 text-xs"
                    aria-label="选择示例配置"
                  >
                    {CUSTOM_HTTP_EXAMPLES.map((example, index) => (
                      <option key={example.name} value={index}>
                        {example.name}
                      </option>
                    ))}
                  </select>
                  <Button type="button" variant="outline" size="sm" onClick={fillExample}>
                    填入示例
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={formatExtraConfig}>
                    格式化
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={validateExtraConfig}>
                    校验
                  </Button>
                </div>
                <Label htmlFor="provider-extra">高级配置（JSON）</Label>
                <Textarea
                  id="provider-extra"
                  rows={8}
                  className="font-mono text-xs"
                  value={form.extraConfigText}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, extraConfigText: event.target.value }))
                  }
                  placeholder={'{\n  "request": { "path": "/images/generations", "template": { "prompt": "{{prompt}}" } },\n  "response": { "imagePath": "data.0.url", "encoding": "url" }\n}'}
                  aria-invalid={Boolean(fieldErrors.extraConfigText)}
                />
                {fieldErrors.extraConfigText ? (
                  <p className="text-xs text-destructive">{fieldErrors.extraConfigText}</p>
                ) : null}
              </div>
            ) : null}

            {testResult ? (
              <Alert variant={testResult.ok ? 'default' : 'destructive'}>
                <AlertDescription>
                  <p className="font-medium">
                    {testDraft ? '草稿测试' : '连接测试'}：{testResult.ok ? '连通' : '失败'}
                    {testResult.httpStatus ? `（HTTP ${testResult.httpStatus}）` : ''} ·{' '}
                    {testResult.latencyMs}ms
                  </p>
                  <p className="mt-1">{testResult.message}</p>
                </AlertDescription>
              </Alert>
            ) : null}

            {formError ? (
              <Alert variant="destructive">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button variant="secondary" onClick={handleTestDraft} disabled={testingId === 'draft'}>
              {testingId === 'draft' ? <Loader2 className="animate-spin" /> : <PlugZap />}
              测试连接
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {modelDialogOpen ? (
        <ModelListDialog
          onOpenChange={setModelDialogOpen}
          providerType={form.providerType}
          baseUrl={form.baseUrl}
          token={form.token}
          existingId={form.id}
          currentModel={form.defaultModel}
          onSelect={(model) => {
            setForm((prev) => ({ ...prev, defaultModel: model }));
            setFieldErrors((prev) => ({ ...prev, defaultModel: '' }));
          }}
        />
      ) : null}

      <AlertDialog open={Boolean(deleting)} onOpenChange={(value) => !value && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除配置「{deleting?.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              保存的 API Key 会一并删除，引用该配置的历史任务不受影响，但无法再用它发起新任务。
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