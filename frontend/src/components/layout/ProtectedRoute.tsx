import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import type { UserRole } from '../../types';
import { LoadingSkeleton } from '../ui/LoadingSkeleton';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: UserRole[];
}

/**
 * UX-level frontend route guard.
 * Note: Real authentication and role authorization are enforced by Firebase Security Rules and Cloud Functions.
 */
export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { isAuthenticated, user, authInitializing, getDashboardHome } = useAuth();
  const location = useLocation();

  if (authInitializing) {
    return (
      <div className="min-h-screen bg-zinc-950 p-6 sm:p-10">
        <div className="mx-auto max-w-5xl space-y-6">
          <LoadingSkeleton variant="cards" />
          <LoadingSkeleton variant="table" rows={4} />
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={getDashboardHome(user.role)} replace />;
  }

  return <>{children}</>;
}
