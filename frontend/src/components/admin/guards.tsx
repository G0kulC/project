import { Navigate, Outlet, useLocation } from 'react-router';
import { LogoMark } from '@/components/brand/Logo';
import { useAdminAuth } from '@/hooks/useAdminAuth';

function Loader() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-background">
      <LogoMark className="size-9 animate-pulse" />
    </div>
  );
}

export function RequireAdmin() {
  const { state } = useAdminAuth();
  const location = useLocation();
  if (state.status === 'loading') return <Loader />;
  if (state.status === 'anonymous') {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}

export function AdminPublicOnly() {
  const { state } = useAdminAuth();
  if (state.status === 'loading') return <Loader />;
  if (state.status === 'authenticated') return <Navigate to="/admin" replace />;
  return <Outlet />;
}
