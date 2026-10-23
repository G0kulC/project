import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { ApiRequestError } from '@/api/client';
import { authApi } from '@/api/endpoints';
import { Field } from '@/components/forms/Field';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ShimmerButton } from '@/components/ui/shimmer-button';
import { useAuth } from '@/hooks/useAuth';

const schema = z.object({
  company_name: z.string().trim().min(2, 'At least 2 characters').max(200),
  name: z.string().trim().min(1, 'Enter your name').max(200),
  email: z.email('Enter a valid work email'),
  password: z.string().min(10, 'At least 10 characters').max(128),
});
type Values = z.infer<typeof schema>;

export function SignupPage() {
  const { establish } = useAuth();
  const navigate = useNavigate();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { company_name: '', name: '', email: '', password: '' },
  });
  const errors = form.formState.errors;

  const signup = useMutation({
    mutationFn: authApi.signup,
    onSuccess: (session) => {
      establish(session);
      void navigate('/', { replace: true });
    },
  });

  return (
    <AuthLayout>
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-semibold tracking-tight">Create your workspace</h2>
          <p className="text-sm text-muted-foreground">
            Start in test mode for free. Go live after KYC.
          </p>
        </div>

        {signup.error instanceof ApiRequestError && (
          <Alert variant="destructive">
            <AlertDescription>{signup.error.message}</AlertDescription>
          </Alert>
        )}

        <form
          className="grid gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => signup.mutate(v))}
        >
          <Field
            label="Company"
            placeholder="Acme Rides"
            autoComplete="organization"
            autoFocus
            error={errors.company_name}
            {...form.register('company_name')}
          />
          <Field
            label="Your name"
            autoComplete="name"
            error={errors.name}
            {...form.register('name')}
          />
          <Field
            label="Work email"
            type="email"
            autoComplete="email"
            error={errors.email}
            {...form.register('email')}
          />
          <Field
            label="Password"
            type="password"
            autoComplete="new-password"
            hint="At least 10 characters."
            error={errors.password}
            {...form.register('password')}
          />
          <ShimmerButton
            type="submit"
            disabled={signup.isPending}
            background="var(--foreground)"
            shimmerColor="var(--brand)"
            borderRadius="10px"
            className="mt-1 h-10 w-full gap-2 text-sm font-medium text-background disabled:opacity-60"
          >
            {signup.isPending && <Loader2 className="size-4 animate-spin" />}
            Create workspace
          </ShimmerButton>
        </form>

        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{' '}
          <Link
            to="/login"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
