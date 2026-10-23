import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { renderRoutes, SESSION } from '@/test/utils';
import { PublicOnly, RequireAuth } from './guards';

const routes = [
  { element: <RequireAuth />, children: [{ path: '/team', element: <p>team page</p> }] },
  { element: <PublicOnly />, children: [{ path: '/login', element: <p>login page</p> }] },
  { path: '/', element: <p>home page</p> },
];

test('anonymous visitors are sent to login, remembering where they were going', () => {
  const { router } = renderRoutes(routes, { path: '/team' });
  expect(screen.getByText('login page')).toBeInTheDocument();
  expect(router.state.location.state).toEqual({ from: '/team' });
});

test('signed-in users reach protected pages and skip login', () => {
  const state = { status: 'authenticated' as const, user: SESSION.user, tenant: SESSION.tenant };
  renderRoutes(routes, { path: '/team', state });
  expect(screen.getByText('team page')).toBeInTheDocument();

  renderRoutes(routes, { path: '/login', state });
  expect(screen.getByText('home page')).toBeInTheDocument();
});
