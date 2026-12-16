'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ProviderType } from '@prisma/client';
import { Check, Loader2, Search } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

type ModelListDialogProps = {
  onOpenChange: (open: boolean) => void;
  providerType: ProviderType;
  baseUrl: string;
  /** 表单里新输入的 API Key；为空时后端在编辑场景复用已保存的密文 Key。 */
  token: string;
  existingId?: string;
  currentModel: string;
  onSelect: (model: string) => void;
};

type ModelsPayload = {
  models: string[];
};

function preflightMessage(baseUrl: string, token: string, existingId?: string): string | null {
  if (!baseUrl) return '请先填写 API URL';
  if (!token && !existingId) return '请先填写 API Key';
  return null;
}

export function ModelListDialog({
  onOpenChange,
  providerType,
  baseUrl,
  token,
  existingId,
  currentModel,
  onSelect,
}: ModelListDialogProps) {
  const trimmedBaseUrl = baseUrl.trim();
  const trimmedToken = token.trim();
  const preflightError = preflightMessage(trimmedBaseUrl, trimmedToken, existingId);

  const [loading, setLoading] = useState(!preflightError);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(preflightError);
  const [models, setModels] = useState<string[] | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (preflightError) return;

    let cancelled = false;
    fetch('/api/admin/config/models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerType,
        baseUrl: trimmedBaseUrl,
        ...(trimmedToken ? { apiKey: trimmedToken } : {}),
        ...(existingId ? { existingId } : {}),
      }),
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as
          | { success: true; data: ModelsPayload }
          | { success: false; error: { message: string } }
          | null;

        if (!payload) throw new Error('网络异常，请稍后重试');
        if (!payload.success) throw new Error(payload.error.message);
        return payload.data;
      })
      .then((data) => {
        if (cancelled) return;
        setModels(data.models);
        setSelected(data.models.includes(currentModel.trim()) ? currentModel.trim() : null);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : '获取模型列表失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [attempt, preflightError, providerType, trimmedBaseUrl, trimmedToken, existingId, currentModel]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!models) return [];
    return keyword ? models.filter((model) => model.toLowerCase().includes(keyword)) : models;
  }, [models, query]);

  function handleRetry() {
    setError(null);
    setModels(null);
    setSelected(null);
    setLoading(true);
    setAttempt((value) => value + 1);
  }

  function handleConfirm() {
    if (!selected) return;
    onSelect(selected);
    onOpenChange(false);
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>获取模型列表</DialogTitle>
          <DialogDescription>从服务商拉取可用模型，选择后回填到模型 ID。</DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="animate-spin" aria-hidden="true" />
            正在获取模型列表…
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertDescription>
              <p>{error}</p>
              {!preflightError ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={handleRetry}
                >
                  重试
                </Button>
              ) : null}
            </AlertDescription>
          </Alert>
        ) : models ? (
          <>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索模型"
                className="pl-9"
                aria-label="搜索模型"
              />
            </div>

            <div className="max-h-72 overflow-y-auto rounded-lg border border-border">
              {filtered.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {models.length === 0 ? '服务商未返回模型' : '没有匹配的模型'}
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {filtered.map((model) => {
                    const active = selected === model;
                    return (
                      <li key={model}>
                        <button
                          type="button"
                          onClick={() => setSelected(model)}
                          aria-pressed={active}
                          className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-xs transition-colors hover:bg-accent ${
                            active ? 'bg-accent font-medium' : ''
                          }`}
                        >
                          <span className="break-all">{model}</span>
                          {active ? <Check className="size-4 shrink-0" aria-hidden="true" /> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <DialogFooter className="items-center justify-between sm:justify-between">
              <span className="text-xs text-muted-foreground">共 {models.length} 个模型</span>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  取消
                </Button>
                <Button type="button" onClick={handleConfirm} disabled={!selected}>
                  确定
                </Button>
              </div>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}