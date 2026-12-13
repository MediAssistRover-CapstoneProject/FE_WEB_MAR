import { AdminNotificationsProvider } from '../../features/monitoring/AdminNotifications.jsx';
import AdminSidebar from './AdminSidebar.jsx';
import AdminTopbar from './AdminTopbar.jsx';
import './automationLayout.css';

export default function AdminLayout({ screen, title, children }) {
  const automation = screen === 'Workflow Dispatch' || screen === 'Delivery Timeouts';
  return <AdminNotificationsProvider><div className={automation ? 'app automation-shell' : 'app'}>
    <AdminSidebar active={screen} />
    <main className="workspace">
      {!automation && <AdminTopbar title={title} overview={screen === 'Dashboard'} />}
      <div className="content">{children}</div>
    </main>
  </div></AdminNotificationsProvider>;
}
