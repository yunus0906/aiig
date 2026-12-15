'use client';

import type { PublicStyle } from '@/lib/styles/service';

import { StyleCard } from './style-card';

/** 风格网格（W12 §7）：2/3/4/5/6 列，卡片不拉伸。 */
export function StyleGrid({
  styles,
  selectedId,
  disabled,
  disabledLabel,
  onToggle,
}: {
  styles: PublicStyle[];
  selectedId: string | null;
  disabled: boolean;
  disabledLabel?: string;
  onToggle: (id: string | null) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 min-[400px]:grid-cols-3 md:grid-cols-4 md:gap-4 lg:grid-cols-5 xl:grid-cols-6">
      {styles.map((style, index) => (
        <StyleCard
          key={style.id}
          style={style}
          selected={selectedId === style.id}
          disabled={disabled}
          disabledLabel={disabledLabel}
          priority={index < 6}
          onToggle={(id) => onToggle(selectedId === id ? null : id)}
        />
      ))}
    </div>
  );
}