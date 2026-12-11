import { AdminNotificationsProvider } from '../../features/monitoring/AdminNotifications.jsx';
import AdminSidebar from './AdminSidebar.jsx';
import AdminTopbar from './AdminTopbar.jsx';

export default function AdminLayout({ screen, title, children }) {
  return <AdminNotificationsProvider><div className="app">
    <AdminSidebar active={screen} />
    <main className="workspace">
      <AdminTopbar title={title} overview={screen === 'Dashboard'} />
      <div className="content">{children}</div>
    </main>
  </div></AdminNotificationsProvider>;
}
