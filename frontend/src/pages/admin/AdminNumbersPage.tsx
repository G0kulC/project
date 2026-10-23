import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { adminApi } from '@/api/admin';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { formatDate } from '@/lib/format';

export function AdminNumbersPage() {
  const queryClient = useQueryClient();
  const numbers = useQuery({ queryKey: ['admin', 'numbers'], queryFn: adminApi.numbers });
  const [e164, setE164] = useState('');
  const [label, setLabel] = useState('');

  const add = useMutation({
    mutationFn: adminApi.addNumber,
    onSuccess: (n) => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'numbers'] });
      toast.success(`${n.e164} added to the pool`);
      setE164('');
      setLabel('');
    },
    onError: (error) => toast.error(error.message),
  });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      adminApi.setNumberStatus(id, active ? 'active' : 'disabled'),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['admin', 'numbers'] }),
    onError: (error) => toast.error(error.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (e164.trim()) add.mutate({ e164: e164.trim(), label: label.trim() || undefined });
  };

  return (
    <>
      <PageHeader
        title="Numbers"
        description="ExoPhones in the shared pool. Bookings are given one of the active numbers."
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Add an ExoPhone</CardTitle>
            <CardDescription>
              Point its Connect applet at the router URL first (see RUNBOOK).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form className="grid gap-4" onSubmit={submit}>
              <div className="grid gap-1.5">
                <Label htmlFor="exophone">Number</Label>
                <Input
                  id="exophone"
                  value={e164}
                  onChange={(e) => setE164(e.target.value)}
                  placeholder="+918047112233"
                  inputMode="tel"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="exophone-label">Label (optional)</Label>
                <Input
                  id="exophone-label"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Bengaluru #1"
                />
              </div>
              <Button type="submit" disabled={add.isPending || !e164.trim()}>
                {add.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
                Add to pool
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="py-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Number</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead className="hidden sm:table-cell">Added</TableHead>
                <TableHead className="pr-5 text-right">Active</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {numbers.isPending && (
                <TableRow>
                  <TableCell colSpan={4} className="pl-5">
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              )}
              {numbers.data?.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    No numbers yet. Bookings can't be created until you add one.
                  </TableCell>
                </TableRow>
              )}
              {numbers.data?.map((n) => (
                <TableRow key={n.id}>
                  <TableCell className="pl-5">
                    <p className="font-mono font-medium">{n.e164}</p>
                    {n.label && <p className="text-xs text-muted-foreground">{n.label}</p>}
                  </TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="capitalize">
                      {n.provider}
                    </Badge>
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground sm:table-cell">
                    {formatDate(n.created_at)}
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <Switch
                      checked={n.status === 'active'}
                      disabled={toggle.isPending}
                      onCheckedChange={(active) => toggle.mutate({ id: n.id, active })}
                      aria-label={`${n.e164} active`}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>
    </>
  );
}
