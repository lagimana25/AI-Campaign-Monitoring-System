import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { Role } from '../lib/types';
import { useAuth } from './AuthProvider';
import { AccessDenied } from '../pages/AccessDeniedPage';
import { FullPageLoader } from '../components/States';

export function RequireAuth() {
  const { status, justLoggedOut } = useAuth();
  const location = useLocation();

  if (status === 'checking') {
    return <FullPageLoader label="Memeriksa sesi Anda…" />;
  }
  if (status !== 'authenticated') {
    return <Navigate to="/login" replace state={justLoggedOut ? undefined : { from: location }} />;
  }
  return <Outlet />;
}

export function RoleRoute({ allow }: { allow: Role[] }) {
  const { user } = useAuth();
  if (!user || !allow.includes(user.role)) {
    return <AccessDenied requiredRoles={allow} />;
  }
  return <Outlet />;
}
