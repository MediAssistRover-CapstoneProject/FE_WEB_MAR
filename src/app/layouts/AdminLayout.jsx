import { AdminNotificationsProvider } from '../../features/monitoring/AdminNotifications.jsx';
import AdminSidebar from './AdminSidebar.jsx';
import AdminTopbar from './AdminTopbar.jsx';

export default function AdminLayout({ screen, title, children }) {
  const dispatch = screen === 'Workflow Dispatch';
  return <AdminNotificationsProvider><div className={dispatch ? 'app wd-shell' : 'app'}>
    <AdminSidebar active={screen} />
    <main className="workspace">
      {!dispatch && <AdminTopbar title={title} overview={screen === 'Dashboard'} />}
      <div className="content">{children}</div>
    </main>
  </div></AdminNotificationsProvider>;
}
