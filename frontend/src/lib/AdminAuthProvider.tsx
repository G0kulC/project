import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet } from 'react-router';
import { adminApi, adminClient } from '@/api/admin';
import type { AdminSession } from '@/api/types';
import { AdminAuthContext, type AdminAuthState, type AdminAuthValue } from './admin-auth-context';

const RENEW_EVERY_MS = 12 * 60 * 1000;
const { tokens, refreshSession } = adminClient;

/** Session for the /admin area only; mounted as that route's element. */
export function AdminAuthProvider() {
  const queryClient = useQueryClient();
  const [state, setState] = useState<AdminAuthState>({ status: 'loading' });

  const establish = useCallback((session: AdminSession) => {
    tokens.set(session.access_token);
    setState({ status: 'authenticated', admin: session.admin });
  }, []);

  const clear = useCallback(() => {
    tokens.clear();
    queryClient.removeQueries({ queryKey: ['admin'] });
    setState({ status: 'anonymous' });
  }, [queryClient]);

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

  const signOut = useCallback(async () => {
    await adminApi.logout().catch(() => undefined);
    clear();
  }, [clear]);

  const value = useMemo<AdminAuthValue>(
    () => ({ state, establish, signOut }),
    [state, establish, signOut],
  );
  return (
    <AdminAuthContext.Provider value={value}>
      <Outlet />
    </AdminAuthContext.Provider>
  );
}
