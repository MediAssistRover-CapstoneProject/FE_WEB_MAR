import { JOB_STATUS } from '../../../features/operations/liveOperations.js';
import { Children, cloneElement, isValidElement, useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, CircleAlert, Inbox, Info, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import AdminNotificationLink from '../../../app/layouts/AdminNotificationLink.jsx';
import RecordDetails, { displayValue } from '../resources/RecordDetails.jsx';
import { alertStates, severityLabels } from '../../../features/monitoring/monitoringModel.js';


const dayFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const isDate = value => value != null && Number.isFinite(new Date(value).getTime());
export const day = value => isDate(value) ? dayFormat.format(new Date(value)) : '';
export const clock = value => isDate(value) ? timeFormat.format(new Date(value)) : '';
export const stamp = value => isDate(value) ? `${clock(value)} · ${day(value)}` : 'Chưa ghi nhận';
export const number = (value, suffix = '') => typeof value === 'number' && Number.isFinite(value) ? `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value)}${suffix}` : '—';
export function revealDetail(id, mobileOnly = false) {
  if (mobileOnly && window.innerWidth > 900) return;
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
}

export function Badge({ value, severity = false }) {
  const tone = ['CRITICAL', 'FAILED', 'RECOVERY_REQUIRED', 'ERROR'].includes(value) ? 'red'
    : ['WARNING', 'HIGH'].includes(value) ? 'amber' : ['SUCCEEDED', 'RESOLVED', 'CLOSED', 'LOW'].includes(value) ? 'green' : 'blue';
  const label = severity ? severityLabels[value] : alertStates[value] || JOB_STATUS[value]?.label;
  return <span className={`mw-badge mw-${tone}`}>{label || value || 'Chưa ghi nhận'}</span>;
}

export function Frame({ title, feed, auto, children, actions, className = '' }) {
  return <section className={`mw-page ${className}`} aria-label={title}>
    <header className="mw-banner">
      <div className="mw-heading">
        <h1>{title}</h1>
        {feed && <FeedStatus feed={feed} auto={auto} />}
      </div>
      <div className="mw-actions">{actions}<AdminNotificationLink /></div>
    </header>
    {children}
  </section>;
}

export function RefreshButton({ feed }) {
  return <button type="button" className="mw-button mw-refresh" aria-label="Tải lại" disabled={feed.loading} onClick={feed.refresh}>
    <RefreshCw aria-hidden="true" /><span>Tải lại</span>
  </button>;
}

export function FeedStatus({ feed, auto }) {
  const text = feed.loading ? (feed.value ? 'Đang cập nhật…' : 'Đang tải dữ liệu…')
    : feed.receivedAt ? `Cập nhật lúc ${stamp(feed.receivedAt)}` : 'Chưa nhận dữ liệu';
  return <div className="mw-feed" role="status">
    <i className={feed.stale || auto === false ? 'is-stale' : ''} />
    <span>{text}{auto === false && ' · Đã tắt tự cập nhật'}{feed.value && feed.stale && ' · Dữ liệu lần tải trước'}</span>
  </div>;
}

export function FeedError({ feed }) {
  return feed.error ? <div className="mw-notice mw-notice-error" role="alert">
    <CircleAlert aria-hidden="true" /><div><strong>Chưa cập nhật được dữ liệu</strong><p>{feed.error}{feed.value ? ' Đang giữ lần tải thành công gần nhất.' : ''}</p></div>
    <button type="button" className="mw-button" onClick={feed.refresh}>Thử lại</button>
  </div> : null;
}
export function Notice({ children, danger = false }) {
  return <div className={`mw-notice${danger ? ' mw-notice-error' : ''}`} role={danger ? 'alert' : 'status'}>
    {danger ? <CircleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}<div>{children}</div>
  </div>;
}

export function FilterButton({ open, count, onClick }) {
  return <button type="button" className={`mw-button${open || count ? ' is-active' : ''}`} aria-expanded={open} onClick={onClick}>
    <SlidersHorizontal aria-hidden="true" />Bộ lọc{!!count && <span className="mw-count">{count}</span>}
  </button>;
}

export function Tabs({ items, active, onChange, label }) { return <nav className="mw-tabs" aria-label={label}>{items.map(([key, title]) => <button key={key} type="button" aria-pressed={key === active} onClick={() => onChange(key)}>{title}</button>)}</nav>; }
export function Field({ label, children, className = '' }) {
  const id = useId();
  return <div className={`mw-field ${className}`}><label htmlFor={id}>{label}</label>{Children.map(children, child => isValidElement(child) && ['input', 'select', 'textarea'].includes(child.type) ? cloneElement(child, { id }) : child)}</div>;
}
export function SelectField({ label, value, onChange, options, empty = 'Tất cả' }) { return <Field label={label}><select value={value || ''} onChange={event => onChange(event.target.value)}><option value="">{empty}</option>{options.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></Field>; }
export function DateFields({ value, onChange, required = false }) { return <><Field className="mw-date" label={`Từ ngày${required ? ' *' : ''}`}><input type="date" required={required} value={value.from || ''} max={value.to || undefined} onChange={event => onChange({ ...value, from: event.target.value })} /></Field><Field className="mw-date" label={`Đến ngày${required ? ' *' : ''}`}><input type="date" required={required} value={value.to || ''} min={value.from || undefined} onChange={event => onChange({ ...value, to: event.target.value })} /></Field></>; }

export function Filters({ children, onApply, onReset, error, note = 'Thời gian hiển thị theo giờ Việt Nam (GMT+7).' }) {
  return <form className="mw-filters" onSubmit={event => { event.preventDefault(); onApply(); }}>
    <div className="mw-filter-fields">{children}</div>
    <div className="mw-filter-bottom">
      <small>{note}</small>
      <div className="mw-actions">
        <button type="button" className="mw-button" onClick={onReset}>Đặt lại</button>
        <button className="mw-button mw-primary" type="submit">Áp dụng bộ lọc</button>
      </div>
    </div>
    {error && <p className="mw-form-error" role="alert">{error}</p>}
  </form>;
}

export function Pager({ data, page, onChange, loading }) {
  const last = !data || (data.totalPages != null ? page + 1 >= data.totalPages : data.content?.length < 20);
  return <footer className="mw-pagination">
    <span>{number(data?.totalElements)} kết quả · Trang {page + 1}{data?.totalPages ? ` / ${data.totalPages}` : ''}</span>
    <div className="mw-actions">
      <button type="button" className="mw-button" aria-label="Trang trước" disabled={!page || loading} onClick={() => onChange(page - 1)}><ChevronLeft /></button>
      <button type="button" className="mw-button" aria-label="Trang sau" disabled={loading || last} onClick={() => onChange(page + 1)}><ChevronRight /></button>
    </div>
  </footer>;
}

export function Empty({ children, title = 'Chưa có kết quả' }) {
  return <div className="mw-empty"><Inbox aria-hidden="true" /><h3>{title}</h3>{children && <p>{children}</p>}</div>;
}
export function Technical({ value, children }) {
  return <details className="mw-technical">
    <summary>Thông tin kỹ thuật</summary>
    {children}
    <RecordDetails value={value} />
  </details>;
}
export function Facts({ items }) {
  return <dl className="mw-facts">{items.map(([label, value, Icon]) => <div key={label}>
    <dt>{Icon && <Icon aria-hidden="true" />}{label}</dt><dd>{value ?? '—'}</dd>
  </div>)}</dl>;
}

export function CatalogSelect({ label, value, onChange, rows = [], idKey, nameKey }) { return <SelectField label={label} value={value} onChange={onChange} options={rows.map(row => [row[idKey], row[nameKey] || row[idKey]])} />; }
export function RelatedJob({ jobId }) { return jobId ? <Link className="mw-link" to={`/admin/live-operations?jobId=${encodeURIComponent(jobId)}`}>Mở công việc liên quan →</Link> : null; }

export function Metrics({ items }) {
  return <div className={`mw-metrics mw-card${items.length === 4 ? ' mw-quad' : ''}`}>
    {items.map(([label, value, detail, Icon, color = 'blue']) => <article key={label}>
      {Icon && <span className={`mw-icon mw-${color}`}><Icon aria-hidden="true" /></span>}
      <div>
        <span className="mw-metric-label">{label}</span>
        <strong>{value}</strong>
        {detail && <small>{detail}</small>}
      </div>
    </article>)}
  </div>;
}
export function Modal({ title, children, onClose, busy }) {
  const ref = useRef(null), trigger = useRef(document.activeElement);
  useEffect(() => { const node = ref.current; node.showModal(); return () => { node.close(); trigger.current?.focus?.(); }; }, []);
  return <dialog className="mw-dialog" ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}><header><h3>{title}</h3><button type="button" className="mw-button" aria-label="Đóng hộp thoại" disabled={busy} onClick={onClose}><X /></button></header>{children}</dialog>;
}
export { displayValue };
