import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { pathForScreen } from '../../../app/router/screenRoutes.js';
import { useAdminNotifications } from '../../../features/monitoring/AdminNotifications.jsx';
import { newestNotificationFirst, notificationKey, readNotificationHistory } from '../../../features/monitoring/notificationHistory.js';
import { callBackend } from '../../../shared/api/contractRequest.js';
import Icon from '../liveOperations/OperationsIcon.jsx';
import { Empty, FeedError, RefreshButton, SelectField, Tabs, number, stamp } from './shared.jsx';
import './notifications.css';

const pageSize = 20;
const kinds = { incident: 'Sự cố khẩn cấp', alert: 'Cảnh báo hệ thống' };

function useNotificationHistory(kind, limit, enabled) {
  const cache = useRef(null);
  const [revision, refresh] = useReducer(value => value + 1, 0);
  const [feed, setFeed] = useState(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const previous = cache.current?.kind === kind && cache.current.revision === revision ? cache.current.value : null;
    setFeed(current => current?.kind === kind
      ? { ...current, loading: true, error: '' }
      : { kind, value: null, limit: 0, loading: true, error: '' });
    const fetchPage = (key, query) => callBackend(key, { query }, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    });
    readNotificationHistory(fetchPage, { kind, limit: limit + 1, previous }).then(value => {
      if (controller.signal.aborted) return;
      cache.current = { kind, revision, value };
      setFeed({ kind, value, limit, loading: false, error: '' });
    }).catch(error => {
      if (controller.signal.aborted) return;
      controller.abort();
      setFeed(current => ({ ...current, loading: false, error: error.message || 'Chưa tải được thông báo.' }));
    });
    return () => controller.abort();
  }, [enabled, kind, limit, revision]);

  const current = feed?.kind === kind ? feed : null;
  return { value: current?.value, limit: current?.limit || 0, error: current?.error, loading: !current || current.loading, refresh };
}

function NotificationRow({ entry, unread }) {
  const emergency = entry.kind === 'incident';
  const screen = emergency ? 'Emergency Center' : 'Alerts';
  const query = new URLSearchParams(emergency ? { incidentId: entry.id } : { status: 'ALL', alertId: entry.id });
  return <li>
    <Link to={`${pathForScreen(screen)}?${query}`} className={unread ? 'notification-row is-unread' : 'notification-row'}>
      <span className={`notification-icon${emergency || entry.severity === 'CRITICAL' ? ' is-urgent' : ''}`}>
        <Icon name={emergency ? 'alert' : 'list'} />
      </span>
      <div className="notification-copy">
        <div className="notification-heading">
          <strong>{entry.title}</strong>
          {unread && <span className="notification-unread">Chưa xem</span>}
        </div>
        {entry.message && <p>{entry.message}</p>}
        <div className="notification-meta">
          <span>{kinds[entry.kind]}</span>
          {entry.status && <span>{entry.status}</span>}
          <time dateTime={entry.time}>{stamp(entry.time)}</time>
        </div>
      </div>
      <Icon name="arrow" className="notification-arrow" />
    </Link>
  </li>;
}

export default function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'unread' ? 'unread' : 'all';
  const requestedKind = params.get('kind');
  const kind = Object.hasOwn(kinds, requestedKind) ? requestedKind : '';
  const requestedLimit = Number(params.get('limit'));
  const limit = Number.isSafeInteger(requestedLimit) && requestedLimit > pageSize ? requestedLimit : pageSize;
  const { unreadIncidents, unreadAlerts, unreadLoading, unreadError, refreshUnread, markAllRead } = useAdminNotifications();
  const unread = useMemo(() => [...unreadIncidents, ...unreadAlerts].sort(newestNotificationFirst), [unreadIncidents, unreadAlerts]);
  const unreadKeys = useMemo(() => new Set(unread.map(notificationKey)), [unread]);
  const matchingUnread = kind ? unread.filter(entry => entry.kind === kind) : unread;
  const history = useNotificationHistory(kind, limit, view === 'all');
  const entries = view === 'unread' ? matchingUnread : history.value?.entries || [];
  const listFeed = view === 'unread'
    ? { loading: unreadLoading, error: unreadError, value: entries.length ? entries : null, refresh: refreshUnread }
    : history;
  const visibleLimit = view === 'unread' ? limit : Math.min(limit, history.limit);
  const rows = entries.slice(0, visibleLimit);

  function changeFilters(nextView, nextKind) {
    if (nextView === view && nextKind === kind) return;
    const search = new URLSearchParams();
    if (nextView === 'unread') search.set('view', 'unread');
    if (nextKind) search.set('kind', nextKind);
    setParams(search);
  }

  function showMore() {
    setParams(current => {
      const next = new URLSearchParams(current);
      next.set('limit', limit + pageSize);
      return next;
    }, { replace: true });
  }

  return <section className="mw-page notification-page" aria-label="Danh sách thông báo">
    <div className="notification-controls">
      <Tabs label="Trạng thái xem" items={[
        ['all', 'Tất cả'], ['unread', matchingUnread.length ? `Chưa xem (${number(matchingUnread.length)})` : 'Chưa xem'],
      ]} active={view} onChange={value => changeFilters(value, kind)} />
      <div className="notification-filters">
        <SelectField label="Loại thông báo" value={kind} empty="Tất cả loại" options={Object.entries(kinds)} onChange={value => changeFilters(view, value)} />
        <div className="mw-actions">
          {listFeed.refresh && <RefreshButton feed={listFeed} />}
          <button type="button" className="mw-button" disabled={!markAllRead || !unread.length} onClick={markAllRead}>
            <Icon name="check" /> Đánh dấu đã đọc tất cả
          </button>
        </div>
      </div>
    </div>
    <FeedError feed={listFeed} />
    <div className="mw-card">
      {!!rows.length && <ul className="notification-list">
        {rows.map(entry => <NotificationRow key={notificationKey(entry)} entry={entry} unread={unreadKeys.has(notificationKey(entry))} />)}
      </ul>}
      {!rows.length && listFeed.loading && <p className="notification-loading" role="status">Đang tải thông báo…</p>}
      {!rows.length && !listFeed.loading && !listFeed.error && <Empty
        title={view === 'unread' ? 'Không có thông báo chưa xem' : 'Chưa có thông báo'}>
        {kind ? 'Chọn loại thông báo khác để xem thêm.' : 'Thông báo mới sẽ xuất hiện tại đây.'}
      </Empty>}
      {!!rows.length && <footer className="mw-pagination">
        <span aria-live="polite">Đã hiển thị {number(rows.length)} {view === 'unread' ? `/ ${number(entries.length)} ` : ''}thông báo</span>
        {entries.length > visibleLimit && <button className="mw-button" type="button" disabled={view === 'all' && (history.loading || !!history.error)} onClick={showMore}>Tải thêm</button>}
      </footer>}
    </div>
  </section>;
}
