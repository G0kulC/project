import type { Session } from './types';

/** Error shape returned by every backend endpoint. */
interface ApiErrorBody {
  error: { code: string; message: string; request_id: string };
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;

  constructor(status: number, code: string, message: string, requestId: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

/** Cookie-authenticated endpoints (refresh, logout) require this header (CSRF). */
const CSRF_HEADERS = { 'X-Requested-With': 'maskline' };

async function toError(resp: Response): Promise<ApiRequestError> {
  const body = (await resp.json().catch(() => null)) as ApiErrorBody | null;
  return new ApiRequestError(
    resp.status,
    body?.error.code ?? 'internal_error',
    body?.error.message ?? resp.statusText,
    body?.error.request_id ?? resp.headers.get('X-Request-Id') ?? '',
  );
}

interface ApiInit extends Omit<RequestInit, 'body'> {
  json?: unknown;
  /** Attach the access token and retry once after a refresh on 401 (default true). */
  auth?: boolean;
}

/**
 * One API client per sign-in area. The dashboard and the platform admin each
 * get their own instance, so their tokens and refresh cookies never mix.
 */
export function createApiClient<S extends { access_token: string }>(refreshPath: string) {
  // The access token lives only in memory; the refresh token is an httpOnly cookie.
  let accessToken: string | null = null;
  let onSessionLost: (() => void) | null = null;
  let refreshInFlight: Promise<S | null> | null = null;

  const tokens = {
    set(token: string) {
      accessToken = token;
    },
    clear() {
      accessToken = null;
    },
    onSessionLost(handler: () => void) {
      onSessionLost = handler;
    },
  };

  /**
   * Exchange the refresh cookie for a new session. Concurrent callers share one
   * request: the server rotates the refresh token, so a second parallel refresh
   * would present an already-used token and fail.
   */
  function refreshSession(): Promise<S | null> {
    refreshInFlight ??= fetch(refreshPath, {
      method: 'POST',
      credentials: 'include',
      headers: CSRF_HEADERS,
    })
      .then(async (resp) => (resp.ok ? ((await resp.json()) as S) : null))
      .catch(() => null)
      .then((session) => {
        accessToken = session?.access_token ?? null;
        return session;
      })
      .finally(() => {
        refreshInFlight = null;
      });
    return refreshInFlight;
  }

  async function apiFetch<T>(path: string, init: ApiInit = {}): Promise<T> {
    const { json, auth = true, headers, ...rest } = init;
    const send = () =>
      fetch(path, {
        credentials: 'include',
        ...rest,
        headers: {
          ...CSRF_HEADERS,
          ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(auth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
          ...headers,
        },
        body: json !== undefined ? JSON.stringify(json) : undefined,
      });

    let resp = await send();
    if (resp.status === 401 && auth) {
      if (await refreshSession()) {
        resp = await send();
      } else {
        onSessionLost?.();
      }
    }
    if (!resp.ok) throw await toError(resp);
    if (resp.status === 204) return undefined as T;
    return (await resp.json()) as T;
  }

  return { tokens, refreshSession, apiFetch };
}

/** The customer dashboard's client. */
export const { tokens, refreshSession, apiFetch } =
  createApiClient<Session>('/dashboard/auth/refresh');
