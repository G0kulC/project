import {
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PhoneCall,
  Settings,
  Sun,
  Users,
  Webhook,
  Hash,
  MessagesSquare,
  type LucideIcon,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { Logo } from '@/components/brand/Logo';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth, useSession } from '@/hooks/useAuth';
import { useMode } from '@/hooks/useMode';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  soon?: boolean;
}

const NAV: { heading?: string; items: NavItem[] }[] = [
  { items: [{ to: '/', label: 'Overview', icon: LayoutDashboard }] },
  {
    heading: 'Calls',
    items: [
      { to: '/sessions', label: 'Sessions', icon: MessagesSquare, soon: true },
      { to: '/calls', label: 'Call logs', icon: PhoneCall, soon: true },
      { to: '/numbers', label: 'Numbers', icon: Hash, soon: true },
    ],
  },
  {
    heading: 'Developers',
    items: [
      { to: '/api-keys', label: 'API keys', icon: KeyRound, soon: true },
      { to: '/webhooks', label: 'Webhooks', icon: Webhook, soon: true },
    ],
  },
  {
    heading: 'Account',
    items: [
      { to: '/billing', label: 'Billing', icon: CreditCard, soon: true },
      { to: '/team', label: 'Team', icon: Users },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="grid gap-5">
      {NAV.map((section, i) => (
        <div key={section.heading ?? i} className="grid gap-0.5">
          {section.heading && (
            <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground/70">
              {section.heading}
            </p>
          )}
          {section.items.map(({ to, label, icon: Icon, soon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
                  isActive && 'bg-muted font-medium text-foreground',
                )
              }
            >
              <Icon className="size-4" />
              <span className="flex-1">{label}</span>
              {soon && (
                <span className="text-[10px] font-medium text-muted-foreground/60">Soon</span>
              )}
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

function ModeSwitch({ liveEnabled }: { liveEnabled: boolean }) {
  const { mode, setMode } = useMode(liveEnabled);
  const control = (
    <label className="flex items-center gap-2 text-sm">
      <span className={cn('text-muted-foreground', mode === 'live' && 'text-foreground')}>
        Live
      </span>
      <Switch
        checked={mode === 'live'}
        disabled={!liveEnabled}
        onCheckedChange={(live) => setMode(live ? 'live' : 'test')}
        aria-label="Live mode"
      />
    </label>
  );
  if (liveEnabled) return control;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span>{control}</span>
      </TooltipTrigger>
      <TooltipContent>Live mode unlocks once your KYC is approved.</TooltipContent>
    </Tooltip>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}

function UserMenu() {
  const { user } = useSession();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account menu">
          <Avatar className="size-7">
            <AvatarFallback className="text-[11px]">{initials(user.name)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{user.name}</p>
          <p className="truncate text-xs text-muted-foreground">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigate('/settings')}>
          <Settings /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MobileNav() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation">
          <Menu />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60 p-2">
        <NavLinks />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell() {
  const { tenant } = useSession();
  const { mode } = useMode(tenant.live_enabled);

  return (
    <div className="min-h-svh bg-background">
      {mode === 'test' && (
        <div className="sticky top-0 z-30 flex h-7 items-center justify-center gap-2 bg-amber-400 text-xs font-medium text-amber-950">
          <span className="rounded-sm bg-amber-950/10 px-1.5 py-px font-semibold tracking-wider">
            TEST MODE
          </span>
          Calls use the sandbox provider. No real numbers are dialled or billed.
        </div>
      )}
      <div className="flex">
        <aside
          className={cn(
            'sticky hidden h-svh w-60 shrink-0 flex-col border-r bg-sidebar/40 px-3 py-4 md:flex',
            mode === 'test' ? 'top-7 h-[calc(100svh-1.75rem)]' : 'top-0',
          )}
        >
          <div className="px-2 pb-5">
            <Logo />
          </div>
          <div className="mb-5 rounded-lg border bg-background px-3 py-2">
            <p className="truncate text-sm font-medium">{tenant.name}</p>
            <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
              {tenant.slug}
              <Badge variant="outline" className="h-4 px-1 text-[10px] capitalize">
                {tenant.plan}
              </Badge>
            </p>
          </div>
          <div className="flex-1 overflow-y-auto">
            <NavLinks />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header
            className={cn(
              'sticky z-20 flex h-14 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur md:px-8',
              mode === 'test' ? 'top-7' : 'top-0',
            )}
          >
            <MobileNav />
            <span className="truncate text-sm font-medium md:hidden">{tenant.name}</span>
            <div className="ml-auto flex items-center gap-1 sm:gap-3">
              <ModeSwitch liveEnabled={tenant.live_enabled} />
              <ThemeToggle />
              <UserMenu />
            </div>
          </header>
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 md:px-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
