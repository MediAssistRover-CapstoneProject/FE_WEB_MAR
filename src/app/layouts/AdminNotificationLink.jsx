import { NavLink } from 'react-router-dom';
import { useAdminNotifications } from '../../features/monitoring/AdminNotifications.jsx';
import { getSession } from '../../shared/session/session.js';
import { pathForScreen } from '../router/screenRoutes.js';
import './AdminNotificationLink.css';

const label = 'Xem tất cả thông báo';

export function NotificationBadge({ count }) {
  if (!count) return null;
  return <span className="admin-notification-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>;
}

export function unreadDescription(notification) {
  if (notification?.entries.length) return `${notification.entries.length} ${notification.label} chưa đọc`;
}

export default function AdminNotificationLink() {
  const { unreadIncidents, unreadAlerts } = useAdminNotifications();
  if (getSession()?.account?.role !== 'ADMIN') return null;

  const unreadSummary = [
    unreadDescription({ entries: unreadIncidents, label: 'sự cố khẩn cấp' }),
    unreadDescription({ entries: unreadAlerts, label: 'thông báo' }),
  ].filter(Boolean).join(', ');

  return <>
    <NavLink
      to={pathForScreen('Notifications')}
      end
      className="admin-notification-link"
      aria-label={label}
      aria-description={unreadSummary || undefined}
      title={label}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </svg>
      <NotificationBadge count={unreadIncidents.length + unreadAlerts.length} />
    </NavLink>
    <div className="sr-only" aria-live="polite" aria-atomic="true">{unreadSummary}</div>
  </>;
}
