'use client';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { PublicConfig } from '@/lib/config/public';
import type { PublicStyle } from '@/lib/styles/service';
import { detectPlatform } from '@/lib/site/platform';
import { deriveFormState, MODE_LABEL } from '@/lib/site/validation';
import type { UploadedImage } from '@/lib/site/upload';
import { initialTaskState, taskReducer } from '@/lib/site/task-machine';
import { useTaskPolling, type TaskViewPayload } from '@/hooks/use-task-polling';

import { GeneratorPanel } from './generator-panel';
import { ResultPanel } from './result-panel';
import { StyleGrid } from './style-grid';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORAGE_KEY = 'aiig:lastTask';

type SavedTask = {
  taskId: string;
  savedAt: number;
  status?: 'processing' | 'completed' | 'failed';
  params: {
    styleId: string | null;
    prompt: string;
    file: UploadedImage | null;
    // 兼容早期只保存 fileId 的记录
    fileId?: string | null;
  };
};

function readSavedTask(): SavedTask | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedTask;
    if (!parsed?.taskId || !UUID.test(parsed.taskId)) return null;
    if (Date.now() - parsed.savedAt > 24 * 60 * 60 * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveTask(task: SavedTask): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(task));
  } catch {
    // 隐私模式/配额满：仅保留 URL 恢复
  }
}

function clearTask(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

function markTaskStatus(taskId: string, status: NonNullable<SavedTask['status']>): void {
  const saved = readSavedTask();
  if (!saved || saved.taskId !== taskId) return;
  saveTask({ ...saved, status, savedAt: Date.now() });
}

export function HomeClient({ styles, config }: { styles: PublicStyle[]; config: PublicConfig }) {
  const router = useRouter();
  const [state, dispatch] = useReducer(taskReducer, initialTaskState);
  const [selectedStyleId, setSelectedStyleId] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<UploadedImage | null>(null);
  const [uploading, setUploading] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [view, setView] = useState<TaskViewPayload | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const idempotencyRef = useRef<string | null>(null);
  const restoredRef = useRef(false);

  const styleName = useMemo(
    () => styles.find((style) => style.id === selectedStyleId)?.name ?? null,
    [styles, selectedStyleId],
  );

  const formState = deriveFormState({
    styleId: selectedStyleId,
    fileId: uploaded?.fileId ?? null,
    uploading,
    prompt,
    promptMaxLength: config.limits.promptMaxLength,
    submitting,
    providerReady: config.providerReady,
    supportsImageToImage: config.capabilities.supportsImageToImage,
  });

  const { networkWarning, timedOut, resume } = useTaskPolling(state.taskId, {
    onCompleted: (payload) => {
      markTaskStatus(payload.taskId, 'completed');
      setView(payload);
      dispatch({ type: 'COMPLETED' });
    },
    onFailed: (error) => {
      if (state.taskId) markTaskStatus(state.taskId, 'failed');
      dispatch({ type: 'FAILED', code: error.code, message: error.message });
    },
    onNotFound: () => {
      dispatch({ type: 'FAILED', code: 'TASK_NOT_FOUND', message: '任务不存在或已过期' });
      window.history.replaceState(null, '', window.location.pathname);
      clearTask();
    },
    onTimeout: () => {
      setNotice('生成时间较长，请稍后刷新查看');
    },
  });

  // 已等待秒数
  useEffect(() => {
    if (state.state !== 'processing') return;
    const timer = setInterval(() => {
      if (state.startedAt) setSeconds(Math.floor((Date.now() - state.startedAt) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [state.state, state.startedAt]);

  // 首屏恢复依赖 URL 与 localStorage，只能在挂载后同步一次外部状态。
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;

    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('task');
    const validFromUrl = fromUrl && UUID.test(fromUrl) ? fromUrl : null;
    if (fromUrl && !validFromUrl) {
      // 非法任务 ID 直接清理 URL，避免刷新后反复尝试。
      window.history.replaceState(null, '', window.location.pathname);
    }
    const saved = readSavedTask();
    // W14 §6：localStorage 只自动恢复进行中的任务，已完成/失败不自动弹出
    const savedActive = saved && (saved.status ?? 'processing') === 'processing' ? saved : null;

    const taskId = validFromUrl ?? savedActive?.taskId ?? null;
    if (!taskId) return;

    if (saved && saved.taskId === taskId) {
      setSelectedStyleId(saved.params.styleId);
      setPrompt(saved.params.prompt);
      if (saved.params.file) setUploaded(saved.params.file);
      saveTask({ ...saved, savedAt: Date.now() });
    }

    dispatch({ type: 'ACCEPTED', taskId });
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const submit = useCallback(
    async (forceNewKey: boolean) => {
      if (!formState.canSubmit) {
        setNotice(formState.reason);
        return;
      }

      if (forceNewKey || !idempotencyRef.current) {
        idempotencyRef.current = crypto.randomUUID();
      }

      dispatch({ type: 'SUBMIT' });
      setSubmitting(true);
      setNotice(null);

      try {
        const response = await fetch('/api/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            styleId: selectedStyleId ?? undefined,
            prompt: prompt.trim() || undefined,
            fileId: uploaded?.fileId ?? undefined,
            idempotencyKey: idempotencyRef.current,
          }),
        });

        const payload = (await response.json().catch(() => null)) as
          | { success: true; data: { taskId: string } }
          | { success: false; error: { code: string; message: string } }
          | null;

        if (!response.ok || !payload || !payload.success) {
          const error = payload && !payload.success ? payload.error : null;
          dispatch({
            type: 'FAILED',
            code: error?.code ?? 'INTERNAL_ERROR',
            message: error?.message ?? '提交失败，请重试',
          });
          return;
        }

        dispatch({ type: 'ACCEPTED', taskId: payload.data.taskId });
        window.history.replaceState(null, '', `?task=${payload.data.taskId}`);
        saveTask({
          taskId: payload.data.taskId,
          savedAt: Date.now(),
          status: 'processing',
          params: {
            styleId: selectedStyleId,
            prompt,
            file: uploaded,
          },
        });
      } catch {
        setNotice('提交失败，请检查网络后重试');
        dispatch({ type: 'RESET' });
      } finally {
        setSubmitting(false);
      }
    },
    [formState.canSubmit, formState.reason, prompt, selectedStyleId, uploaded],
  );

  const handleGenerate = useCallback(() => {
    void submit(false);
  }, [submit]);

  const handleRegenerate = useCallback(() => {
    if (state.state === 'processing') return;
    idempotencyRef.current = null;
    dispatch({ type: 'RETRY' });
    void submit(true);
  }, [state.state, submit]);

  function handleSave() {
    if (!view) return;
    const platform = detectPlatform();

    if (platform === 'ios') {
      window.open(`/image/${view.taskId}?save=1`, '_blank');
      return;
    }

    const link = document.createElement('a');
    link.href = `/api/download/${view.taskId}`;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.success('已开始下载');
  }

  async function handleCopyLink() {
    if (!view) return;
    const url = `${window.location.origin}/image/${view.taskId}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('链接已复制');
    } catch {
      toast.error('复制失败，请手动复制地址');
    }
  }

  const stylesDisabled = !config.providerReady || !config.capabilities.supportsImageToImage;
  const disabledLabel = !config.providerReady ? '暂不可用' : '不支持参考图';

  return (
    <div className="space-y-8 pb-[calc(104px+env(safe-area-inset-bottom))] md:pb-0">
      <p aria-live="polite" className="sr-only">
        {state.state === 'processing'
          ? `正在生成，已等待 ${seconds} 秒`
          : state.state === 'completed'
            ? '生成完成'
            : state.state === 'failed'
              ? '生成失败'
              : ''}
      </p>
      <section aria-labelledby="styles-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="styles-heading" className="text-sm font-semibold">
            选择风格（可选）
          </h2>
          {selectedStyleId ? (
            <button
              type="button"
              onClick={() => setSelectedStyleId(null)}
              className="text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              取消选择
            </button>
          ) : null}
        </div>

        {stylesDisabled ? (
          <Alert variant="warning">
            <AlertDescription>
              {!config.providerReady
                ? '生图服务尚未配置，请联系管理员。'
                : '当前生图服务暂不支持参考图，可直接在下方描述画面生成。'}
            </AlertDescription>
          </Alert>
        ) : null}

        {styles.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-card p-6 text-center text-sm text-muted-foreground">
            暂无可选风格，直接在下方描述你想要的画面即可。
          </p>
        ) : (
          <StyleGrid
            styles={styles}
            selectedId={selectedStyleId}
            disabled={stylesDisabled}
            disabledLabel={disabledLabel}
            onToggle={setSelectedStyleId}
          />
        )}
      </section>

      <GeneratorPanel
        styleName={styleName}
        onClearStyle={() => setSelectedStyleId(null)}
        providerReady={config.providerReady}
        uploaded={uploaded}
        onUploadedChange={setUploaded}
        onUploadingChange={setUploading}
        prompt={prompt}
        onPromptChange={setPrompt}
        promptMaxLength={config.limits.promptMaxLength}
        maxSizeMb={config.limits.maxSizeMb}
        allowedMimeTypes={config.limits.allowedMimeTypes}
        canSubmit={formState.canSubmit}
        reason={formState.reason}
        modeLabel={formState.mode ? MODE_LABEL[formState.mode] : null}
        submitting={state.state === 'processing' || submitting}
        seconds={seconds}
        onGenerate={handleGenerate}
      />

      {notice ? (
        <Alert variant="warning">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {networkWarning ? (
        <Alert>
          <AlertDescription>网络不稳定，正在重试…</AlertDescription>
        </Alert>
      ) : null}

      {state.state === 'processing' ? (
        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm shadow-card">
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />
          <span>正在生成，已等待 {seconds}s</span>
        </div>
      ) : null}

      {state.state === 'failed' ? (
        <Alert variant="destructive">
          <AlertDescription>
            <p className="font-medium">{state.error?.message ?? '生成失败，请重试'}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {state.error?.code !== 'PROVIDER_AUTH_FAILED' &&
              state.error?.code !== 'UNSUPPORTED_CAPABILITY' &&
              state.error?.code !== 'DAILY_QUOTA_EXCEEDED' ? (
                <Button variant="outline" size="sm" onClick={handleRegenerate}>
                  <RotateCcw aria-hidden="true" />
                  重新生成
                </Button>
              ) : null}
              <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'RESET' })}>
                修改描述
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      {view ? (
        <div>
          <ResultPanel
            view={view}
            seconds={seconds}
            onRegenerate={handleRegenerate}
            onSave={handleSave}
            onCopyLink={handleCopyLink}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            链接仅本人可打开。
            <button
              type="button"
              className="ml-1 underline-offset-2 hover:underline"
              onClick={() => router.push(`/image/${view.taskId}`)}
            >
              查看原图
            </button>
          </p>
        </div>
      ) : null}

      {timedOut && state.state === 'processing' ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <AlertTriangle className="size-4" aria-hidden="true" />
          生成时间较长，请稍后刷新查看
          <Button variant="outline" size="sm" onClick={resume}>
            继续查询
          </Button>
        </div>
      ) : null}
    </div>
  );
}