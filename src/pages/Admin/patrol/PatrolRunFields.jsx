import { useId } from 'react';
import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';

const robotStatus = { IDLE: 'Sẵn sàng', BUSY: 'Đang làm nhiệm vụ', OFFLINE: 'Mất kết nối', CHARGING: 'Đang sạc', ERROR: 'Cần kiểm tra', MAINTENANCE: 'Bảo trì' };
const hours = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));
const minutes = Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, '0'));

function PatrolDateTimeField({ label, name, value, min, disabled, required, error, onChange }) {
  const id = useId();
  const messageId = id + '-message';
  const [date, clock = ''] = value.split('T');
  const [hour = '', minute = ''] = clock.split(':');
  const [minDate = '', minClock = '00:00'] = min?.split('T') ?? [];
  const [minHour, minMinute] = (date === minDate ? minClock : '00:00').split(':');
  const timeDisabled = disabled || !date || date < minDate;
  const minMinuteForHour = hour === minHour ? minMinute : '00';
  const description = error ? messageId : undefined;

  function changeDate(event) {
    const { value, validity } = event.currentTarget;
    if (validity.rangeUnderflow) return;
    if (!value) {
      onChange('');
      return;
    }
    const selectedClock = clock.slice(0, 5) || '00:00';
    const earliest = value === minDate ? minClock : '00:00';
    onChange(`${value}T${selectedClock < earliest ? earliest : selectedClock}`);
  }

  function changeHour(nextHour) {
    const earliest = nextHour === minHour ? minMinute : '00';
    onChange(`${date}T${nextHour}:${minute < earliest ? earliest : minute}`);
  }

  return <div className="pt-field pt-date-time-field">
    <label htmlFor={id}>{label}</label>
    <div className="pt-date-time">
      <input id={id} type="date" min={minDate || undefined} disabled={disabled} value={date} required={required}
        aria-invalid={!!error || undefined} aria-describedby={description} onChange={changeDate}/>
      <select aria-label={`Giờ ${name}`} aria-describedby={description} value={hour} disabled={timeDisabled}
        onChange={event => changeHour(event.target.value)}>
        {!hour && <option value="">Giờ</option>}
        {hours.map(value => <option key={value} value={value} disabled={value < minHour}>{value}</option>)}
      </select>
      <select aria-label={`Phút ${name}`} aria-describedby={description} value={minute} disabled={timeDisabled || hour < minHour}
        onChange={event => onChange(`${date}T${hour}:${event.target.value}`)}>
        {!minute && <option value="">Phút</option>}
        {minutes.map(value => <option key={value} value={value} disabled={value < minMinuteForHour}>{value}</option>)}
      </select>
    </div>
    {error && <small id={messageId} className="pt-field-error" role="alert">{error}</small>}
  </div>;
}

export default function PatrolRunFields({
  draft, onChange, robots, disabled, fixedRoute, pending, snapshot, reasons, defaultName, timezone,
  earliestStart, startTimeError, onStartChange, earliestEnd, endTimeError,
}) {
  const immediate = draft.timing === 'NOW';

  return <section className="pt-composer-section">
    <h4>Giao robot và thời điểm thực hiện</h4>
    <div className="pt-form-grid">
      <label className="pt-field">Thời điểm thực hiện
        <select value={draft.timing} disabled={disabled} onChange={event => onChange({ timing: event.target.value })}>
          {!fixedRoute && <option value="NOW">Chạy ngay</option>}
          <option value="ONCE">Lịch một lần</option><option value="INTERVAL">Lịch theo khoảng thời gian</option><option value="CRON">Lịch cron</option>
        </select>
      </label>
      <label className="pt-field">Robot tuần tra
        <select required value={draft.robotId} disabled={disabled} onChange={event => onChange({ robotId: event.target.value })}>
          <option value="">Chọn robot</option>
          {robots.map(robot => <option key={robot.robotId} value={robot.robotId}>{robot.robotName || robot.robotCode} · {robotStatus[robot.status] || robot.status}</option>)}
        </select>
      </label>
      <label className="pt-field">Mức ưu tiên (0–10)
        <input type="number" required min="0" max="10" step="1" disabled={disabled} value={draft.priority} onChange={event => onChange({ priority: event.target.value })}/>
      </label>
    </div>
    {immediate && draft.robotId && !pending && <div className={`pt-readiness ${reasons.length ? '' : 'is-ready'}`} role="status">
      <Icon name={reasons.length ? 'info' : 'check'}/>
      <div><strong>{reasons.length ? 'Điều kiện chạy ngay' : 'Robot sẵn sàng nhận lượt'}</strong>
        {reasons.length > 0 && <ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        {snapshot?.navigationSession?.sessionId && <p className="pt-session-id">Phiên điều hướng · {snapshot.navigationSession.sessionId}</p>}
      </div>
    </div>}
    {!immediate && <>
      <div className="pt-form-grid">
        <label className="pt-field pt-field-full">Tên lịch
          <input type="text" maxLength="160" disabled={disabled} placeholder={defaultName} value={draft.scheduleName}
            onChange={event => onChange({ scheduleName: event.target.value })}/>
        </label>
        <PatrolDateTimeField label="Bắt đầu (giờ Việt Nam)" name="bắt đầu" value={draft.startsAt} min={earliestStart}
          disabled={disabled} required error={startTimeError} onChange={onStartChange}/>
        <PatrolDateTimeField label="Kết thúc (giờ Việt Nam)" name="kết thúc" value={draft.endsAt} min={earliestEnd}
          disabled={disabled} error={endTimeError}
          onChange={endsAt => onChange({ endsAt })}/>
        {draft.timing === 'INTERVAL' && <label className="pt-field">Khoảng lặp (giây)
          <input type="number" min="60" step="1" required disabled={disabled} value={draft.intervalSec} onChange={event => onChange({ intervalSec: event.target.value })}/>
        </label>}
        {draft.timing === 'CRON' && <label className="pt-field">Cron (6 trường)
          <input required maxLength="120" disabled={disabled} value={draft.cronExpression} onChange={event => onChange({ cronExpression: event.target.value })}/>
          <small>Giây · phút · giờ · ngày · tháng · thứ</small>
        </label>}
        <label className="pt-field">Múi giờ của lịch
          <input readOnly value={timezone}/>
        </label>
        <label className="pt-field">Khi lỡ giờ chạy
          <select disabled={disabled} value={draft.misfirePolicy} onChange={event => onChange({ misfirePolicy: event.target.value })}>
            <option value="FIRE_ONCE">Chạy bù một lần</option><option value="SKIP">Bỏ qua lượt bị lỡ</option>
          </select>
        </label>
      </div>
      <label className="pt-activation-choice"><input type="checkbox" checked={draft.activateAfterSave} disabled={disabled} onChange={event => onChange({ activateAfterSave: event.target.checked })}/> Kích hoạt lịch ngay sau khi lưu</label>
      <p className="pt-muted">Máy chủ kiểm tra kết nối và định vị của robot khi đến lượt chạy. Bạn có thể lưu lịch khi robot đang ngoại tuyến.</p>
    </>}
  </section>;
}
