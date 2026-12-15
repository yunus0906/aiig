'use client';

import { useRef } from 'react';

import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

/** Prompt 输入（W13 §6）。不预填示例，示例只做 placeholder。 */
export function PromptInput({
  value,
  onChange,
  maxLength,
  styleSelected,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  styleSelected: boolean;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const nearLimit = value.length >= maxLength * 0.9;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label htmlFor="prompt" className="text-sm font-medium">
          描述你想要的画面
        </label>
        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange('');
              ref.current?.focus();
            }}
            className="text-xs text-muted-foreground underline-offset-2 hover:underline"
          >
            清空
          </button>
        ) : null}
      </div>

      <Textarea
        id="prompt"
        ref={ref}
        value={value}
        onChange={(event) => onChange(event.target.value.slice(0, maxLength))}
        maxLength={maxLength}
        rows={4}
        disabled={disabled}
        placeholder="例如：把背景换成海边日落，保留人物服装细节"
        className="min-h-28 field-sizing-content max-h-64 resize-none text-base"
      />

      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">
          {styleSelected ? '已选风格时可留空，将只使用风格 Prompt。' : '不选风格时，描述为必填。'}
        </span>
        <span className={cn('tabular-nums', nearLimit ? 'text-amber-600' : 'text-muted-foreground')}>
          {value.length}/{maxLength}
        </span>
      </div>
    </div>
  );
}