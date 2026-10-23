import { createApiClient } from './client';
import type {
  Admin,
  AdminSession,
  PlatformStats,
  PlatformUser,
  Tenant,
  TenantAdmin,
  TenantDetail,
  TenantPatch,
  VirtualNumber,
} from './types';

/** The platform admin's own client: separate token, separate refresh cookie. */
export const adminClient = createApiClient<AdminSession>('/admin/api/auth/refresh');
const { apiFetch } = adminClient;

function query(params: Record<string, string | undefined>): string {
  const entries = Object.entries(params).filter((e): e is [string, string] => !!e[1]);
  return entries.length ? `?${new URLSearchParams(entries).toString()}` : '';
}

export const adminApi = {
  login: (body: { email: string; password: string }) =>
    apiFetch<AdminSession>('/admin/api/auth/login', { method: 'POST', json: body, auth: false }),
  logout: () => apiFetch<undefined>('/admin/api/auth/logout', { method: 'POST', auth: false }),
  me: () => apiFetch<Admin>('/admin/api/auth/me'),
  stats: () => apiFetch<PlatformStats>('/admin/api/stats'),
  tenants: (filters: {
    q?: string;
    status?: Tenant['status'];
    kyc_status?: Tenant['kyc_status'];
  }) => apiFetch<TenantAdmin[]>(`/admin/api/tenants${query(filters)}`),
  tenant: (id: string) => apiFetch<TenantDetail>(`/admin/api/tenants/${id}`),
  updateTenant: (id: string, patch: TenantPatch) =>
    apiFetch<TenantAdmin>(`/admin/api/tenants/${id}`, { method: 'PATCH', json: patch }),
  createTenant: (body: {
    company_name: string;
    owner_name: string;
    owner_email: string;
    owner_password: string;
  }) => apiFetch<TenantAdmin>('/admin/api/tenants', { method: 'POST', json: body }),
  numbers: () => apiFetch<VirtualNumber[]>('/admin/api/numbers'),
  addNumber: (body: { e164: string; label?: string }) =>
    apiFetch<VirtualNumber>('/admin/api/numbers', { method: 'POST', json: body }),
  setNumberStatus: (id: string, status: VirtualNumber['status']) =>
    apiFetch<VirtualNumber>(`/admin/api/numbers/${id}`, { method: 'PATCH', json: { status } }),
  users: (q?: string) => apiFetch<PlatformUser[]>(`/admin/api/users${query({ q })}`),
};

export const PLANS = ['sandbox', 'starter', 'growth', 'scale', 'enterprise'] as const;
