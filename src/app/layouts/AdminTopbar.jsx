import { getSession } from '../../shared/session/session.js';
import AdminNotificationLink from './AdminNotificationLink.jsx';

export default function AdminTopbar({ title, overview = false }) {
  const account = getSession()?.account;
  const name = account?.fullName || account?.username;
  const role = account?.role === 'ADMIN' ? 'Quản trị viên' : 'Nhân viên';

  return (
    <header className="topbar">
      <h1>{title}</h1>
      <div className="topbar-actions" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <AdminNotificationLink />
        {overview ? <div className="mo-account">
          <b>{name}</b><small>{role}</small>
        </div> : <><span>{name}</span><span>{role}</span></>}
      </div>
    </header>
  );
}
