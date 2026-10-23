import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { Link } from 'react-router';
import { adminApi } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ROLE_LABELS, formatDateTime } from '@/lib/format';

export function AdminUsersPage() {
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);
  const users = useQuery({
    queryKey: ['admin', 'users', deferredQ],
    queryFn: () => adminApi.users(deferredQ || undefined),
  });

  return (
    <>
      <PageHeader title="Users" description="Everyone with access to a workspace (latest 200)." />
      <div className="relative mb-4 w-full sm:w-72">
        <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or email"
          className="pl-8"
          aria-label="Search users"
        />
      </div>
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">User</TableHead>
              <TableHead>Workspace</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="hidden sm:table-cell">2FA</TableHead>
              <TableHead className="hidden md:table-cell">Last sign-in</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.isPending && (
              <TableRow>
                <TableCell colSpan={5} className="pl-5">
                  <Skeleton className="h-8 w-full" />
                </TableCell>
              </TableRow>
            )}
            {users.data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                  No users match.
                </TableCell>
              </TableRow>
            )}
            {users.data?.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="pl-5">
                  <p className="font-medium">{u.name}</p>
                  <p className="text-xs text-muted-foreground">{u.email}</p>
                </TableCell>
                <TableCell>
                  <Link to={`/admin/tenants/${u.tenant_id}`} className="text-sm hover:underline">
                    {u.tenant_name}
                  </Link>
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
