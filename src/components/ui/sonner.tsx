'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';

/**
 * 全局 Toast（sonner）。
 * 仅用于“已复制”“已保存”等轻量反馈；表单错误仍以 Alert 就近展示。
 */
function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="top-center"
      offset={16}
      toastOptions={{
        classNames: {
          toast:
            '!rounded-xl !border !border-border !bg-card !text-card-foreground !shadow-lg !text-sm',
          description: '!text-muted-foreground',
          actionButton: '!bg-primary !text-primary-foreground',
          cancelButton: '!bg-secondary !text-secondary-foreground',
        },
      }}
      {...props}
    />
  );
}

export { Toaster };