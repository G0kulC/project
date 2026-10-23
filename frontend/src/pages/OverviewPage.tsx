import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, Circle } from 'lucide-react';
import { useTheme } from 'next-themes';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { teamApi } from '@/api/endpoints';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { BlurFade } from '@/components/ui/blur-fade';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { MagicCard } from '@/components/ui/magic-card';
import { NumberTicker } from '@/components/ui/number-ticker';
import { useSession } from '@/hooks/useAuth';
import { greeting } from '@/lib/format';
import { cn } from '@/lib/utils';

interface Stat {
  label: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}

// Real figures arrive with sessions, calls and billing (milestones 4–6).
const STATS: Stat[] = [
  { label: 'Calls today', value: 0 },
  { label: 'Connect rate', value: 0, suffix: '%' },
  { label: 'Minutes this month', value: 0 },
  { label: 'Wallet balance', value: 0, prefix: '₹', decimals: 2 },
];

function StatCard({ stat }: { stat: Stat }) {
  const { resolvedTheme } = useTheme();
  return (
    <MagicCard
      className="rounded-xl"
      gradientColor={resolvedTheme === 'dark' ? '#262626' : '#f4f4f5'}
    >
      <div className="p-5">
        <p className="text-sm text-muted-foreground">{stat.label}</p>
        <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
          {stat.prefix}
          <NumberTicker value={stat.value} decimalPlaces={stat.decimals ?? 0} />
          {stat.suffix}
        </p>
      </div>
    </MagicCard>
  );
}

function Step({
  done,
  title,
  description,
  action,
}: {
  done: boolean;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 py-3">
      <span
        className={cn(
          'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border',
          done && 'border-brand bg-brand text-brand-foreground',
        )}
      >
        {done ? (
          <Check className="size-3" strokeWidth={3} />
        ) : (
          <Circle className="size-2 fill-current text-transparent" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-sm font-medium',
            done && 'text-muted-foreground line-through decoration-muted-foreground/40',
          )}
        >
          {title}
        </p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {!done && action}
    </li>
  );
}

function StepLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex shrink-0 items-center gap-1 text-xs font-medium text-foreground underline-offset-4 hover:underline"
    >
      {children} <ArrowRight className="size-3" />
    </Link>
  );
}

export function OverviewPage() {
  const { user, tenant } = useSession();
  const team = useQuery({ queryKey: ['team'], queryFn: teamApi.list });
  const firstName = user.name.split(' ')[0] ?? user.name;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${firstName}`}
        description={`Here's what's happening in ${tenant.name}.`}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {STATS.map((stat, i) => (
          <BlurFade key={stat.label} delay={0.05 + i * 0.05}>
            <StatCard stat={stat} />
          </BlurFade>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Figures update as soon as your first masked session goes live.
      </p>

      <BlurFade delay={0.25} className="mt-8">
        <Card>
          <CardHeader>
            <CardTitle>Get set up</CardTitle>
            <CardDescription>A few steps between you and your first masked call.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              <Step done title="Create your workspace" description={`${tenant.name} is ready.`} />
              <Step
                done={user.totp_enabled}
                title="Turn on two-factor authentication"
                description="Protect your account with an authenticator app."
                action={<StepLink to="/settings">Set up</StepLink>}
              />
              <Step
                done={(team.data?.length ?? 0) > 1}
                title="Invite your team"
                description="Add developers and admins to this workspace."
                action={<StepLink to="/team">Invite</StepLink>}
              />
              <Step
                done={false}
                title="Create an API key"
                description="Use a test key to create your first masked session."
                action={<Badge variant="secondary">Soon</Badge>}
              />
              <Step
                done={tenant.kyc_status === 'approved'}
                title="Complete KYC to go live"
                description={`KYC status: ${tenant.kyc_status}. Live numbers unlock after approval.`}
                action={<Badge variant="secondary">Soon</Badge>}
              />
            </ul>
          </CardContent>
        </Card>
      </BlurFade>
    </>
  );
}
