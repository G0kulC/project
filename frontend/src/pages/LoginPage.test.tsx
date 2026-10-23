import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { apiError, jsonResponse, page, renderRoutes, SESSION } from '@/test/utils';
import { LoginPage } from './LoginPage';

async function fillAndSubmit() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email'), 'asha@acme.in');
  await user.type(screen.getByLabelText('Password'), 'correct-horse-battery');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  return user;
}

test('signs in and stores the session', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(SESSION)));
  const { auth, router } = renderRoutes([page(<LoginPage />, '/login'), page(<p>home</p>)], {
    path: '/login',
  });

  await fillAndSubmit();

  expect(auth.establish).toHaveBeenCalledWith(SESSION);
  expect(router.state.location.pathname).toBe('/');
});

test('asks for the workspace when the email exists in several', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(apiError('workspace_required', 'enter the workspace name', 400)),
  );
  renderRoutes([page(<LoginPage />, '/login')], { path: '/login' });

  await fillAndSubmit();

  expect(await screen.findByLabelText('Workspace')).toBeInTheDocument();
  expect(screen.getByText('enter the workspace name')).toBeInTheDocument();
});

test('shows the 2FA step when the account has it enabled', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(jsonResponse({ mfa_required: true, mfa_token: 'm' })),
  );
  renderRoutes([page(<LoginPage />, '/login')], { path: '/login' });

  await fillAndSubmit();

  expect(await screen.findByText('Two-factor authentication')).toBeInTheDocument();
  expect(screen.getByLabelText('Authentication code')).toBeInTheDocument();
});

test('shows a generic error for wrong credentials', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(apiError('unauthorized', 'invalid email or password', 401)),
  );
  renderRoutes([page(<LoginPage />, '/login')], { path: '/login' });

  await fillAndSubmit();

  expect(await screen.findByText('invalid email or password')).toBeInTheDocument();
  expect(screen.queryByLabelText('Workspace')).not.toBeInTheDocument();
});
