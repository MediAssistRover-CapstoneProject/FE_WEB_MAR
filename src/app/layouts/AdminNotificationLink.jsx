import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useAdminNotifications } from '../../features/monitoring/AdminNotifications.jsx';
import { getSession } from '../../shared/session/session.js';
import NotificationPreview from './NotificationPreview.jsx';
import './AdminNotificationLink.css';

export function NotificationBadge({ count }) {
  if (!count) return null;
  return <span className="admin-notification-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>;
}

export function unreadDescription(notification) {
  if (notification?.entries.length) return `${notification.entries.length} ${notification.label} chưa đọc`;
}

export default function AdminNotificationLink() {
  const location = useLocation();
  if (getSession()?.account?.role !== 'ADMIN') return null;
  return <NotificationBell key={location.key} />;
}

function NotificationBell() {
  const { unreadIncidents, unreadAlerts } = useAdminNotifications();
  const id = useId();
  const trigger = useRef(null);
  const panel = useRef(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open) return;
    const position = () => {
      const { bottom, right } = trigger.current.getBoundingClientRect();
      if (bottom <= 0 || bottom >= window.innerHeight) {
        panel.current.hidePopover();
        return;
      }
      panel.current.style.setProperty('--bell-bottom', Math.round(bottom + 8) + 'px');
      panel.current.style.setProperty('--bell-right', Math.round(document.documentElement.clientWidth - right) + 'px');
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [open]);

  const unreadSummary = [
    unreadDescription({ entries: unreadIncidents, label: 'sự cố khẩn cấp' }),
    unreadDescription({ entries: unreadAlerts, label: 'thông báo' }),
  ].filter(Boolean).join(', ');

  return <>
    <button
      ref={trigger}
      type="button"
      popoverTarget={id}
      className="admin-notification-link"
      aria-label="Thông báo"
      aria-controls={id}
      aria-expanded={open}
      aria-description={unreadSummary || undefined}
      title="Thông báo"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" />
      </svg>
      <NotificationBadge count={unreadIncidents.length + unreadAlerts.length} />
    </button>
    {createPortal(<section
      ref={panel}
      id={id}
      popover="auto"
      className="admin-notification-panel"
      aria-label="Thông báo gần đây"
      onToggle={event => setOpen(event.nativeEvent.newState === 'open')}
    >
      {open && <NotificationPreview panelId={id} />}
    </section>, document.body)}
    <div className="sr-only" aria-live="polite" aria-atomic="true">{unreadSummary}</div>
  </>;
}
