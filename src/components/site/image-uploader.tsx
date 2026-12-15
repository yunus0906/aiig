'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Loader2, RotateCcw, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { UploadError, uploadImage, type UploadedImage } from '@/lib/site/upload';
import { cn } from '@/lib/utils';

/**
 * 上传组件（W13 §5）。
 * 进度必须来自 XHR；本地预览用 object URL，替换/删除时释放。
 */
export function ImageUploader({
  value,
  onChange,
  onUploadingChange,
  maxSizeMb,
  allowedMimeTypes,
  disabled,
}: {
  value: UploadedImage | null;
  onChange: (value: UploadedImage | null) => void;
  onUploadingChange: (uploading: boolean) => void;
  maxSizeMb: number;
  allowedMimeTypes: string[];
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [lastFile, setLastFile] = useState<File | null>(null);

  function releasePreview() {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setPreviewUrl(null);
  }

  function beginUpload(file: File) {
    if (disabled) return;

    if (!allowedMimeTypes.includes(file.type)) {
      setError('仅支持 JPG、PNG、WEBP 格式');
      return;
    }
    if (file.size > maxSizeMb * 1024 * 1024) {
      setError(`图片不能超过 ${maxSizeMb}MB`);
      return;
    }

    setLastFile(file);
    setError(null);
    releasePreview();

    const localUrl = URL.createObjectURL(file);
    objectUrlRef.current = localUrl;
    setPreviewUrl(localUrl);

    const controller = new AbortController();
    abortRef.current = controller;
    setUploading(true);
    onUploadingChange(true);
    setProgress(0);

    uploadImage(file, {
      signal: controller.signal,
      onProgress: setProgress,
    })
      .then((result) => {
        onChange(result);
        setError(null);
      })
      .catch((uploadError: unknown) => {
        if (uploadError instanceof UploadError && uploadError.code === 'ABORTED') return;
        setError(uploadError instanceof UploadError ? uploadError.message : '上传失败，请检查网络后重试');
      })
      .finally(() => {
        setUploading(false);
        onUploadingChange(false);
        setProgress(0);
        abortRef.current = null;
      });
  }

  function cancelUpload() {
    abortRef.current?.abort();
    releasePreview();
    setUploading(false);
    onUploadingChange(false);
    setProgress(0);
    setError(null);
  }

  function removeImage() {
    abortRef.current?.abort();
    releasePreview();
    setLastFile(null);
    onChange(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  const shownUrl = value?.previewUrl ?? previewUrl;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">上传照片</span>
        {value ? (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            重新上传
          </button>
        ) : null}
      </div>

      {shownUrl ? (
        <div className="relative overflow-hidden rounded-xl border border-border bg-secondary/50">
          <div className="relative flex max-h-[320px] min-h-[150px] items-center justify-center">
            {/* 本地预览用普通 img，避免 next/image 对 blob 处理 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={shownUrl}
              alt="已上传的参考图片"
              className="max-h-[320px] w-full object-contain"
            />
          </div>

          {!uploading && value ? (
            <button
              type="button"
              onClick={removeImage}
              aria-label="删除图片"
              className="absolute top-2 right-2 flex size-11 items-center justify-center rounded-full bg-stone-900/70 text-white transition-colors hover:bg-stone-900"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          ) : null}

          {uploading ? (
            <div className="absolute inset-x-0 bottom-0 space-y-1 bg-stone-950/60 p-3">
              <Progress value={progress} className="h-1.5" />
              <div className="flex items-center justify-between text-xs text-white">
                <span>上传中 {progress}%</span>
                <button type="button" onClick={cancelUpload} className="underline-offset-2 hover:underline">
                  取消
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragEnter={() => setDragging(true)}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const files = Array.from(event.dataTransfer.files);
            if (files.length > 1) setError('一次只能上传一张');
            const file = files[0];
            if (file) beginUpload(file);
          }}
          disabled={disabled}
          className={cn(
            'flex min-h-[150px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card px-4 py-8 text-center transition-colors',
            'hover:border-foreground/30 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            dragging && 'border-foreground bg-accent/60',
            disabled && 'cursor-not-allowed opacity-60',
          )}
        >
          <ImagePlus className="size-5 text-muted-foreground" aria-hidden="true" />
          <span className="text-sm font-medium">点击上传照片</span>
          <span className="text-xs text-muted-foreground">
            支持 JPG、PNG、WEBP，最大 {maxSizeMb}MB
          </span>
        </button>
      )}

      {uploading && !shownUrl ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          上传中 {progress}%
        </div>
      ) : null}

      {error ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-destructive">
          <span>上传失败：{error}</span>
          {lastFile ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => beginUpload(lastFile)}
            >
              <RotateCcw aria-hidden="true" />
              重试
            </Button>
          ) : null}
        </div>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) beginUpload(file);
        }}
      />
    </div>
  );
}