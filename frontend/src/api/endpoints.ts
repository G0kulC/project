import { apiFetch } from './client';
import type {
  Booking,
  BookingRole,
  Me,
  MfaRequired,
  Role,
  Session,
  SimulatedCall,
  Tenant,
  TotpSetup,
  User,
} from './types';

export const authApi = {
  signup: (body: { company_name: string; name: string; email: string; password: string }) =>
    apiFetch<Session>('/dashboard/auth/signup', { method: 'POST', json: body, auth: false }),
  login: (body: { email: string; password: string; workspace?: string }) =>
    apiFetch<Session | MfaRequired>('/dashboard/auth/login', {
      method: 'POST',
      json: body,
      auth: false,
    }),
  loginMfa: (body: { mfa_token: string; code: string }) =>
    apiFetch<Session>('/dashboard/auth/login/2fa', { method: 'POST', json: body, auth: false }),
  logout: () => apiFetch<undefined>('/dashboard/auth/logout', { method: 'POST', auth: false }),
  me: () => apiFetch<Me>('/dashboard/auth/me'),
  totpSetup: () => apiFetch<TotpSetup>('/dashboard/auth/2fa/setup', { method: 'POST' }),
  totpEnable: (code: string) =>
    apiFetch<undefined>('/dashboard/auth/2fa/enable', { method: 'POST', json: { code } }),
  totpDisable: (code: string) =>
    apiFetch<undefined>('/dashboard/auth/2fa/disable', { method: 'POST', json: { code } }),
};

export const teamApi = {
  list: () => apiFetch<User[]>('/dashboard/team'),
  add: (body: { email: string; name: string; role: Role; password: string }) =>
    apiFetch<User>('/dashboard/team', { method: 'POST', json: body }),
  changeRole: (userId: string, role: Role) =>
    apiFetch<User>(`/dashboard/team/${userId}`, { method: 'PATCH', json: { role } }),
  remove: (userId: string) =>
    apiFetch<undefined>(`/dashboard/team/${userId}`, { method: 'DELETE' }),
  tenant: () => apiFetch<Tenant>('/dashboard/tenant'),
  renameTenant: (name: string) =>
    apiFetch<Tenant>('/dashboard/tenant', { method: 'PATCH', json: { name } }),
};

export const bookingsApi = {
  list: () => apiFetch<Booking[]>('/dashboard/bookings'),
  create: (body: {
    customer_phone: string;
    driver_phone: string;
    booking_ref?: string;
    ttl_minutes: number;
  }) => apiFetch<Booking>('/dashboard/bookings', { method: 'POST', json: body }),
  close: (id: string) => apiFetch<Booking>(`/dashboard/bookings/${id}/close`, { method: 'POST' }),
  remove: (id: string) => apiFetch<undefined>(`/dashboard/bookings/${id}`, { method: 'DELETE' }),
  call: (id: string, from_role: BookingRole) =>
    apiFetch<{ call_sid: string; status: string; message: string }>(
      `/dashboard/bookings/${id}/call`,
      { method: 'POST', json: { from_role } },
    ),
  simulateCall: (id: string, from_role: BookingRole) =>
    apiFetch<SimulatedCall>(`/dashboard/bookings/${id}/simulate-call`, {
      method: 'POST',
      json: { from_role },
    }),
};
