import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useDeferredValue } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { adminApi } from '@/api/admin';
import type { Tenant } from '@/api/types';
import { KycBadge, LiveBadge, StatusBadge } from '@/components/admin/badges';
import { CreateWorkspaceDialog } from '@/components/admin/CreateWorkspaceDialog';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDate } from '@/lib/format';

const ALL = 'all';

export function AdminTenantsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const status = (params.get('status') ?? undefined) as Tenant['status'] | undefined;
  const kyc = (params.get('kyc_status') ?? undefined) as Tenant['kyc_status'] | undefined;
  const deferredQ = useDeferredValue(q);

  const tenants = useQuery({
    queryKey: ['admin', 'tenants', { q: deferredQ, status, kyc }],
    queryFn: () => adminApi.tenants({ q: deferredQ || undefined, status, kyc_status: kyc }),
  });

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value && value !== ALL) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="Workspaces"
        description="Every customer workspace on the platform."
        actions={<CreateWorkspaceDialog />}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setParam('q', e.target.value)}
            placeholder="Search name or slug"
            className="pl-8"
            aria-label="Search workspaces"
          />
        </div>
        <Select value={kyc ?? ALL} onValueChange={(v) => setParam('kyc_status', v)}>
          <SelectTrigger className="w-40" aria-label="KYC status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any KYC</SelectItem>
            <SelectItem value="pending">KYC pending</SelectItem>
            <SelectItem value="approved">KYC approved</SelectItem>
            <SelectItem value="rejected">KYC rejected</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status ?? ALL} onValueChange={(v) => setParam('status', v)}>
          <SelectTrigger className="w-36" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Any status</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Workspace</TableHead>
              <TableHead>KYC</TableHead>
              <TableHead className="hidden sm:table-cell">Mode</TableHead>
              <TableHead className="hidden md:table-cell">Plan</TableHead>
              <TableHead className="hidden md:table-cell">Members</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden lg:table-cell">Joined</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tenants.isPending &&
              Array.from({ length: 3 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={7} className="pl-5">
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))}
            {tenants.data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                  No workspaces match.
                </TableCell>
              </TableRow>
            )}
            {tenants.data?.map((t) => (
              <TableRow
                key={t.id}
                className="cursor-pointer"
                onClick={() => void navigate(`/admin/tenants/${t.id}`)}
              >
                <TableCell className="pl-5">
                  <p className="font-medium">{t.name}</p>
                  <p className="font-mono text-xs text-muted-foreground">{t.slug}</p>
                </TableCell>
                <TableCell>
                  <KycBadge status={t.kyc_status} />
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <LiveBadge live={t.live_enabled} />
                </TableCell>
                <TableCell className="hidden capitalize md:table-cell">{t.plan}</TableCell>
                <TableCell className="hidden tabular-nums md:table-cell">{t.user_count}</TableCell>
                <TableCell>
                  <StatusBadge status={t.status} />
                </TableCell>
                <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                  {formatDate(t.created_at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
