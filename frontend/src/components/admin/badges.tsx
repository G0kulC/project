import type { Tenant } from '@/api/types';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

const KYC_STYLES: Record<Tenant['kyc_status'], string> = {
  pending: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400',
  approved: 'border-brand/30 bg-brand/10 text-brand',
  rejected: 'border-destructive/30 bg-destructive/10 text-destructive',
};

export function KycBadge({ status }: { status: Tenant['kyc_status'] }) {
  return (
    <Badge variant="outline" className={cn('capitalize', KYC_STYLES[status])}>
      KYC {status}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: Tenant['status'] }) {
  return status === 'active' ? (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span className="size-1.5 rounded-full bg-brand" /> Active
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 text-sm text-destructive">
      <span className="size-1.5 rounded-full bg-destructive" /> Suspended
    </span>
  );
}

export function LiveBadge({ live }: { live: boolean }) {
  return live ? (
    <Badge className="bg-brand text-brand-foreground">Live</Badge>
  ) : (
    <Badge variant="secondary">Test only</Badge>
  );
}
