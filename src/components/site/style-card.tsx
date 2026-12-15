'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Check, ImageOff } from 'lucide-react';

import { cn } from '@/lib/utils';
import type { PublicStyle } from '@/lib/styles/service';

/**
 * 风格卡片（W12 §6）。
 * - 整张卡片是一个 button，aria-pressed 表达选中
 * - 封面加载失败显示渐变占位，不出现破图
 * - 能力不足时禁用并在右上角标注
 */
export function StyleCard({
  style,
  selected,
  disabled,
  disabledLabel,
  onToggle,
  priority,
}: {
  style: PublicStyle;
  selected: boolean;
  disabled: boolean;
  disabledLabel?: string;
  onToggle: (id: string) => void;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => !disabled && onToggle(style.id)}
      aria-pressed={selected}
      aria-disabled={disabled}
      aria-label={`${style.name}，${disabled ? (disabledLabel ?? '暂不可用') : selected ? '已选' : '未选'}`}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-xl border border-border bg-card text-left shadow-card transition-colors',
        'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none',
        selected && 'ring-2 ring-foreground ring-offset-2 ring-offset-background',
        disabled && 'cursor-not-allowed opacity-55',
      )}
    >
      <span className="relative block aspect-3/4 w-full overflow-hidden bg-secondary">
        {failed ? (
          <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-stone-200 to-stone-400 text-stone-600">
            <span className="flex flex-col items-center gap-1 text-xs">
              <ImageOff className="size-5" aria-hidden="true" />
              {style.name.slice(0, 4)}
            </span>
          </span>
        ) : (
          <Image
            src={style.coverUrl}
            alt={`${style.name} 风格示例`}
            fill
            sizes="(max-width: 400px) 45vw, (max-width: 768px) 30vw, (max-width: 1280px) 18vw, 160px"
            className="object-cover"
            onError={() => setFailed(true)}
            priority={priority}
            unoptimized
          />
        )}
      </span>

      {selected ? (
        <span className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-foreground text-background shadow-sm">
          <Check className="size-3.5" aria-hidden="true" />
        </span>
      ) : null}

      {disabled ? (
        <span className="absolute top-2 right-2 rounded-full bg-stone-900/80 px-2 py-0.5 text-[10px] font-medium text-white">
          {disabledLabel ?? '暂不可用'}
        </span>
      ) : null}

      <span className="block space-y-0.5 p-2.5">
        <span className="block truncate text-sm font-medium">{style.name}</span>
        {style.description ? (
          <span className="line-clamp-2 block text-xs leading-snug text-muted-foreground">
            {style.description}
          </span>
        ) : null}
      </span>
    </button>
  );
}