import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { vi } from 'vitest';
import type { Session } from '@/api/types';
import { AuthContext, type AuthState, type AuthValue } from '@/lib/auth-context';

export const SESSION: Session = {
  access_token: 'access-1',
  token_type: 'bearer',
  expires_in: 900,
  user: {
    id: 'u1',
    email: 'asha@acme.in',
    name: 'Asha Rao',
    role: 'owner',
    totp_enabled: false,
    last_login_at: null,
    created_at: '2026-10-01T10:00:00Z',
  },
  tenant: {
    id: 't1',
    name: 'Acme Rides',
    slug: 'acme-rides',
    plan: 'sandbox',
    status: 'active',
    kyc_status: 'pending',
    live_enabled: false,
    created_at: '2026-10-01T10:00:00Z',
  },
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function apiError(code: string, message: string, status: number): Response {
  return jsonResponse({ error: { code, message, request_id: 'req_test' } }, status);
}

/** Render routes with a stubbed auth context and a fresh query client. */
export function renderRoutes(
  routes: RouteObject[],
  { path = '/', state = { status: 'anonymous' } as AuthState } = {},
) {
  const auth: AuthValue = {
    state,
    establish: vi.fn(),
    reload: vi.fn(),
    signOut: vi.fn(),
  };
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={auth}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
  return { auth, router };
}

export const page = (element: ReactElement, path = '/'): RouteObject => ({ path, element });
