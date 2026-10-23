import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Inbox } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Link } from 'react-router';
import { adminApi } from '@/api/admin';
import type { PlatformStats } from '@/api/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { BlurFade } from '@/components/ui/blur-fade';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { MagicCard } from '@/components/ui/magic-card';
import { NumberTicker } from '@/components/ui/number-ticker';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdmin } from '@/hooks/useAdminAuth';
import { formatDate, greeting } from '@/lib/format';
import { cn } from '@/lib/utils';

const TILES: { key: keyof PlatformStats; label: string; to?: string; accent?: boolean }[] = [
  { key: 'tenants', label: 'Workspaces', to: '/admin/tenants' },
  {
    key: 'kyc_pending',
    label: 'Awaiting KYC',
    to: '/admin/tenants?kyc_status=pending',
    accent: true,
  },
  { key: 'live_tenants', label: 'Live' },
  { key: 'suspended_tenants', label: 'Suspended', to: '/admin/tenants?status=suspended' },
  { key: 'users', label: 'Users', to: '/admin/users' },
];

export function AdminOverviewPage() {
  const admin = useAdmin();
  const { resolvedTheme } = useTheme();
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: adminApi.stats });
  const pending = useQuery({
    queryKey: ['admin', 'tenants', { kyc_status: 'pending' }],
    queryFn: () => adminApi.tenants({ kyc_status: 'pending' }),
  });

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${admin.name.split(' ')[0] ?? admin.name}`}
        description="Everything happening across MaskLine."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {TILES.map((tile, i) => {
          const body = (
            <MagicCard
              className="h-full rounded-xl"
              gradientColor={resolvedTheme === 'dark' ? '#262626' : '#f4f4f5'}
            >
              <div className="p-5">
                <p className="text-sm text-muted-foreground">{tile.label}</p>
                {stats.data ? (
                  <p
                    className={cn(
                      'mt-2 text-3xl font-semibold tracking-tight tabular-nums',
                      tile.accent &&
                        stats.data[tile.key] > 0 &&
                        'text-amber-600 dark:text-amber-400',
                    )}
                  >
                    <NumberTicker value={stats.data[tile.key]} />
                  </p>
                ) : (
                  <Skeleton className="mt-3 h-8 w-12" />
                )}
              </div>
            </MagicCard>
          );
          return (
            <BlurFade key={tile.key} delay={0.04 + i * 0.04}>
              {tile.to ? (
                <Link
                  to={tile.to}
                  className="block h-full rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  {body}
                </Link>
              ) : (
                body
              )}
            </BlurFade>
          );
        })}
      </div>

      <BlurFade delay={0.25} className="mt-8">
        <Card>
          <CardHeader>
            <CardTitle>Waiting for KYC review</CardTitle>
            <CardDescription>Approve a workspace's KYC to let it go live.</CardDescription>
          </CardHeader>
          <CardContent>
            {pending.isPending ? (
              <Skeleton className="h-20 w-full" />
            ) : pending.data?.length ? (
              <ul className="divide-y">
                {pending.data.slice(0, 8).map((t) => (
                  <li key={t.id}>
                    <Link
                      to={`/admin/tenants/${t.id}`}
                      className="flex items-center gap-3 py-3 text-sm hover:text-foreground"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{t.name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {t.slug} · {t.user_count} member{t.user_count === 1 ? '' : 's'} · joined{' '}
                          {formatDate(t.created_at)}
                        </p>
                      </div>
                      <span className="flex items-center gap-1 text-xs font-medium">
                        Review <ArrowRight className="size-3" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
                <Inbox className="size-5" />
                Nothing to review.
              </div>
            )}
          </CardContent>
        </Card>
      </BlurFade>
    </>
  );
}
