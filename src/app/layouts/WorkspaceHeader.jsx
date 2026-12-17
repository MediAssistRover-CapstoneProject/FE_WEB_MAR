import { RefreshCw } from 'lucide-react';
import AdminNotificationLink from './AdminNotificationLink.jsx';

export default function WorkspaceHeader({ title, description, loading, busy, onRefresh, loadedAt, children }) {
  return <header className={children ? 'workspace-heading' : 'workspace-heading workspace-heading-compact'}>
    <div>
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
    <div className="workspace-heading-actions">
      <button type="button" className="workspace-refresh" disabled={loading || busy} onClick={onRefresh}
        aria-label="Tải lại" title={loadedAt ? `Cập nhật lúc ${loadedAt}` : 'Tải lại'}>
        <RefreshCw className={loading ? 'is-loading' : ''} /><span>{loading ? 'Đang tải…' : 'Tải lại'}</span>
      </button>
      {children}
      <AdminNotificationLink />
    </div>
  </header>;
}
