import type { ComponentType } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';
import { AdminShell } from '@/components/admin/AdminShell';
import { AdminPublicOnly, RequireAdmin } from '@/components/admin/guards';
import { AppShell } from '@/components/layout/AppShell';
import { PublicOnly, RequireAuth } from '@/components/layout/guards';
import { AdminAuthProvider } from '@/lib/AdminAuthProvider';
import { ComingSoonPage, NotFoundPage } from '@/pages/PlaceholderPages';

// Each page is its own chunk: the login screen doesn't download the dashboard.
const lazyPage =
  <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) =>
  async () => ({ Component: (await load())[name] });

const COMING_SOON = [
  {
    path: 'calls',
    title: 'Call logs',
    milestone: 5,
    text: 'Every call routed through your masked numbers, with status and duration.',
  },
  {
    path: 'numbers',
    title: 'Numbers',
    milestone: 4,
    text: 'The virtual numbers your sessions use, shared or dedicated.',
  },
  {
    path: 'api-keys',
    title: 'API keys',
    milestone: 3,
    text: 'Test and live keys for the MaskLine API, shown once on creation.',
  },
  {
    path: 'webhooks',
    title: 'Webhooks',
    milestone: 7,
    text: 'Signed call and session events delivered to your endpoints.',
  },
  {
    path: 'billing',
    title: 'Billing',
    milestone: 6,
    text: 'Your prepaid wallet, top-ups, ledger and invoices.',
  },
];

const comingSoon: RouteObject[] = COMING_SOON.map(({ path, title, milestone, text }) => ({
  path,
  element: <ComingSoonPage title={title} description={text} milestone={milestone} />,
}));

export const routes: RouteObject[] = [
  {
    element: <PublicOnly />,
    children: [
      { path: '/login', lazy: lazyPage(() => import('@/pages/LoginPage'), 'LoginPage') },
      { path: '/signup', lazy: lazyPage(() => import('@/pages/SignupPage'), 'SignupPage') },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        path: '/',
        element: <AppShell />,
        children: [
          { index: true, lazy: lazyPage(() => import('@/pages/OverviewPage'), 'OverviewPage') },
          { path: 'team', lazy: lazyPage(() => import('@/pages/TeamPage'), 'TeamPage') },
          {
            path: 'bookings',
            lazy: lazyPage(() => import('@/pages/BookingsPage'), 'BookingsPage'),
          },
          {
            path: 'settings',
            lazy: lazyPage(() => import('@/pages/SettingsPage'), 'SettingsPage'),
          },
          ...comingSoon,
        ],
      },
    ],
  },
  {
    // Platform super admin: its own session, separate from any workspace.
    path: '/admin',
    element: <AdminAuthProvider />,
    children: [
      {
        element: <AdminPublicOnly />,
        children: [
          {
            path: 'login',
            lazy: lazyPage(() => import('@/pages/admin/AdminLoginPage'), 'AdminLoginPage'),
          },
        ],
      },
      {
        element: <RequireAdmin />,
        children: [
          {
            element: <AdminShell />,
            children: [
              {
                index: true,
                lazy: lazyPage(
                  () => import('@/pages/admin/AdminOverviewPage'),
                  'AdminOverviewPage',
                ),
              },
              {
                path: 'tenants',
                lazy: lazyPage(() => import('@/pages/admin/AdminTenantsPage'), 'AdminTenantsPage'),
              },
              {
                path: 'tenants/:tenantId',
                lazy: lazyPage(
                  () => import('@/pages/admin/AdminTenantDetailPage'),
                  'AdminTenantDetailPage',
                ),
              },
              {
                path: 'numbers',
                lazy: lazyPage(() => import('@/pages/admin/AdminNumbersPage'), 'AdminNumbersPage'),
              },
              {
                path: 'users',
                lazy: lazyPage(() => import('@/pages/admin/AdminUsersPage'), 'AdminUsersPage'),
              },
            ],
          },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];

export const router = createBrowserRouter(routes);
