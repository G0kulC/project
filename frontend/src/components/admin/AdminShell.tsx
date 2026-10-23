import {
  Building2,
  Hash,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldHalf,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router';
import { LogoMark } from '@/components/brand/Logo';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAdmin, useAdminAuth } from '@/hooks/useAdminAuth';
import { APP_NAME } from '@/lib/config';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';

const NAV: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard },
  { to: '/admin/tenants', label: 'Workspaces', icon: Building2 },
  { to: '/admin/numbers', label: 'Numbers', icon: Hash },
  { to: '/admin/users', label: 'Users', icon: Users },
];

function NavLinks() {
  return (
    <nav className="grid gap-0.5">
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/admin'}
          className={({ isActive }) =>
            cn(
              'flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-100',
              isActive && 'bg-white/10 font-medium text-zinc-100',
            )
          }
        >
          <Icon className="size-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

function AdminMenu() {
  const admin = useAdmin();
  const { signOut } = useAdminAuth();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Admin menu">
          <Avatar className="size-7">
            <AvatarFallback className="text-[11px]">{initials(admin.name)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{admin.name}</p>
          <p className="truncate text-xs text-muted-foreground">{admin.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AdminShell() {
  return (
    <div className="flex min-h-svh bg-background">
      <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col bg-zinc-950 px-3 py-4 text-zinc-100 md:flex">
        <div className="flex items-center gap-2 px-2 font-semibold tracking-tight">
          <LogoMark className="[&_circle]:fill-zinc-950 [&_rect]:fill-zinc-100" />
          {APP_NAME}
        </div>
        <div className="mx-2 mb-6 mt-3 inline-flex w-fit items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
          <ShieldHalf className="size-3" /> Platform admin
        </div>
        <NavLinks />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur md:px-8">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                aria-label="Open navigation"
              >
                <Menu />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56 bg-zinc-950 p-2">
              <NavLinks />
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="text-sm font-medium md:hidden">Platform admin</span>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <AdminMenu />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 md:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
