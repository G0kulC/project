import { beforeEach, describe, expect, test, vi } from 'vitest';
import { apiError, jsonResponse, SESSION } from '@/test/utils';
import { ApiRequestError, apiFetch, refreshSession, tokens } from './client';

beforeEach(() => tokens.clear());

describe('apiFetch', () => {
  test('sends the bearer token and CSRF header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    tokens.set('tok');

    await apiFetch('/dashboard/team');

    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok');
    expect(headers['X-Requested-With']).toBe('maskline');
  });

  test('refreshes once on 401 and retries with the new token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(apiError('unauthorized', 'token expired', 401))
      .mockResolvedValueOnce(jsonResponse({ ...SESSION, access_token: 'fresh' }))
      .mockResolvedValueOnce(jsonResponse([{ id: 'u1' }]));
    vi.stubGlobal('fetch', fetchMock);
    tokens.set('stale');

    await expect(apiFetch('/dashboard/team')).resolves.toEqual([{ id: 'u1' }]);
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/dashboard/auth/refresh');
    const retry = fetchMock.mock.calls[2]?.[1]?.headers as Record<string, string>;
    expect(retry.Authorization).toBe('Bearer fresh');
  });

  test('reports a lost session when refresh fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(apiError('unauthorized', 'token expired', 401))
        .mockResolvedValueOnce(apiError('unauthorized', 'session expired', 401)),
    );
    const lost = vi.fn();
    tokens.onSessionLost(lost);

    await expect(apiFetch('/dashboard/team')).rejects.toBeInstanceOf(ApiRequestError);
    expect(lost).toHaveBeenCalledOnce();
  });

  test('surfaces the API error code and request id', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(apiError('workspace_required', 'pick one', 400)),
    );
    const error = await apiFetch('/dashboard/auth/login', { auth: false }).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 400, code: 'workspace_required', requestId: 'req_test' });
  });
});

test('concurrent refreshes share one request (refresh tokens are single-use)', async () => {
  const fetchMock = vi.fn().mockResolvedValue(jsonResponse(SESSION));
  vi.stubGlobal('fetch', fetchMock);

  const [a, b] = await Promise.all([refreshSession(), refreshSession()]);

  expect(fetchMock).toHaveBeenCalledOnce();
  expect(a).toBe(b);
});
