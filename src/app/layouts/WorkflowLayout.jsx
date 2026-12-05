import { AdminNotificationsProvider } from '../../features/monitoring/AdminNotifications.jsx';
import AdminSidebar from './AdminSidebar.jsx';

export default function WorkflowLayout({ page: Page }) {
  return <AdminNotificationsProvider><Page sidebar={<AdminSidebar active="Workflows" />} /></AdminNotificationsProvider>;
}
