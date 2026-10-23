import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { z } from 'zod';
import { adminApi } from '@/api/admin';
import { Field } from '@/components/forms/Field';
import { Button } from '@/components/ui/button';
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

const schema = z.object({
  company_name: z.string().trim().min(2, 'At least 2 characters').max(200),
  owner_name: z.string().trim().min(1, 'Enter a name').max(200),
  owner_email: z.email('Enter a valid email'),
  owner_password: z.string().min(10, 'At least 10 characters').max(128),
});
type Values = z.infer<typeof schema>;

export function CreateWorkspaceDialog() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { company_name: '', owner_name: '', owner_email: '', owner_password: '' },
  });
  const create = useMutation({
    mutationFn: adminApi.createTenant,
    onSuccess: (tenant) => {
      void queryClient.invalidateQueries({ queryKey: ['admin'] });
      toast.success(`${tenant.name} created`, {
        description: `The owner signs in with workspace "${tenant.slug}".`,
      });
      form.reset();
      setOpen(false);
      void navigate(`/admin/tenants/${tenant.id}`);
    },
    onError: (error) => form.setError('root', { message: error.message }),
  });
  const errors = form.formState.errors;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> Create workspace
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Create a workspace</DialogTitle>
          <DialogDescription>
            Creates the company and its owner account. Share the password with the owner securely.
          </DialogDescription>
        </DialogHeader>
        <form
          id="create-workspace"
          className="grid gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => create.mutate(v))}
        >
          <Field
            label="Company"
            placeholder="QuickRide"
            error={errors.company_name}
            {...form.register('company_name')}
          />
          <Field label="Owner name" error={errors.owner_name} {...form.register('owner_name')} />
          <Field
            label="Owner email"
            type="email"
            error={errors.owner_email}
            {...form.register('owner_email')}
          />
          <Field
            label="Owner password"
            type="password"
            autoComplete="new-password"
            error={errors.owner_password}
            {...form.register('owner_password')}
          />
          {errors.root && <p className="text-sm text-destructive">{errors.root.message}</p>}
        </form>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button type="submit" form="create-workspace" disabled={create.isPending}>
            {create.isPending && <Loader2 className="animate-spin" />}
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
