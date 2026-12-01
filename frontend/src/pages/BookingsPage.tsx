import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Loader2,
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { bookingsApi } from '@/api/endpoints';
import type { Booking, BookingRole, SimulatedCall } from '@/api/types';
import { Field } from '@/components/forms/Field';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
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
  DialogTrigger,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useSession } from '@/hooks/useAuth';
import { formatDateTime, roleAtLeast } from '@/lib/format';
import { cn } from '@/lib/utils';

const phone = z
  .string()
  .trim()
  .regex(/^(\+91|0)?[6-9]\d{9}$/, 'Indian mobile, e.g. +919812345678');

const schema = z.object({
  customer_phone: phone,
  driver_phone: phone,
  booking_ref: z.string().trim().max(64).optional(),
});
type Values = z.infer<typeof schema>;

/** "+918047112233" -> "+91 80471 12233" for reading at a glance. */
const pretty = (e164: string) =>
  e164.startsWith('+91') ? `+91 ${e164.slice(3, 8)} ${e164.slice(8)}` : e164;

function NewBookingCard() {
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { customer_phone: '', driver_phone: '', booking_ref: '' },
  });
  const create = useMutation({
    mutationFn: (v: Values) =>
      bookingsApi.create({
        customer_phone: v.customer_phone,
        driver_phone: v.driver_phone,
        booking_ref: v.booking_ref || undefined,
        ttl_minutes: 120,
      }),
    onSuccess: (booking) => {
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      toast.success(`Masked number ${pretty(booking.masked_number)} assigned`);
      form.reset();
    },
  });
  const errors = form.formState.errors;

  return (
    <Card>
      <CardHeader>
        <CardTitle>New booking</CardTitle>
        <CardDescription>
          Both people get one masked number. Neither sees the other's real number.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={form.handleSubmit((v) => create.mutate(v))}
        >
          <Field
            label="Customer phone"
            placeholder="+919812345678"
            inputMode="tel"
            error={errors.customer_phone}
            {...form.register('customer_phone')}
          />
          <Field
            label="Driver phone"
            placeholder="+919898765432"
            inputMode="tel"
            error={errors.driver_phone}
            {...form.register('driver_phone')}
          />
          <Field
            label="Booking reference (optional)"
            placeholder="TRIP-8812"
            error={errors.booking_ref}
            {...form.register('booking_ref')}
          />
          {create.error && (
            <Alert variant="destructive">
              <AlertDescription>{create.error.message}</AlertDescription>
            </Alert>
          )}
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
            Create booking
          </Button>
          <p className="text-xs text-muted-foreground">Valid for 2 hours.</p>
        </form>
      </CardContent>
    </Card>
  );
}

const STATUS_STYLE: Record<Booking['status'], string> = {
  active: 'bg-brand/10 text-brand border-brand/30',
  closed: '',
  expired: 'text-muted-foreground',
};

function DeleteBookingButton({ booking }: { booking: Booking }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => bookingsApi.remove(booking.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      toast.success('Booking deleted');
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Delete booking ${booking.id}`}>
          <Trash2 />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Delete this booking?</DialogTitle>
          <DialogDescription>
            {booking.status === 'active'
              ? 'Calls through the masked number stop connecting immediately. '
              : ''}
            This can't be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
          <Button variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BookingRow({ booking, canWrite }: { booking: Booking; canWrite: boolean }) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<SimulatedCall | null>(null);
  const simulate = useMutation({
    mutationFn: (role: BookingRole) => bookingsApi.simulateCall(booking.id, role),
    onSuccess: setResult,
    onError: (error) => toast.error(error.message),
  });
  const realCall = useMutation({
    mutationFn: () => bookingsApi.call(booking.id, 'driver'),
    onSuccess: (call) => toast.success('Calling now', { description: call.message }),
    onError: (error) => toast.error(error.message),
  });
  const close = useMutation({
    mutationFn: () => bookingsApi.close(booking.id),
    onSuccess: () => {
      setResult(null);
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
    },
    onError: (error) => toast.error(error.message),
  });
  const active = booking.status === 'active';
  const party = (role: BookingRole) =>
    booking.participants.find((p) => p.role === role)?.phone_last4 ?? '????';

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-mono text-base font-semibold tracking-tight">
              {pretty(booking.masked_number)}
            </p>
            <Badge variant="outline" className={cn('capitalize', STATUS_STYLE[booking.status])}>
              {booking.status}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {booking.booking_ref ? `${booking.booking_ref} · ` : ''}
            Customer …{party('customer')} ↔ Driver …{party('driver')} · {booking.id}
          </p>
          <p className="text-xs text-muted-foreground">
            {active ? 'Expires' : booking.status === 'closed' ? 'Closed' : 'Expired'}{' '}
            {formatDateTime(booking.closed_at ?? booking.expires_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['customer', 'driver'] as const).map((role) => (
            <Button
              key={role}
              size="sm"
              variant="outline"
              disabled={simulate.isPending}
              onClick={() => simulate.mutate(role)}
            >
              <PhoneCall /> {role === 'customer' ? 'Customer calls' : 'Driver calls'}
            </Button>
          ))}
          {canWrite && active && (
            <Button
              size="sm"
              disabled={realCall.isPending}
              onClick={() => realCall.mutate()}
              title="Rings the driver, then the customer. Both see only the masked number."
            >
              {realCall.isPending ? <Loader2 className="animate-spin" /> : <PhoneForwarded />}
              Call now
            </Button>
          )}
          {canWrite && active && (
            <Button
              size="sm"
              variant="ghost"
              disabled={close.isPending}
              onClick={() => close.mutate()}
            >
              <PhoneOff /> Close
            </Button>
          )}
          {canWrite && <DeleteBookingButton booking={booking} />}
        </div>
      </div>
      {result && (
        <div
          className={cn(
            'mt-3 flex items-center gap-3 rounded-lg border px-3 py-2 text-sm',
            result.connected
              ? 'border-brand/30 bg-brand/5'
              : 'border-destructive/30 bg-destructive/5 text-destructive',
          )}
        >
          {result.connected ? (
            <span className="flex shrink-0 items-center gap-1.5 font-medium text-brand">
              <span className="capitalize">{result.caller_role}</span>
              <ArrowRight className="size-3.5" />
              <span className="font-mono">{pretty(result.masked_number)}</span>
              <ArrowRight className="size-3.5" />
              <span className="capitalize">{result.callee_role}</span>
            </span>
          ) : (
            <PhoneOff className="size-4 shrink-0" />
          )}
          <span className="text-muted-foreground">{result.message}</span>
        </div>
      )}
    </li>
  );
}

export function BookingsPage() {
  const { user } = useSession();
  const bookings = useQuery({ queryKey: ['bookings'], queryFn: bookingsApi.list });
  const canWrite = roleAtLeast(user.role, 'developer');

  return (
    <>
      <PageHeader
        title="Bookings"
        description="Connect a customer and a driver through a masked number, then test the call."
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        {canWrite && <NewBookingCard />}
        <Card className={cn(!canWrite && 'lg:col-span-2')}>
          <CardHeader>
            <CardTitle>Recent bookings</CardTitle>
            <CardDescription>
              “Customer calls” tests routing without a phone. “Call now” places a real masked call
              the driver's phone rings first, then the customer's.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {bookings.isPending ? (
              <Skeleton className="h-24 w-full" />
            ) : bookings.data?.length ? (
              <ul className="divide-y">
                {bookings.data.map((b) => (
                  <BookingRow key={b.id} booking={b} canWrite={canWrite} />
                ))}
              </ul>
            ) : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                No bookings yet. Create one to get a masked number.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
