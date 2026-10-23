import { useContext } from 'react';
import { AuthContext, type AuthValue } from '@/lib/auth-context';

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>');
  return value;
}

/** For pages behind <RequireAuth>: the signed-in user and workspace. */
export function useSession() {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('useSession needs a signed-in user');
  return { user: state.user, tenant: state.tenant };
}
