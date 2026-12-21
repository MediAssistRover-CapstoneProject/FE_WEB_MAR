import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { INCIDENT_STATUSES } from '../../../features/operations/emergencyCenter.js';

export function Badge({ status, fall = false, resolved = false, zone = false }) {
  if (zone && status === 'FALSE_ALARM') return <span className="ec-badge ec-amber"><i/>Báo nhầm</span>;
  if (status === 'CLOSED' && (resolved || zone)) {
    return <span className="ec-badge ec-green" title={zone ? 'Đã xử lý cảnh báo' : 'Đã đóng hồ sơ'}><Check size={14}/>Đã xử lý</span>;
  }
  const info = INCIDENT_STATUSES[status] || { label: status || 'Chưa có trạng thái', tone: 'muted' };
  const verifying = fall && status === 'ACKNOWLEDGED';
  return <span className={`ec-badge ec-${info.tone}`}><i />{verifying ? 'Đang xác minh' : info.label}</span>;
}

export function Severity({ value }) {
  return <span className={`ec-severity ${value === 'CRITICAL' ? 'is-critical' : ''}`}>
    {value === 'CRITICAL' ? 'Khẩn cấp' : value === 'WARNING' ? 'Cảnh báo' : 'Chưa rõ mức độ'}
  </span>;
}

export function IncidentSection({ className, icon: Icon, title, meta, lazy = false, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return <details open={defaultOpen} className={`ec-fold ${className}`} onToggle={lazy ? event => setOpen(event.currentTarget.open) : undefined}>
    <summary><Icon size={18}/><span>{title}</span>{meta && <small>{meta}</small>}<ChevronDown className="ec-arrow" size={17}/></summary>
    <div className="ec-fold-content">{(!lazy || open) && children}</div>
  </details>;
}
