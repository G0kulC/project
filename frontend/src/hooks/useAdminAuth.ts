import { useContext } from 'react';
import { AdminAuthContext, type AdminAuthValue } from '@/lib/admin-auth-context';

export function useAdminAuth(): AdminAuthValue {
  const value = useContext(AdminAuthContext);
  if (!value) throw new Error('useAdminAuth must be used inside <AdminAuthProvider>');
  return value;
}

/** For pages behind <RequireAdmin>. */
export function useAdmin() {
  const { state } = useAdminAuth();
  if (state.status !== 'authenticated') throw new Error('useAdmin needs a signed-in admin');
  return state.admin;
}
