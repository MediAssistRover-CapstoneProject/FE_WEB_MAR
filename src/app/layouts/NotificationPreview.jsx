import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAdminNotifications } from '../../features/monitoring/AdminNotifications.jsx';
import { newestNotificationFirst, notificationKey } from '../../features/monitoring/notificationHistory.js';
import { useNotificationHistory } from '../../features/monitoring/useNotificationHistory.js';
import Icon from '../../pages/Admin/liveOperations/OperationsIcon.jsx';
import { notificationDetailPath } from '../router/screenRoutes.js';

const previewSize = 10;
const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
});

function notificationTime(time, expanded) {
  const timestamp = Date.parse(time);
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (expanded || minutes >= 1440) return dateFormat.format(timestamp);
  if (minutes >= 60) return Math.floor(minutes / 60) + ' giờ trước';
  return minutes ? minutes + ' phút trước' : 'Vừa xong';
}

export default function NotificationPreview({ panelId }) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selected, setSelected] = useState(null);
  const [limit, setLimit] = useState(previewSize);
  const { unreadIncidents, unreadAlerts, markRead, markAllRead, unreadLoading, unreadError, refreshUnread } = useAdminNotifications();
  const history = useNotificationHistory(limit, !unreadOnly);
  const unread = [...unreadIncidents, ...unreadAlerts];
  const unreadKeys = new Set(unread.map(notificationKey));
  const entries = new Map();
  const recent = unreadOnly ? [] : history.value?.entries || [];
  for (const entry of [...recent, ...unread]) entries.set(notificationKey(entry), entry);
  // Keep an expanded unread item in view after opening it marks it as read.
  if (selected && !entries.has(notificationKey(selected))) entries.set(notificationKey(selected), selected);
  const visibleLimit = unreadOnly ? limit : Math.min(limit, history.limit || previewSize);
  const rows = [...entries.values()].sort(newestNotificationFirst).slice(0, visibleLimit);
  const loading = unreadOnly ? unreadLoading : history.loading;
  const error = unreadOnly ? unreadError : history.error;

  function changeFilter(next) {
    if (next === unreadOnly) return;
    setSelected(null);
    setLimit(previewSize);
    setUnreadOnly(next);
  }

  function toggle(entry, expanded) {
    setSelected(expanded ? null : entry);
    if (!expanded && unreadKeys.has(notificationKey(entry))) markRead?.(entry.kind, entry.id);
  }

  return <>
    <header className="notice-preview-heading">
      <h2>Thông báo</h2>
      <button type="button" popoverTarget={panelId} popoverTargetAction="hide" aria-label="Đóng thông báo">×</button>
    </header>
    <div className="notice-preview-toolbar">
      <div role="group" aria-label="Lọc thông báo">
        <button type="button" aria-pressed={!unreadOnly} onClick={() => changeFilter(false)}>Tất cả</button>
        <button type="button" aria-pressed={unreadOnly} onClick={() => changeFilter(true)}>Chưa đọc</button>
      </div>
      <button type="button" className="notice-preview-read-all" disabled={!markAllRead || unread.length === 0} onClick={() => {
        setSelected(null);
        markAllRead();
      }}>Đọc tất cả</button>
    </div>
    <div className="notice-preview-scroll" key={String(unreadOnly)}>
      {error && <p className="notice-preview-state" role="alert">
        Chưa tải được thông báo. <button type="button" onClick={unreadOnly ? refreshUnread : history.refresh}>Thử lại</button>
      </p>}
      {!error && !rows.length && <p className="notice-preview-state" role="status">
        {loading ? 'Đang tải thông báo…' : unreadOnly ? 'Bạn đã đọc hết thông báo.' : 'Chưa có thông báo.'}
      </p>}
      {!!rows.length && <ul>{rows.map(entry => {
        const key = notificationKey(entry);
        const expanded = selected && notificationKey(selected) === key;
        const isUnread = unreadKeys.has(key);
        const incident = entry.kind === 'incident' || !!entry.restrictedStatus;
        return <li key={key}>
          <button type="button" className="notice-preview-row" aria-expanded={!!expanded} onClick={() => toggle(entry, expanded)}>
            <span className={'notice-preview-icon' + (incident || entry.severity === 'CRITICAL' ? ' urgent' : '')}>
              <Icon name={incident ? 'alert' : 'list'} />
            </span>
            <span className="notice-preview-copy">
              <strong>{entry.title}</strong>
              {entry.message && <span className="notice-preview-message">{entry.message}</span>}
              <time dateTime={entry.time}>{notificationTime(entry.time, expanded)}</time>
            </span>
            {isUnread && <span className="notice-preview-dot" role="img" aria-label="Chưa đọc" />}
          </button>
          {expanded && <div className="notice-preview-detail">
            {entry.status && <span>{entry.status}</span>}
            <Link to={notificationDetailPath(entry)}>{incident ? 'Mở sự cố' : 'Mở cảnh báo'}</Link>
          </div>}
        </li>;
      })}</ul>}
      {entries.size > visibleLimit && <button type="button" className="notice-preview-more"
        disabled={!unreadOnly && (loading || !!error)} onClick={() => setLimit(current => current + previewSize)}>
        Xem thông báo trước đó
      </button>}
    </div>
  </>;
}
