import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Loader2, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { ApiRequestError } from '@/api/client';
import { authApi } from '@/api/endpoints';
import type { Session } from '@/api/types';
import { Field } from '@/components/forms/Field';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { useAuth } from '@/hooks/useAuth';

const schema = z.object({
  email: z.email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
  workspace: z.string().trim().optional(),
});
type Values = z.infer<typeof schema>;

export function LoginPage() {
  const { establish } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showWorkspace, setShowWorkspace] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);

  const finish = (session: Session) => {
    establish(session);
    const from = (location.state as { from?: string } | null)?.from;
    void navigate(from && from !== '/login' ? from : '/', { replace: true });
  };

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '', workspace: '' },
  });

  const login = useMutation({
    mutationFn: (v: Values) =>
      authApi.login({
        email: v.email,
        password: v.password,
        workspace: v.workspace || undefined,
      }),
    onSuccess: (result) => {
      if ('mfa_required' in result) setMfaToken(result.mfa_token);
      else finish(result);
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.code === 'workspace_required') {
        setShowWorkspace(true);
        form.setError('workspace', { message: error.message });
      }
    },
  });

  if (mfaToken) {
    return (
      <AuthLayout>
        <MfaStep mfaToken={mfaToken} onBack={() => setMfaToken(null)} onDone={finish} />
      </AuthLayout>
    );
  }

  const error = login.error instanceof ApiRequestError ? login.error : null;
  const showError = error && error.code !== 'workspace_required';

  return (
    <AuthLayout>
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h2 className="text-2xl font-semibold tracking-tight">Welcome back</h2>
          <p className="text-sm text-muted-foreground">Sign in to your workspace.</p>
        </div>

        {showError && (
          <Alert variant="destructive">
            <AlertDescription>{error.message}</AlertDescription>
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
            autoComplete="email"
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
          {showWorkspace ? (
            <Field
              label="Workspace"
              placeholder="acme-rides"
              autoComplete="organization"
              hint="The short name shown in your workspace settings."
              error={form.formState.errors.workspace}
              {...form.register('workspace')}
            />
          ) : (
            <button
              type="button"
              onClick={() => setShowWorkspace(true)}
              className="justify-self-start text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Sign in to a specific workspace
            </button>
          )}
          <Button type="submit" size="lg" className="mt-1 w-full" disabled={login.isPending}>
            {login.isPending && <Loader2 className="animate-spin" />}
            Sign in
          </Button>
        </form>

        <p className="text-center text-sm text-muted-foreground">
          New to MaskLine?{' '}
          <Link
            to="/signup"
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            Create a workspace
          </Link>
        </p>
        <p className="text-center text-xs text-muted-foreground">
          Platform admin?{' '}
          <Link
            to="/admin/login"
            className="underline-offset-4 hover:text-foreground hover:underline"
          >
            Sign in here
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}

function MfaStep({
  mfaToken,
  onBack,
  onDone,
}: {
  mfaToken: string;
  onBack: () => void;
  onDone: (session: Session) => void;
}) {
  const [code, setCode] = useState('');
  const verify = useMutation({
    mutationFn: (value: string) => authApi.loginMfa({ mfa_token: mfaToken, code: value }),
    onSuccess: onDone,
    onError: () => setCode(''),
  });

  const submit = (value: string) => {
    if (value.length === 6 && !verify.isPending) verify.mutate(value);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex size-10 items-center justify-center rounded-full bg-brand/10">
          <ShieldCheck className="size-5 text-brand" />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">Two-factor authentication</h2>
        <p className="text-sm text-muted-foreground">
          Enter the 6-digit code from your authenticator app.
        </p>
      </div>

      {verify.error && (
        <Alert variant="destructive">
          <AlertDescription>{verify.error.message}</AlertDescription>
        </Alert>
      )}

      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(code);
        }}
      >
        <InputOTP
          maxLength={6}
          value={code}
          onChange={setCode}
          onComplete={submit}
          autoFocus
          aria-label="Authentication code"
        >
          <InputOTPGroup>
            {Array.from({ length: 6 }, (_, i) => (
              <InputOTPSlot key={i} index={i} className="size-11 text-base" />
            ))}
          </InputOTPGroup>
        </InputOTP>
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={code.length < 6 || verify.isPending}
        >
          {verify.isPending && <Loader2 className="animate-spin" />}
          Verify
        </Button>
      </form>

      <Button variant="ghost" size="sm" onClick={onBack} className="text-muted-foreground">
        <ArrowLeft /> Use a different account
      </Button>
    </div>
  );
}
