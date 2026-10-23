import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import { adminApi, PLANS } from '@/api/admin';
import type { AuditEntry, TenantAdmin, TenantPatch } from '@/api/types';
import { KycBadge, LiveBadge, StatusBadge } from '@/components/admin/badges';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ROLE_LABELS, formatDate, formatDateTime } from '@/lib/format';

const FIELD_LABELS: Record<string, string> = {
  kyc_status: 'KYC',
  live_enabled: 'Live mode',
  status: 'Status',
  plan: 'Plan',
};

function describeChange(entry: AuditEntry): string {
  const changes = entry.details.changes ?? {};
  return Object.entries(changes)
    .map(([field, { from, to }]) => {
      const label = FIELD_LABELS[field] ?? field;
      const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v));
      return `${label}: ${show(from)} → ${show(to)}`;
    })
    .join(', ');
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4">
      <p className="text-sm font-medium">{label}</p>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}

function Controls({ tenant }: { tenant: TenantAdmin }) {
  const queryClient = useQueryClient();
  const [confirmSuspend, setConfirmSuspend] = useState(false);
  const update = useMutation({
    mutationFn: (patch: TenantPatch) => adminApi.updateTenant(tenant.id, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      toast.success('Workspace updated');
      setConfirmSuspend(false);
    },
    onError: (error) => toast.error(error.message),
  });
  const busy = update.isPending;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Controls</CardTitle>
        <CardDescription>Every change is recorded in the audit log below.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y">
        <Row label="KYC review">
          <KycBadge status={tenant.kyc_status} />
          {tenant.kyc_status !== 'approved' && (
            <Button
              size="sm"
              disabled={busy}
              onClick={() => update.mutate({ kyc_status: 'approved' })}
            >
              <Check /> Approve
            </Button>
          )}
          {tenant.kyc_status !== 'rejected' && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => update.mutate({ kyc_status: 'rejected' })}
            >
              <X /> Reject
            </Button>
          )}
        </Row>
        <Row label="Live mode">
          <span className="text-xs text-muted-foreground">
            {tenant.kyc_status === 'approved' ? 'Real numbers and billing' : 'Needs approved KYC'}
          </span>
          <Switch
            checked={tenant.live_enabled}
            disabled={busy || tenant.kyc_status !== 'approved'}
            onCheckedChange={(live) => update.mutate({ live_enabled: live })}
            aria-label="Live mode"
          />
        </Row>
        <Row label="Plan">
          <Select
            value={tenant.plan}
            onValueChange={(plan) => update.mutate({ plan })}
            disabled={busy}
          >
            <SelectTrigger className="w-36 capitalize" aria-label="Plan">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PLANS.map((p) => (
                <SelectItem key={p} value={p} className="capitalize">
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Access">
          <StatusBadge status={tenant.status} />
          {tenant.status === 'active' ? (
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => setConfirmSuspend(true)}
            >
              Suspend
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => update.mutate({ status: 'active' })}
            >
              Reactivate
            </Button>
          )}
        </Row>
      </CardContent>

      <Dialog open={confirmSuspend} onOpenChange={setConfirmSuspend}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Suspend {tenant.name}?</DialogTitle>
            <DialogDescription>
              Its {tenant.user_count} member{tenant.user_count === 1 ? '' : 's'} lose dashboard
              access immediately. You can reactivate it at any time.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Cancel</Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => update.mutate({ status: 'suspended' })}
            >
              {busy && <Loader2 className="animate-spin" />}
              Suspend
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function AdminTenantDetailPage() {
  const { tenantId = '' } = useParams();
  const detail = useQuery({
    queryKey: ['admin', 'tenant', tenantId],
    queryFn: () => adminApi.tenant(tenantId),
  });

  const back = (
    <Link
      to="/admin/tenants"
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" /> Workspaces
    </Link>
  );

  if (detail.isPending) {
    return (
      <>
        {back}
        <Skeleton className="h-10 w-64" />
        <Skeleton className="mt-8 h-72 w-full" />
      </>
    );
  }
  if (detail.isError) {
    return (
      <>
        {back}
        <p className="text-sm text-destructive">{detail.error.message}</p>
      </>
    );
  }

  const { tenant, users, audit } = detail.data;
  return (
    <>
      {back}
      <PageHeader
        title={tenant.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono">{tenant.slug}</span>
            <span>· joined {formatDate(tenant.created_at)}</span>
            <LiveBadge live={tenant.live_enabled} />
          </span>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Controls tenant={tenant} />

        <Card>
          <CardHeader>
            <CardTitle>History</CardTitle>
            <CardDescription>Admin changes to this workspace, newest first.</CardDescription>
          </CardHeader>
          <CardContent>
            {audit.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No changes yet.</p>
            ) : (
              <ol className="relative space-y-4 border-l pl-4">
                {audit.map((entry) => (
                  <li key={entry.id} className="relative">
                    <span className="absolute top-1.5 -left-[21px] size-2 rounded-full bg-border" />
                    <p className="text-sm">{describeChange(entry)}</p>
                    <p className="text-xs text-muted-foreground">
                      {entry.details.admin_email ?? entry.actor_type} ·{' '}
                      {formatDateTime(entry.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6 py-0">
        <CardHeader className="pt-6">
          <CardTitle>Members</CardTitle>
        </CardHeader>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Member</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="hidden sm:table-cell">2FA</TableHead>
              <TableHead className="hidden md:table-cell">Last sign-in</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="pl-5">
                  <p className="font-medium">{u.name}</p>
                  <p className="text-xs text-muted-foreground">{u.email}</p>
                </TableCell>
                <TableCell>
                  <Badge variant={u.role === 'owner' ? 'default' : 'secondary'}>
                    {ROLE_LABELS[u.role]}
                  </Badge>
                </TableCell>
                <TableCell className="hidden text-sm sm:table-cell">
                  {u.totp_enabled ? 'On' : <span className="text-muted-foreground">Off</span>}
                </TableCell>
                <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                  {formatDateTime(u.last_login_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
