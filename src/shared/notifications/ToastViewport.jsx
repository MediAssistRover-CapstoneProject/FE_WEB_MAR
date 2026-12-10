import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { dismissToast, readToasts, subscribeToToasts } from './toast.js';
import './toast.css';

const MAX_VISIBLE = 3;

function activeDialog() {
  const selector = CSS.supports('selector(:modal)') ? 'dialog:modal' : 'dialog[open]';
  return document.activeElement?.closest(selector) ?? Array.from(document.querySelectorAll(selector)).at(-1);
}

function ToastCard({ notification }) {
  const { id, kind, title, detail, duration } = notification;
  const card = useRef(null);
  const remaining = useRef(duration);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;

  useEffect(() => {
    function trackPointer(event) {
      if (event.pointerType !== 'mouse' || !card.current) return;
      const bounds = card.current.getBoundingClientRect();
      setHovered(event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom);
    }
    function leaveWindow(event) {
      if (!event.relatedTarget) setHovered(false);
    }
    // The toast text lets page clicks through, so track hover from the document.
    document.addEventListener('pointermove', trackPointer, { passive: true });
    document.addEventListener('pointerout', leaveWindow, { passive: true });
    return () => {
      document.removeEventListener('pointermove', trackPointer);
      document.removeEventListener('pointerout', leaveWindow);
    };
  }, []);

  useEffect(() => {
    if (paused) return;
    const started = performance.now();
    const timer = setTimeout(() => dismissToast(id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    };
  }, [id, paused]);

  return <div ref={card} className={`mar-toast mar-toast-${kind}`} data-paused={paused}
    style={{ '--mar-toast-duration': `${duration}ms` }}
    onFocus={() => setFocused(true)} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
    <span className="mar-toast-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        {kind === 'success' ? <path d="m5 12 4 4L19 6" /> : <path d={kind === 'info' ? 'M12 11v6m0-10h.01' : 'M12 6v7m0 4h.01'} />}
      </svg>
    </span>
    <div className="mar-toast-copy" role={kind === 'error' || kind === 'warning' ? 'alert' : 'status'} aria-atomic="true">
      <strong title={title}>{title}</strong>
      {detail && <p title={detail}>{detail}</p>}
    </div>
    <button type="button" className="mar-toast-close" aria-label="Đóng thông báo" onClick={() => dismissToast(id)}>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
    </button>
    <span className="mar-toast-progress" aria-hidden="true"><i /></span>
  </div>;
}

export default function ToastViewport() {
  const notifications = useSyncExternalStore(subscribeToToasts, readToasts, readToasts);
  const showing = notifications.length > 0;
  const [host] = useState(() => {
    const element = document.createElement('div');
    element.className = 'mar-toast-viewport';
    element.setAttribute('role', 'region');
    element.setAttribute('aria-label', 'Thông báo thao tác');
    if (typeof element.showPopover === 'function') element.setAttribute('popover', 'manual');
    return element;
  });

  useLayoutEffect(() => {
    if (!showing) return;

    function place() {
      // Modal dialogs make the rest of the document inert. Move the same portal
      // inside the active dialog and raise it above the dialog's scrolling area.
      const target = activeDialog() ?? document.body;
      if (host.parentNode !== target) target.append(host);
      if (typeof host.showPopover === 'function' && !host.matches(':popover-open')) host.showPopover();
    }

    place();
    const observer = new MutationObserver(changes => {
      if (!host.isConnected || changes.some(change => change.target instanceof HTMLDialogElement && change.attributeName === 'open')) place();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    document.addEventListener('focusin', place);
    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', place);
      host.remove();
    };
  }, [host, showing]);

  return createPortal(notifications.slice(0, MAX_VISIBLE).map(notification => (
    <ToastCard key={notification.id} notification={notification} />
  )), host);
}
