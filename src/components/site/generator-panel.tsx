'use client';

import { Loader2, Sparkles } from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

import { ImageUploader } from './image-uploader';
import { PromptInput } from './prompt-input';
import type { UploadedImage } from '@/lib/site/upload';

/**
 * 生成面板（W13 §4/§8）。
 * 桌面左右分栏，移动端上传在上；<768px 使用固定底部操作栏。
 */
export function GeneratorPanel({
  styleName,
  onClearStyle,
  providerReady,
  uploaded,
  onUploadedChange,
  onUploadingChange,
  prompt,
  onPromptChange,
  promptMaxLength,
  maxSizeMb,
  allowedMimeTypes,
  canSubmit,
  reason,
  modeLabel,
  submitting,
  seconds,
  onGenerate,
}: {
  styleName: string | null;
  onClearStyle: () => void;
  providerReady: boolean;
  uploaded: UploadedImage | null;
  onUploadedChange: (value: UploadedImage | null) => void;
  onUploadingChange: (uploading: boolean) => void;
  prompt: string;
  onPromptChange: (value: string) => void;
  promptMaxLength: number;
  maxSizeMb: number;
  allowedMimeTypes: string[];
  canSubmit: boolean;
  reason: string | null;
  modeLabel: string | null;
  submitting: boolean;
  seconds: number;
  onGenerate: () => void;
}) {
  const disabled = !providerReady || submitting;

  return (
    <section aria-label="生成设置" className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">生成设置</h2>
        {styleName ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs">
            已选风格：{styleName}
            <button
              type="button"
              onClick={onClearStyle}
              className="text-muted-foreground underline-offset-2 hover:underline"
            >
              取消
            </button>
          </span>
        ) : null}
      </div>

      {!providerReady ? (
        <Alert variant="warning">
          <AlertDescription>生图服务尚未配置，请联系管理员。</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-5 md:grid-cols-2 md:gap-6">
        <ImageUploader
          value={uploaded}
          onChange={onUploadedChange}
          onUploadingChange={onUploadingChange}
          maxSizeMb={maxSizeMb}
          allowedMimeTypes={allowedMimeTypes}
          disabled={disabled}
        />

        <PromptInput
          value={prompt}
          onChange={onPromptChange}
          maxLength={promptMaxLength}
          styleSelected={Boolean(styleName)}
          disabled={disabled}
        />
      </div>

      {/* 桌面按钮 */}
      <div className="hidden md:block">
        <Button onClick={onGenerate} disabled={!canSubmit} size="lg" className="w-full sm:w-auto">
          {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
          {submitting ? `生成中 ${seconds}s` : modeLabel ? `生成图片 · ${modeLabel}` : '生成图片'}
        </Button>
        {reason ? <p className="mt-2 text-xs text-muted-foreground">{reason}</p> : null}
      </div>

      {/* 移动端固定操作栏 */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:hidden">
        {reason ? <p className="mb-1.5 text-center text-xs text-muted-foreground">{reason}</p> : null}
        <Button onClick={onGenerate} disabled={!canSubmit} className="h-12 w-full">
          {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
          {submitting ? `生成中 ${seconds}s` : modeLabel ? `生成图片 · ${modeLabel}` : '生成图片'}
        </Button>
      </div>
    </section>
  );
}