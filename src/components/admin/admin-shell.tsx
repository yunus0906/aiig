'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  LayoutDashboard,
  Images,
  Palette,
  Plug,
  Settings,
  LogOut,
  Menu,
  Sparkles,
  Loader2,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/admin', label: '仪表盘', icon: LayoutDashboard, exact: true },
  { href: '/admin/records', label: '生成记录', icon: Images },
  { href: '/admin/styles', label: '风格管理', icon: Palette },
  { href: '/admin/config', label: 'AI 配置', icon: Plug },
  { href: '/admin/settings', label: '系统设置', icon: Settings },
] as const;

function isActive(pathname: string, href: string, exact?: boolean): boolean {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <nav className="flex flex-col gap-1" aria-label="后台导航">
      {NAV_ITEMS.map((item) => {
        const active = isActive(pathname, item.href, 'exact' in item ? item.exact : false);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
              active
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function LogoutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function logout() {
    setPending(true);
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } finally {
      router.replace('/admin/login');
      router.refresh();
    }
  }

  return (
    <Button
      variant="ghost"
      className={cn('h-11 justify-start gap-3 px-3 text-muted-foreground', className)}
      onClick={logout}
      disabled={pending}
    >
      {pending ? (
        <Loader2 className="animate-spin" aria-hidden="true" />
      ) : (
        <LogOut aria-hidden="true" />
      )}
      退出登录
    </Button>
  );
}

export function AdminShell({
  username,
  children,
}: {
  username: string;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-dvh bg-background">
      {/* 桌面侧栏 */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-card px-3 py-5 md:flex">
        <Link href="/admin" className="mb-6 flex items-center gap-2 px-2">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Sparkles className="size-4" aria-hidden="true" />
          </span>
          <span className="text-sm leading-tight font-semibold tracking-tight">
            管理后台
            <span className="block text-xs font-normal text-muted-foreground">
              AI 图片风格生成
            </span>
          </span>
        </Link>

        <NavLinks />

        <div className="mt-auto space-y-2 border-t border-border pt-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-11 w-full justify-start gap-3 px-3">
                <span className="flex size-6 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
                  {username.slice(0, 1).toUpperCase()}
                </span>
                <span className="truncate text-sm">{username}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuLabel>当前账号</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/" target="_blank">
                  查看前台
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <LogoutButton className="w-full" />
        </div>
      </aside>

      {/* 移动端顶栏 */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-card px-3 md:hidden">
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="打开菜单">
              <Menu aria-hidden="true" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[85%] max-w-xs">
            <SheetTitle className="px-2 pt-2 text-sm">管理后台</SheetTitle>
            <div className="mt-4 px-1">
              <NavLinks onNavigate={() => setMobileOpen(false)} />
            </div>
            <div className="mt-auto border-t border-border pt-3">
              <LogoutButton className="w-full" />
            </div>
          </SheetContent>
        </Sheet>

        <span className="text-sm font-semibold">AI 图片风格生成</span>

        <span className="flex size-8 items-center justify-center rounded-full bg-secondary text-xs font-semibold">
          {username.slice(0, 1).toUpperCase()}
        </span>
      </header>

      <main className="md:pl-60">
        <div className="mx-auto w-full max-w-[1200px] px-4 py-6 md:px-8 md:py-8">{children}</div>
      </main>
    </div>
  );
}