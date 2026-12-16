import { useSearchParams } from 'react-router-dom';
import { AdminNotificationsProvider } from '../../features/monitoring/AdminNotifications.jsx';
import AdminSidebar from './AdminSidebar.jsx';
import AdminTopbar from './AdminTopbar.jsx';
import { monitoringScreens } from '../router/navigation.js';
import './workspaceFrame.css';

export default function AdminLayout({ screen, title, children }) {
  const [params] = useSearchParams();
  const rooms = screen === 'Facility Management' && params.get('tab') === 'rooms';
  const ownHeader = rooms || monitoringScreens.includes(screen) ||
    ['Workflow Dispatch', 'Delivery Timeouts', 'Robot Setup', 'Users & Roles', 'System Settings'].includes(screen);
  return <AdminNotificationsProvider><div className={ownHeader ? 'app workspace-frame' : 'app'}>
    <AdminSidebar active={screen} />
    <main className="workspace">
      {!ownHeader && <AdminTopbar title={title} overview={screen === 'Dashboard'} />}
      <div className="content">{children}</div>
    </main>
  </div></AdminNotificationsProvider>;
}
