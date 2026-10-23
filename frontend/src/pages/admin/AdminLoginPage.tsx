import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Loader2, ShieldHalf } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { adminApi } from '@/api/admin';
import { Field } from '@/components/forms/Field';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AnimatedGridPattern } from '@/components/ui/animated-grid-pattern';
import { BlurFade } from '@/components/ui/blur-fade';
import { BorderBeam } from '@/components/ui/border-beam';
import { Button } from '@/components/ui/button';
import { useAdminAuth } from '@/hooks/useAdminAuth';
import { APP_NAME } from '@/lib/config';

const schema = z.object({
  email: z.email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});
type Values = z.infer<typeof schema>;

export function AdminLoginPage() {
  const { establish } = useAdminAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });
  const login = useMutation({
    mutationFn: adminApi.login,
    onSuccess: (session) => {
      establish(session);
      const from = (location.state as { from?: string } | null)?.from;
      void navigate(from?.startsWith('/admin') ? from : '/admin', { replace: true });
    },
  });

  return (
    <div className="relative flex min-h-svh items-center justify-center overflow-hidden bg-zinc-950 px-4">
      <AnimatedGridPattern
        numSquares={24}
        maxOpacity={0.1}
        duration={4}
        className="text-zinc-600 [mask-image:radial-gradient(420px_circle_at_center,white,transparent)]"
      />
      <BlurFade className="relative w-full max-w-sm">
        <div className="relative overflow-hidden rounded-2xl border bg-background p-7 shadow-2xl">
          <div className="mb-6 space-y-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-amber-400/10">
              <ShieldHalf className="size-5 text-amber-500" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">{APP_NAME} platform admin</h1>
              <p className="text-sm text-muted-foreground">Restricted to MaskLine operators.</p>
            </div>
          </div>

          {login.error && (
            <Alert variant="destructive" className="mb-4">
              <AlertDescription>{login.error.message}</AlertDescription>
            </Alert>
          )}

          <form
            className="grid gap-4"
            noValidate
            onSubmit={form.handleSubmit((v) => login.mutate(v))}
          >
            <Field
              label="Email"
              type="email"
              autoComplete="username"
              autoFocus
              error={form.formState.errors.email}
              {...form.register('email')}
            />
            <Field
              label="Password"
              type="password"
              autoComplete="current-password"
              error={form.formState.errors.password}
              {...form.register('password')}
            />
            <Button type="submit" size="lg" className="mt-1 w-full" disabled={login.isPending}>
              {login.isPending && <Loader2 className="animate-spin" />}
              Sign in
            </Button>
          </form>
          <BorderBeam size={90} duration={10} colorFrom="#f59e0b" colorTo="transparent" />
        </div>
      </BlurFade>
    </div>
  );
}
