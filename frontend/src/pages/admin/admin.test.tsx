import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, test, vi } from 'vitest';
import { adminClient } from '@/api/admin';
import { apiFetch, tokens } from '@/api/client';
import { AdminPublicOnly, RequireAdmin } from '@/components/admin/guards';
import { AdminAuthProvider } from '@/lib/AdminAuthProvider';
import { jsonResponse } from '@/test/utils';

test('admin and dashboard clients keep separate tokens', async () => {
  const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(jsonResponse({})));
  vi.stubGlobal('fetch', fetchMock);
  tokens.set('tenant-token');
  adminClient.tokens.set('admin-token');

  await apiFetch('/dashboard/team');
  await adminClient.apiFetch('/admin/api/stats');

  const auth = (i: number) =>
    (fetchMock.mock.calls[i]?.[1]?.headers as Record<string, string>).Authorization;
  expect(auth(0)).toBe('Bearer tenant-token');
  expect(auth(1)).toBe('Bearer admin-token');
  tokens.clear();
  adminClient.tokens.clear();
});

test('signed-out visitors to /admin land on the admin login', async () => {
  // No admin refresh cookie: the refresh call fails.
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
  const router = createMemoryRouter(
    [
      {
        path: '/admin',
        element: <AdminAuthProvider />,
        children: [
          {
            element: <AdminPublicOnly />,
            children: [{ path: 'login', element: <p>admin login</p> }],
          },
          { element: <RequireAdmin />, children: [{ path: 'tenants', element: <p>tenants</p> }] },
        ],
      },
    ],
    { initialEntries: ['/admin/tenants'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  expect(await screen.findByText('admin login')).toBeInTheDocument();
  expect(router.state.location.state).toEqual({ from: '/admin/tenants' });
  expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('/admin/api/auth/refresh');
});
