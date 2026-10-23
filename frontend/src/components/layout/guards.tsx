import { Navigate, Outlet, useLocation } from 'react-router';
import { LogoMark } from '@/components/brand/Logo';
import { useAuth } from '@/hooks/useAuth';

function FullPageLoader() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-background">
      <LogoMark className="size-9 animate-pulse" />
    </div>
  );
}

/** Dashboard routes: signed-in users only. */
export function RequireAuth() {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <FullPageLoader />;
  if (state.status === 'anonymous') {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}

/** Login and signup: signed-in users go straight to the dashboard. */
export function PublicOnly() {
  const { state } = useAuth();
  if (state.status === 'loading') return <FullPageLoader />;
  if (state.status === 'authenticated') return <Navigate to="/" replace />;
  return <Outlet />;
}
