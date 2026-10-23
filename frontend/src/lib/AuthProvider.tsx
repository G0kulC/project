import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { refreshSession, tokens } from '@/api/client';
import { authApi } from '@/api/endpoints';
import type { Session } from '@/api/types';
import { AuthContext, type AuthState, type AuthValue } from './auth-context';

// Access tokens live 15 minutes; renew comfortably before that.
const RENEW_EVERY_MS = 12 * 60 * 1000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  const establish = useCallback((session: Session) => {
    tokens.set(session.access_token);
    setState({ status: 'authenticated', user: session.user, tenant: session.tenant });
  }, []);

  const clear = useCallback(() => {
    tokens.clear();
    queryClient.clear();
    setState({ status: 'anonymous' });
  }, [queryClient]);

  // On load, the httpOnly refresh cookie (if any) restores the session.
  useEffect(() => {
    tokens.onSessionLost(clear);
    let cancelled = false;
    void refreshSession().then((session) => {
      if (cancelled) return;
      if (session) establish(session);
      else setState({ status: 'anonymous' });
    });
    return () => {
      cancelled = true;
    };
  }, [establish, clear]);

  const authenticated = state.status === 'authenticated';
  useEffect(() => {
    if (!authenticated) return;
    const id = window.setInterval(() => {
      void refreshSession().then((session) => (session ? establish(session) : clear()));
    }, RENEW_EVERY_MS);
    return () => window.clearInterval(id);
  }, [authenticated, establish, clear]);

  const reload = useCallback(async () => {
    const me = await authApi.me();
    setState({ status: 'authenticated', user: me.user, tenant: me.tenant });
  }, []);

  const signOut = useCallback(async () => {
    await authApi.logout().catch(() => undefined);
    clear();
  }, [clear]);

  const value = useMemo<AuthValue>(
    () => ({ state, establish, reload, signOut }),
    [state, establish, reload, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
