import { Navigate, useParams, useSearchParams } from 'react-router-dom';
import AdminScreens from './AdminScreens.jsx';
import { getSession } from '../../shared/session/session.js';
import { screenTitles } from '../../shared/i18n/screenTitles.js';
import { vi } from '../../shared/i18n/vi.js';
import AdminLayout from '../layouts/AdminLayout.jsx';
import { isAdminScreen } from './navigation.js';
import { pathForScreen, screenForSlug } from './screenRoutes.js';

export default function AdminRoute() {
  const { screenSlug } = useParams();
  const [search] = useSearchParams();
  const requested = search.get('screen');
  const legacy = screenSlug ? null : requested;
  const role = getSession()?.account?.role;

  if (screenSlug === 'notifications' || legacy === 'Notifications') return <Navigate to="/admin" replace />;
  if (screenSlug === 'ai-test' || legacy === 'AI Test') return <Navigate to="/admin/voice-scripts" replace />;
  if (screenSlug === 'missions' || legacy === 'Missions') return <Navigate to="/admin/live-operations" replace />;
  if (screenSlug === 'workflow-catalog' || legacy === 'Workflow Management') {
    return <Navigate to={role === 'ADMIN' ? '/workflow' : '/admin/live-operations'} replace />;
  }
  if (isAdminScreen(legacy)) return <Navigate to={pathForScreen(legacy)} replace />;

  const screen = screenForSlug(screenSlug) || (isAdminScreen(requested) ? requested : 'Dashboard');
  if (screen === 'Robot Setup' && role !== 'ADMIN') return <Navigate to="/admin/robots" replace />;
  if (screen === 'Delivery Timeouts' && role !== 'ADMIN') return <Navigate to="/admin/live-operations" replace />;

  const title = screen === 'Emergency Center' && role === 'ADMIN'
    ? 'Trung tâm khẩn cấp'
    : screenTitles[screen] || vi(screen);

  return <AdminLayout screen={screen} title={title}><AdminScreens screen={screen} /></AdminLayout>;
}
