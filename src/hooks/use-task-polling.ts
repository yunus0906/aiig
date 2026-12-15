'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 任务轮询（W14 §5）。
 * 首次 1s、之后 2s，30s 后 3s；页面隐藏时暂停；连续 3 次网络错误放宽到 5s；
 * 最长 10 分钟后停止，由调用方提供“继续查询”。
 */

export type TaskViewPayload = {
  taskId: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  mode: 'style' | 'text_to_image' | 'image_to_image';
  styleName: string | null;
  imageUrl: string | null;
  thumbUrl: string | null;
  width: number | null;
  height: number | null;
  error: { code: string; message: string } | null;
  createdAt: string;
  completedAt: string | null;
  durationMs: number | null;
};

const MAX_DURATION_MS = 10 * 60 * 1000;

function intervalFor(startedAt: number, errorCount: number): number {
  if (errorCount >= 3) return 5_000;
  const elapsed = Date.now() - startedAt;
  if (elapsed > 30_000) return 3_000;
  return elapsed < 2_500 ? 1_000 : 2_000;
}

export function useTaskPolling(
  taskId: string | null,
  handlers: {
    onCompleted: (view: TaskViewPayload) => void;
    onFailed: (error: { code: string; message: string }) => void;
    onNotFound: () => void;
    onTimeout: () => void;
  },
) {
  const [networkWarning, setNetworkWarning] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [, forceTick] = useState(0);
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  const [restartToken, setRestartToken] = useState(0);

  const resume = useCallback(() => {
    setTimedOut(false);
    setRestartToken((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!taskId || timedOut) return;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let errorCount = 0;
    const startedAt = Date.now();

    const schedule = (delay: number) => {
      if (cancelled) return;
      timer = setTimeout(run, delay);
    };

    async function run() {
      if (cancelled) return;
      if (document.visibilityState === 'hidden') {
        // 隐藏时暂停，恢复可见由 visibilitychange 立即拉一次
        schedule(2_000);
        return;
      }

      if (Date.now() - startedAt > MAX_DURATION_MS) {
        setTimedOut(true);
        handlersRef.current.onTimeout();
        return;
      }

      try {
        const response = await fetch(`/api/generate/${taskId}`, {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (response.status === 404) {
          handlersRef.current.onNotFound();
          return;
        }

        if (!response.ok) throw new Error(`status ${response.status}`);

        const payload = (await response.json()) as { success: boolean; data?: TaskViewPayload };
        if (!payload.success || !payload.data) throw new Error('bad payload');

        errorCount = 0;
        setNetworkWarning(false);

        if (payload.data.status === 'completed') {
          handlersRef.current.onCompleted(payload.data);
          return;
        }

        if (payload.data.status === 'failed') {
          handlersRef.current.onFailed(
            payload.data.error ?? { code: 'GENERATION_FAILED', message: '生成失败，请重试' },
          );
          return;
        }

        forceTick((value) => value + 1);
        schedule(intervalFor(startedAt, errorCount));
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return;
        errorCount += 1;
        if (errorCount >= 3) setNetworkWarning(true);
        schedule(intervalFor(startedAt, errorCount));
      }
    }

    schedule(1_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && timer) {
        clearTimeout(timer);
        schedule(0);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      controller.abort();
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [taskId, timedOut, restartToken]);

  return { networkWarning, timedOut, resume };
}