import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Copy, Loader2, ShieldCheck, ShieldOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { authApi, teamApi } from '@/api/endpoints';
import type { TotpSetup } from '@/api/types';
import { Field } from '@/components/forms/Field';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { useAuth, useSession } from '@/hooks/useAuth';
import { formatDate, roleAtLeast } from '@/lib/format';

function OtpInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <InputOTP
      maxLength={6}
      value={value}
      onChange={onChange}
      autoFocus
      aria-label="Authentication code"
    >
      <InputOTPGroup>
        {Array.from({ length: 6 }, (_, i) => (
          <InputOTPSlot key={i} index={i} className="size-10" />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}

function EnableTwoFactorDialog({
  setup,
  onClose,
}: {
  setup: TotpSetup | null;
  onClose: () => void;
}) {
  const { reload } = useAuth();
  const [code, setCode] = useState('');
  const enable = useMutation({
    mutationFn: authApi.totpEnable,
    onSuccess: async () => {
      await reload();
      toast.success('Two-factor authentication is on');
      setCode('');
      onClose();
    },
    onError: () => setCode(''),
  });

  return (
    <Dialog open={!!setup} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Set up two-factor authentication</DialogTitle>
          <DialogDescription>
            Scan the code with Google Authenticator, 1Password or any TOTP app, then enter the
            6-digit code it shows.
          </DialogDescription>
        </DialogHeader>
        {setup && (
          <div className="grid gap-5">
            <div className="mx-auto rounded-xl border bg-white p-3">
              <QRCodeSVG value={setup.otpauth_uri} size={168} />
            </div>
            <div className="grid gap-1.5">
              <p className="text-xs text-muted-foreground">Or enter this key manually</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs">
                  {setup.secret}
                </code>
                <Button
                  variant="outline"
                  size="icon-sm"
                  aria-label="Copy key"
                  onClick={() =>
                    void navigator.clipboard.writeText(setup.secret).then(() => toast('Key copied'))
                  }
                >
                  <Copy />
                </Button>
              </div>
            </div>
            <div className="grid justify-items-center gap-2">
              <OtpInput value={code} onChange={setCode} />
              {enable.error && <p className="text-sm text-destructive">{enable.error.message}</p>}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button
            className="w-full sm:w-auto"
            disabled={code.length < 6 || enable.isPending}
            onClick={() => enable.mutate(code)}
          >
            {enable.isPending && <Loader2 className="animate-spin" />}
            Turn on
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DisableTwoFactorDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { reload } = useAuth();
  const [code, setCode] = useState('');
  const disable = useMutation({
    mutationFn: authApi.totpDisable,
    onSuccess: async () => {
      await reload();
      toast.success('Two-factor authentication is off');
      setCode('');
      onClose();
    },
    onError: () => setCode(''),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Turn off two-factor authentication?</DialogTitle>
          <DialogDescription>Confirm with a code from your authenticator app.</DialogDescription>
        </DialogHeader>
        <div className="grid justify-items-center gap-2">
          <OtpInput value={code} onChange={setCode} />
          {disable.error && <p className="text-sm text-destructive">{disable.error.message}</p>}
        </div>
        <DialogFooter>
          <Button
            variant="destructive"
            disabled={code.length < 6 || disable.isPending}
            onClick={() => disable.mutate(code)}
          >
            Turn off
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SecurityCard() {
  const { user } = useSession();
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [disabling, setDisabling] = useState(false);
  const start = useMutation({
    mutationFn: authApi.totpSetup,
    onSuccess: setSetup,
    onError: (error) => toast.error(error.message),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Two-factor authentication</CardTitle>
        <CardDescription>Ask for a code from your phone each time you sign in.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {user.totp_enabled ? (
            <ShieldCheck className="size-5 text-brand" />
          ) : (
            <ShieldOff className="size-5 text-muted-foreground" />
          )}
          <div>
            <p className="text-sm font-medium">{user.totp_enabled ? 'On' : 'Off'}</p>
            <p className="text-xs text-muted-foreground">Authenticator app (TOTP)</p>
          </div>
        </div>
        {user.totp_enabled ? (
          <Button variant="outline" onClick={() => setDisabling(true)}>
            Turn off
          </Button>
        ) : (
          <Button onClick={() => start.mutate()} disabled={start.isPending}>
            {start.isPending && <Loader2 className="animate-spin" />}
            Set up
          </Button>
        )}
      </CardContent>
      <EnableTwoFactorDialog setup={setup} onClose={() => setSetup(null)} />
      <DisableTwoFactorDialog open={disabling} onClose={() => setDisabling(false)} />
    </Card>
  );
}

const workspaceSchema = z.object({
  name: z.string().trim().min(2, 'At least 2 characters').max(200),
});

function WorkspaceCard() {
  const { user, tenant } = useSession();
  const { reload } = useAuth();
  const canEdit = roleAtLeast(user.role, 'admin');
  const form = useForm({
    resolver: zodResolver(workspaceSchema),
    values: { name: tenant.name },
  });
  const rename = useMutation({
    mutationFn: (v: { name: string }) => teamApi.renameTenant(v.name),
    onSuccess: async () => {
      await reload();
      toast.success('Workspace updated');
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <Card>
      <form noValidate onSubmit={form.handleSubmit((v) => rename.mutate(v))}>
        <CardHeader>
          <CardTitle>Workspace</CardTitle>
          <CardDescription>Shown to your team and on invoices.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <Field
            label="Name"
            disabled={!canEdit}
            error={form.formState.errors.name}
            {...form.register('name')}
          />
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">Workspace ID</dt>
              <dd className="font-mono text-xs">{tenant.slug}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Plan</dt>
              <dd className="capitalize">{tenant.plan}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">KYC</dt>
              <dd>
                <Badge
                  variant={tenant.kyc_status === 'approved' ? 'default' : 'secondary'}
                  className="capitalize"
                >
                  {tenant.kyc_status}
                </Badge>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Created</dt>
              <dd>{formatDate(tenant.created_at)}</dd>
            </div>
          </dl>
        </CardContent>
        {canEdit && (
          <CardFooter className="mt-6 justify-end border-t pt-4">
            <Button type="submit" disabled={!form.formState.isDirty || rename.isPending}>
              {rename.isPending && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}

export function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your workspace and account security." />
      <div className="grid gap-6">
        <WorkspaceCard />
        <SecurityCard />
      </div>
    </>
  );
}
