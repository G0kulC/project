import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Trash2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { teamApi } from '@/api/endpoints';
import type { Role, User } from '@/api/types';
import { Field } from '@/components/forms/Field';
import { PageHeader } from '@/components/layout/PageHeader';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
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
import { useSession } from '@/hooks/useAuth';
import { ROLE_LABELS, formatDateTime, initials, roleAtLeast } from '@/lib/format';

const ROLES: Role[] = ['owner', 'admin', 'developer', 'viewer'];
const ROLE_HINTS: Record<Role, string> = {
  owner: 'Full control, including billing and owners',
  admin: 'Manage team, keys, webhooks and settings',
  developer: 'Use API keys, sessions and logs',
  viewer: 'Read-only access',
};

function RoleSelect({
  value,
  onChange,
  allowOwner,
  disabled,
  id,
}: {
  value: Role;
  onChange: (role: Role) => void;
  allowOwner: boolean;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Role)} disabled={disabled}>
      <SelectTrigger id={id} className="w-36" aria-label="Role">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ROLES.filter((r) => allowOwner || r !== 'owner').map((r) => (
          <SelectItem key={r} value={r}>
            {ROLE_LABELS[r]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const addSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(200),
  email: z.email('Enter a valid email'),
  role: z.enum(['owner', 'admin', 'developer', 'viewer']),
  password: z.string().min(10, 'At least 10 characters').max(128),
});
type AddValues = z.infer<typeof addSchema>;

function AddMemberDialog({ allowOwner }: { allowOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const form = useForm<AddValues>({
    resolver: zodResolver(addSchema),
    defaultValues: { name: '', email: '', role: 'developer', password: '' },
  });
  const add = useMutation({
    mutationFn: teamApi.add,
    onSuccess: (member) => {
      void queryClient.invalidateQueries({ queryKey: ['team'] });
      toast.success(`${member.name} was added`, {
        description: 'Share their temporary password with them securely.',
      });
      form.reset();
      setOpen(false);
    },
    onError: (error) => form.setError('root', { message: error.message }),
  });
  const errors = form.formState.errors;
  const selectedRole = useWatch({ control: form.control, name: 'role' });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <UserPlus /> Add member
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a team member</DialogTitle>
          <DialogDescription>
            They sign in with this email and the temporary password you set.
          </DialogDescription>
        </DialogHeader>
        <form
          id="add-member"
          className="grid gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => add.mutate(v))}
        >
          <Field label="Name" error={errors.name} {...form.register('name')} />
          <Field label="Email" type="email" error={errors.email} {...form.register('email')} />
          <div className="grid gap-1.5">
            <Label htmlFor="add-member-role">Role</Label>
            <Controller
              control={form.control}
              name="role"
              render={({ field }) => (
                <RoleSelect
                  id="add-member-role"
                  value={field.value}
                  onChange={field.onChange}
                  allowOwner={allowOwner}
                />
              )}
            />
            <p className="text-xs text-muted-foreground">{ROLE_HINTS[selectedRole]}</p>
          </div>
          <Field
            label="Temporary password"
            type="password"
            autoComplete="new-password"
            error={errors.password}
            {...form.register('password')}
          />
          {errors.root && <p className="text-sm text-destructive">{errors.root.message}</p>}
        </form>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button type="submit" form="add-member" disabled={add.isPending}>
            {add.isPending && <Loader2 className="animate-spin" />}
            Add member
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RemoveMemberButton({ member }: { member: User }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => teamApi.remove(member.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['team'] });
      toast.success(`${member.name} was removed`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Remove ${member.name}`}>
          <Trash2 />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Remove {member.name}?</DialogTitle>
          <DialogDescription>
            They lose access immediately and are signed out everywhere.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TeamPage() {
  const { user: me } = useSession();
  const queryClient = useQueryClient();
  const team = useQuery({ queryKey: ['team'], queryFn: teamApi.list });
  const canManage = roleAtLeast(me.role, 'admin');
  const isOwner = me.role === 'owner';

  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => teamApi.changeRole(id, role),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['team'] }),
    onError: (error) => toast.error(error.message),
  });

  return (
    <>
      <PageHeader
        title="Team"
        description="People who can access this workspace."
        actions={canManage && <AddMemberDialog allowOwner={isOwner} />}
      />
      <Card className="py-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-5">Member</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="hidden sm:table-cell">2FA</TableHead>
              <TableHead className="hidden md:table-cell">Last sign-in</TableHead>
              <TableHead className="w-12" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {team.isPending &&
              Array.from({ length: 2 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={5} className="pl-5">
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))}
            {team.data?.map((member) => {
              const isMe = member.id === me.id;
              const editable = canManage && !isMe && (isOwner || member.role !== 'owner');
              return (
                <TableRow key={member.id}>
                  <TableCell className="pl-5">
                    <div className="flex items-center gap-3">
                      <Avatar className="size-8">
                        <AvatarFallback className="text-xs">{initials(member.name)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {member.name}
                          {isMe && (
                            <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>
                          )}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {editable ? (
                      <RoleSelect
                        value={member.role}
                        allowOwner={isOwner}
                        disabled={changeRole.isPending}
                        onChange={(role) => changeRole.mutate({ id: member.id, role })}
                      />
                    ) : (
                      <Badge variant={member.role === 'owner' ? 'default' : 'secondary'}>
                        {ROLE_LABELS[member.role]}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-sm sm:table-cell">
                    {member.totp_enabled ? (
                      <span className="text-brand">On</span>
                    ) : (
                      <span className="text-muted-foreground">Off</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                    {formatDateTime(member.last_login_at)}
                  </TableCell>
                  <TableCell className="pr-3 text-right">
                    {editable && <RemoveMemberButton member={member} />}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </>
  );
}
