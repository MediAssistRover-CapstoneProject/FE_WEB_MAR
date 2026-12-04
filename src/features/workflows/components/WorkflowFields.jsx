import './workflowFields.css';
import { Children, cloneElement, isValidElement, useEffect, useState } from 'react';
export function Field({ label, children, help, className = '' }) {
  return <label className={'wfd-field ' + className}><span>{label}</span>{Children.map(children, child => isValidElement(child) && ['input', 'select', 'textarea'].includes(child.type) ? cloneElement(child, { 'aria-label': child.props['aria-label'] ?? label }) : child)}{help && <small>{help}</small>}</label>;
}

export function JsonField({ label, value, raw, onChange, disabled, help }) {
  const canonical = JSON.stringify(value, null, 2) ?? '';
  const [text, setText] = useState(raw ?? canonical), [error, setError] = useState('');
  useEffect(() => { if (raw !== undefined) { setText(raw); setError('JSON chưa hợp lệ'); return; } setText(current => { try { return JSON.stringify(JSON.parse(current)) === JSON.stringify(value) ? current : canonical; } catch { return canonical; } }); setError(''); }, [canonical, raw]);
  return <Field label={label} help={help}><textarea aria-label={label} className="wfd-json" spellCheck={false} value={text} disabled={disabled} onChange={event => {
    const next = event.target.value; setText(next);
    try { const parsed = next.trim() ? JSON.parse(next) : undefined; setError(''); onChange(parsed, undefined); }
    catch { setError('JSON chưa hợp lệ'); onChange(value, next); }
  }} />{error && <small role="alert" className="wfd-error">{error}</small>}</Field>;
}
