import { vi } from '../../shared/i18n/vi.js';
import { getSession } from '../../shared/session/session.js';
import AdminNotificationLink from './AdminNotificationLink.jsx';

export default function AdminTopbar({ title }) {
  const account = getSession()?.account;

  return (
    <header className="topbar">
      <h1>{vi(title)}</h1>
      <div className="topbar-actions" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <AdminNotificationLink />
        <span>{vi(account?.fullName || account?.username)}</span>
        <span>{account?.role === 'ADMIN' ? 'Quản trị viên' : 'Nhân viên'}</span>
      </div>
    </header>
  );
}
