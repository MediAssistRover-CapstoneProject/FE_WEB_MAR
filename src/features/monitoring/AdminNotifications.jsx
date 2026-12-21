import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useSyncExternalStore } from 'react';
import { readCatalog } from '../../shared/api/contractRequest.js';
import { getSession } from '../../shared/session/session.js';
import { isRestrictedAlert } from './monitoringModel.js';
import { notificationEndpoints, notificationEntry, notificationKey } from './notificationHistory.js';
import { useMonitoringData } from './useMonitoringData.js';

const AdminNotifications = createContext({
  unreadIncidents: [], unreadAlerts: [], unreadLoading: false, unreadError: '',
  openRestrictedCount: null, restrictedCountUnavailable: true,
  refreshUnread: null, markRead: null, markAllRead: null,
});

function loadOpenRecords(key, { query }, { signal }) {
  return readCatalog(key, { query, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
}

function wasRead(key) {
  try { return localStorage.getItem(key) === '1'; } catch { return false; }
}

function unreadEntries(kind, rows, isRead) {
  const entries = new Map();
  for (const row of rows || []) {
    if (row?.status !== 'OPEN') continue;
    const entry = notificationEntry(kind, row);
    if (entry && !isRead(kind, entry.id)) entries.set(entry.id, entry);
  }
  return [...entries.values()];
}

function currentAdminId() {
  const session = getSession();
  if (session?.account?.role !== 'ADMIN' || session.mode === 'demo' || !session.tokens?.accessToken) return null;
  return session.account.accountId || null;
}

function subscribeToSession(listener) {
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

export function AdminNotificationsProvider({ children }) {
  const accountId = useSyncExternalStore(subscribeToSession, currentAdminId);
  if (!accountId) return children;
  return <AdminNotificationFeed key={accountId} accountId={accountId}>{children}</AdminNotificationFeed>;
}

function addReadKeys(keys, additions) {
  return additions.some(key => !keys.has(key)) ? new Set([...keys, ...additions]) : keys;
}

function AdminNotificationFeed({ accountId, children }) {
  const prefix = `mediassist-rover.notification-read:${accountId}:`;
  const [readKeys, rememberRead] = useReducer(addReadKeys, null, () => new Set());
  const incidentFeed = useMonitoringData(notificationEndpoints.incident, { status: 'OPEN' }, {
    auto: true, loader: loadOpenRecords, pollInterval: 5000,
  });
  const alertFeed = useMonitoringData(notificationEndpoints.alert, { status: 'OPEN' }, {
    auto: true, loader: loadOpenRecords, pollInterval: 10000,
  });
  const incidents = incidentFeed.value, alerts = alertFeed.value;

  useEffect(() => {
    let pending = [], timer = null;
    function syncRead(event) {
      if (event.newValue !== '1' || !event.key?.startsWith(prefix)) return;
      pending.push(event.key);
      timer ??= setTimeout(() => {
        rememberRead(pending);
        pending = [];
        timer = null;
      }, 0);
    }
    window.addEventListener('storage', syncRead);
    return () => { window.removeEventListener('storage', syncRead); clearTimeout(timer); };
  }, [prefix]);

  const saveRead = useCallback(entries => {
    if (!entries.length || currentAdminId() !== accountId) return;
    const keys = entries.map(entry => prefix + notificationKey(entry));
    // Store each read independently so concurrent tabs cannot overwrite one another.
    try {
      for (const key of keys) localStorage.setItem(key, '1');
    } catch { /* Keep the read state in memory for this tab. */ }
    rememberRead(keys);
  }, [accountId, prefix]);
  const markRead = useCallback((kind, id) => saveRead([{ kind, id }]), [saveRead]);

  const unread = useMemo(() => {
    const isRead = (kind, id) => {
      const key = `${prefix}${kind}:${id}`;
      return readKeys.has(key) || wasRead(key);
    };
    // Routed detections use the emergency queue but retain the alert read key across both screens.
    const unreadIncidents = unreadEntries('incident', incidents, isRead);
    const unreadAlerts = [];
    for (const entry of unreadEntries('alert', alerts, isRead)) {
      if (entry.restrictedStatus) unreadIncidents.push(entry);
      else unreadAlerts.push(entry);
    }
    return { unreadIncidents, unreadAlerts };
  }, [incidents, alerts, prefix, readKeys]);

  const openRestrictedCount = useMemo(() => alerts && new Set(alerts
    .filter(row => row?.alertId && row.status === 'OPEN' && isRestrictedAlert(row))
    .map(row => row.alertId)).size, [alerts]);
  const value = {
    ...unread,
    openRestrictedCount: alertFeed.stale ? null : openRestrictedCount,
    restrictedCountUnavailable: !!alertFeed.error,
    unreadLoading: [incidentFeed, alertFeed].some(feed => feed.loading || (!feed.value && !feed.error)),
    unreadError: incidentFeed.error || alertFeed.error,
    refreshUnread: () => { incidentFeed.refresh(); alertFeed.refresh(); },
    markRead,
    markAllRead: () => saveRead([...unread.unreadIncidents, ...unread.unreadAlerts]),
  };

  return <AdminNotifications.Provider value={value}>{children}</AdminNotifications.Provider>;
}

export function useAdminNotifications() {
  return useContext(AdminNotifications);
}

export function useMarkAdminNotificationRead(kind, id) {
  const { markRead } = useAdminNotifications();
  useEffect(() => {
    if (!id || !markRead) return;
    if (document.visibilityState === 'visible') {
      markRead(kind, id);
      return;
    }
    const onVisible = () => { if (document.visibilityState === 'visible') markRead(kind, id); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [id, kind, markRead]);
}
