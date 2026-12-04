import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { getSession, hasSession } from '../../shared/session/session.js';

export default function ProtectedRoute({ children, adminOnly = false, allowPasswordChange = false }) {
  const [authenticated, setAuthenticated] = useState(hasSession);
  useEffect(() => {
    const expired = () => setAuthenticated(false);
    window.addEventListener('mediassist-session-expired', expired);
    return () => window.removeEventListener('mediassist-session-expired', expired);
  }, []);

  if (!authenticated || !hasSession()) return <Navigate to="/login" replace />;
  const session = getSession();
  if (session?.tokens?.mustChangePassword && !allowPasswordChange) return <Navigate to="/change-password" replace />;
  if (adminOnly && session?.account?.role !== 'ADMIN') return <Navigate to="/admin/live-operations" replace />;
  return children ?? <Outlet />;
}
