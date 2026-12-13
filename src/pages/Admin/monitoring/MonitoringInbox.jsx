import { useRef } from 'react';
import { X } from 'lucide-react';
import { Pager } from './shared.jsx';
import './inbox.css';

export default function MonitoringInbox({ toolbar, filters, listLabel, detailLabel, detailId, selectedId, onClose,
  feed, page, onPage, children, detail }) {
  const list = useRef(null);
  function close() {
    list.current?.querySelector('[aria-pressed="true"]')?.focus();
    onClose();
  }
  return <div className="mw-card mw-inbox">
    <div className="mw-toolbar">{toolbar}</div>
    {filters}
    <div className="mw-split">
      <section className="mw-list" aria-label={listLabel}>
        <div className="mw-alert-list" ref={list} key={page}>{children}</div>
        <Pager data={feed.value} page={page} loading={feed.loading} onChange={onPage} />
      </section>
      <section className="mw-detail" id={detailId} aria-label={detailLabel}>
        <header>
          <h2>{detailLabel}</h2>
          {selectedId && <button type="button" className="mw-close" aria-label="Đóng chi tiết" onClick={close}><X /></button>}
        </header>
        {detail}
      </section>
    </div>
  </div>;
}

export function InboxItem({ icon: Icon, tone, active, onClick, title, description, meta, link }) {
  return <div className="mw-alert-entry">
    <button className={`mw-alert-row${active ? ' is-selected' : ''}`} type="button"
      aria-pressed={active} onClick={onClick}>
      <span className={`mw-icon mw-${tone}`}><Icon aria-hidden="true" /></span>
      <span className="mw-row-content"><strong>{title}</strong><span>{description}</span></span>
      <span className="mw-row-meta">{meta}</span>
    </button>
    {link}
  </div>;
}
