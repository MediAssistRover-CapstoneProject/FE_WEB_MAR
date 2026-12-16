import { useEffect, useRef, useState } from 'react';
import { CircleAlert, ChevronDown, Info, Minus, Plus, Save } from 'lucide-react';
import { toast } from '../../../shared/notifications/toast.js';
import { systemSettingsApi as api } from '../../../features/admin/settings/systemSettingsApi.js';
import { settingPayload, settingSpecs } from '../../../features/admin/settings/systemSettings.js';

export const count = value => Number.isFinite(value) ? value.toLocaleString('vi-VN') : '—';
export function timestamp(value) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa có thông tin';
}

export function Feedback({ error }) {
  return error ? <p className="sys-error" role="alert"><CircleAlert />{error}</p> : null;
}

export function Badge({ good, children }) {
  return <span className={'sys-badge ' + (good === true ? 'sys-good' : good === false ? 'sys-warn' : '')}>{children}</span>;
}

export function Details({ icon: Icon, title, meta, children }) {
  return <details className="sys-card sys-details">
    <summary><Icon /><strong>{title}</strong>{meta && <span>{meta}</span>}<ChevronDown /></summary>
    <div className="sys-detail-content">{children}</div>
  </details>;
}

function SettingInput({ id, spec, value, onChange, disabled, timer }) {
  const props = { id, disabled, required: true, value, onChange: event => onChange(event.target.value) };
  if (spec.options) {
    return <select {...props}>
      <option value="" disabled>Chọn cách xử lý</option>
      {Object.entries(spec.options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>;
  }
  if (spec.type === 'BOOLEAN') {
    return <select {...props} onChange={event => onChange(event.target.value === 'true')}>
      <option value="" disabled>Chọn trạng thái</option>
      <option value="true">Bật</option><option value="false">Tắt</option>
    </select>;
  }
  const step = direction => onChange(Math.min(spec.max, Math.max(spec.min, Math.trunc(Number(value)) + direction)));
  return <div className={timer ? 'sys-stepper' : 'sys-number'}>
    {timer && <button type="button" aria-label="Giảm 1 giây" onClick={() => step(-1)}
      disabled={disabled || Number(value) <= spec.min}><Minus /></button>}
    <input type="number" {...props} min={spec.min} max={spec.max} step="1" inputMode="numeric"
      placeholder={timer ? '—' : spec.min + '–' + spec.max} />
    <span>{spec.unit}</span>
    {timer && <button type="button" aria-label="Tăng 1 giây" onClick={() => step(1)}
      disabled={disabled || Number(value) >= spec.max}><Plus /></button>}
  </div>;
}

export function SettingForm({ rows, settingKey, spec = settingSpecs[settingKey], disabled, onSaved, setBusy, effective, timer = false }) {
  const row = rows.find(item => item.settingKey === settingKey);
  const original = row?.settingValue?.value ?? effective ?? '';
  const [draft, setDraft] = useState(original);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const change = value => { setDraft(value); setSaved(false); setError(''); };
  useEffect(() => { setDraft(original); setError(''); }, [original, row?.systemSettingId]);
  const changed = String(draft) !== String(original);
  // An explicit override can pin a dataset to its current inherited policy.
  const inherited = !row && effective != null;
  const canSave = changed || inherited;
  const locked = disabled || saving;
  const id = 'sys-' + settingKey;

  async function save(event) {
    event.preventDefault();
    if (lock.current || locked || !canSave) return;
    setError('');
    try {
      const body = settingPayload(row, settingKey, spec, draft);
      lock.current = true;
      setSaving(true);
      setBusy(true);
      await api.saveSetting(row, body);
      setSaved(true);
      onSaved();
      toast.success('Đã lưu cấu hình.', spec.title);
    } catch (cause) {
      if (lock.current) toast.error('Không lưu được cấu hình.', cause.message);
      else setError(cause.message);
    } finally {
      lock.current = false;
      setSaving(false);
      setBusy(false);
    }
  }

  const input = <SettingInput id={id} spec={spec} value={draft} onChange={change} disabled={locked} timer={timer} />;
  const actions = <div className="sys-actions">
    {changed && <button type="button" className="sys-button" disabled={locked} onClick={() => change(original)}>Hoàn tác</button>}
    <button type="submit" className="sys-button sys-primary" disabled={locked || !canSave}>
      <Save />{saving ? 'Đang lưu…' : timer ? 'Lưu thay đổi' : 'Lưu'}
    </button>
  </div>;
  return <form className={'sys-setting' + (timer ? ' sys-timer' : '')} onSubmit={save} aria-label={spec.title}>
    <div className="sys-copy">
      <label className={timer ? 'sys-sr-only' : undefined} htmlFor={id}>{spec.title}</label>
      {!timer && spec.hint && <p>{spec.hint}</p>}
      {inherited && <small>Đang dùng mặc định. Nhấn Lưu để đặt riêng cho nhóm này.</small>}
      {!row && !inherited && <small>Chưa có cấu hình riêng trên máy chủ.</small>}
    </div>
    {timer ? <>
      <div className="sys-timer-controls">
        <div className="sys-timer-input">
          {input}
          <p title={spec.hint}><Info />{count(spec.min)} – {count(spec.max)} giây</p>
        </div>
        <div className="sys-presets" role="group" aria-label="Chọn nhanh thời gian">
          {[15, 30, 60, 120].map(seconds => <button type="button" key={seconds} disabled={locked}
            aria-pressed={Number(draft) === seconds} onClick={() => change(seconds)}>
            {seconds < 60 ? seconds + ' giây' : seconds / 60 + ' phút'}
          </button>)}
        </div>
      </div>
      <div className="sys-timer-footer">{actions}</div>
    </> : <div className="sys-setting-edit">{input}{actions}</div>}
    {saved && <span className="sys-sr-only">Đã lưu cấu hình.</span>}
    <Feedback error={error} />
  </form>;
}
