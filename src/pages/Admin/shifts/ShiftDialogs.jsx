import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, Check, ChevronDown, Clock3, LockKeyhole, MapPin, Moon, MoonStar, Sun, Sunrise, UserRound, X } from 'lucide-react';
import ShiftRoomPicker from './ShiftRoomPicker.jsx';
import { shiftRoomTitle } from '../../../features/operations/shiftRoomLabels.js';
import './shiftAssignment.css';
import { toast } from '../../../shared/notifications/toast.js';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { readCatalog } from '../../../features/facility/operationalCatalog.js';
import { dateLabel, dayKey, fixedShiftPeriods, roomName, SHIFT_ZONE, shiftActions, shiftAttendance, shiftFingerprint, shiftState, staffName, timeLabel, validateShift } from '../../../features/operations/staffShifts.js';

const periodIcons = [Moon, Sunrise, Sun, MoonStar];
const shiftDay = new Intl.DateTimeFormat('vi-VN', { timeZone: SHIFT_ZONE, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortDate = value => dayKey(value).split('-').reverse().slice(0, 2).join('/');

function Modal({ title, subtitle, busy, onClose, children, className = '' }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className={`ss-dialog ${className}`} aria-label={title} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="ss-dialog-head">
      {className === 'ss-assign' && <span className="ss-dialog-symbol"><CalendarPlus size={24} /></span>}
      <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      <button type="button" className="ss-icon-button" aria-label="Đóng biểu mẫu" disabled={busy} onClick={onClose}><X size={19} /></button>
    </header>
    {children}
  </dialog>;
}

export function ShiftForm({ draft, data, onClose, onSaved, onRefresh }) {
  const original = draft.row;
  const initial = original || draft.preset;
  const periods = fixedShiftPeriods(draft.day || dayKey(initial.startsAt));
  const [form, setForm] = useState(() => ({ staffProfileId: initial.staffProfileId || '', roomId: initial.roomId || '', periodStart: initial.startsAt, note: initial.note || '' }));
  const period = original ? { name: original.shiftName, startsAt: original.startsAt, endsAt: original.endsAt }
    : periods.find(p => p.startsAt === form.periodStart);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  const field = (key, value) => { setError(''); setForm(previous => ({ ...previous, [key]: value })); };
  const staff = data.staff.filter(p => p.active !== false && (!p.account?.status || p.account.status === 'ACTIVE') || p.staffProfileId === original?.staffProfileId);
  const rooms = useMemo(() => data.rooms.filter(r => r.active !== false && r.operational !== false), [data.rooms]);
  const roomOptions = useMemo(() => {
    const counts = new Map();
    const names = rooms.map(room => {
      const name = shiftRoomTitle(room);
      counts.set(name, (counts.get(name) || 0) + 1);
      return name;
    });
    return rooms.map(({ roomId, roomCode, roomType }, index) => {
      const name = names[index];
      const showCode = roomCode && roomCode !== name && (!roomCode.includes('_') || counts.get(name) > 1);
      return <option key={roomId} value={roomId}>{name}{showCode && ' · ' + roomCode}{roomType === 'SOS' && ' · Tiếp nhận SOS'}</option>;
    });
  }, [rooms]);
  const person = staff.find(row => row.staffProfileId === form.staffProfileId);
  const initials = person && staffName(person).trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toLocaleUpperCase('vi');
  useEffect(() => {
    if (form.roomId && !rooms.some(room => room.roomId === form.roomId)) setForm(previous => ({ ...previous, roomId: '' }));
  }, [rooms, form.roomId]);
  const submit = async event => {
    event.preventDefault(); if (lock.current) return;
    setError('');
    if (!staff.some(row => row.staffProfileId === form.staffProfileId)) {
      setError('Nhân viên không còn trong danh sách. Hãy chọn lại nhân viên trực.');
      return;
    }
    if (!period) { setError('Hãy chọn ca trực trong danh sách có sẵn.'); return; }
    const body = { staffProfileId: form.staffProfileId, roomId: form.roomId, shiftName: period.name, startsAt: period.startsAt, endsAt: period.endsAt, note: form.note.trim() || null,
      slots: (original?.slots || []).map(s => ({ sequenceNo: s.sequenceNo, startsAt: s.startsAt, endsAt: s.endsAt, status: s.status, note: s.note ?? null })),
      ...(!original ? { shiftCode: initial.shiftCode } : {}),
    };
    const invalid = validateShift(body, data.shifts, original, Date.now());
    if (invalid) { setError(invalid); return; }
    lock.current = true; setBusy(true);
    try {
      const currentRooms = await readCatalog('GET /api/v1/rooms');
      if (!currentRooms.some(room => room.roomId === body.roomId)) { onRefresh(); throw Error('Phòng không còn thuộc bản đồ đang hoạt động. Chọn lại phòng trước khi phân ca.'); }
      if (original) {
        const current = await callBackend('GET /api/v1/admin/shifts/{shiftId}', { path: { shiftId: original.shiftId } });
        if (current.status !== 'PLANNED' || shiftFingerprint(current) !== shiftFingerprint(original)) { onRefresh(); throw Error('Ca trực đã thay đổi. Đóng biểu mẫu và mở lại để xem dữ liệu mới nhất.'); }
      }
      const currentError = validateShift(body, data.shifts, original, Date.now());
      if (currentError) { setError(currentError); return; }
      const saved = await callBackend(original ? 'PUT /api/v1/admin/shifts/{shiftId}' : 'POST /api/v1/admin/shifts', { path: original ? { shiftId: original.shiftId } : {}, body });
      onSaved(saved, original ? 'Đã cập nhật ca trực.' : 'Đã phân ca.', original ? undefined : 'Đến giờ, nhân viên cần check-in trên ứng dụng để nhận việc và SOS.');
    } catch (cause) { toast.error('Không lưu được ca trực.', cause.message); }
    finally { lock.current = false; setBusy(false); }
  };
  const now = Date.now();
  const started = !original && period?.start <= now && period?.end > now;
  return <Modal className="ss-assign" title={original ? 'Chỉnh sửa ca trực' : 'Phân ca trực'}
    subtitle={shiftDay.format(new Date(initial.startsAt))} busy={busy} onClose={onClose}>
    <form onSubmit={submit}>
      <fieldset disabled={busy} className="ss-assign-body">
        <div className="ss-assign-fields">
          <label>
            <span>Nhân viên trực <i>*</i></span>
            <span className="ss-choice">
              <span className="ss-staff-avatar" aria-hidden="true">{initials || <UserRound size={17} />}</span>
              <select required aria-label="Nhân viên trực *" value={form.staffProfileId} onChange={e => field('staffProfileId', e.target.value)}>
                <option value="">Chọn nhân viên</option>
                {staff.map(p => <option key={p.staffProfileId} value={p.staffProfileId}>
                  {staffName(p)}{p.staffCode && ' · ' + p.staffCode}{p.active === false || p.account?.status && p.account.status !== 'ACTIVE' ? ' · Không hoạt động' : ''}
                </option>)}
              </select>
              <ChevronDown size={16} />
            </span>
          </label>
          {original ? <div className="ss-assigned-period">
            <span>Ca đã phân</span><strong>{original.shiftName}</strong>
            <small>Giữ nguyên thời gian ca đã lưu khi điều chỉnh phân công.</small>
          </div> : <fieldset className="ss-periods">
            <legend>Ca trực <i>*</i> <small>Giờ Việt Nam (UTC+7)</small></legend>
            <div>{periods.map((p, index) => {
              const Icon = periodIcons[index], past = p.end <= now;
              return <label key={p.startsAt} className="ss-period">
                <input type="radio" name="period" aria-label={p.name} value={p.startsAt} checked={p.startsAt === form.periodStart}
                  onChange={e => field('periodStart', e.target.value)} disabled={past} />
                <span><Icon size={17} />{p.name}{past && <LockKeyhole size={14} />}</span>
                <small>{timeLabel(p.start)} – {timeLabel(p.end)}{dayKey(p.start) !== dayKey(p.end) && <em> (+1 ngày)</em>}</small>
              </label>;
            })}</div>
          </fieldset>}
          <label>
            <span>Phòng phụ trách <i>*</i></span>
            <span className="ss-choice">
              <MapPin size={18} />
              <select required aria-label="Phòng phụ trách *" value={form.roomId} onChange={e => field('roomId', e.target.value)}>
                <option value="">Chọn phòng</option>
                {roomOptions}
              </select>
              <ChevronDown size={16} />
            </span>
          </label>
          <label className="ss-handover">
            <span>Ghi chú bàn giao <small>(tùy chọn)</small></span>
            <textarea rows={4} maxLength={4000} value={form.note} onChange={e => field('note', e.target.value)} placeholder="Nhập nội dung cần lưu ý cho người trực…" />
          </label>
          {!!original?.slots?.length && <details className="ss-advanced">
            <summary>Khung giờ con đã lưu <span>{original.slots.length} khung</span></summary>
            <p>Các khung giờ con được giữ nguyên khi điều chỉnh phân công.</p>
            <ul>{original.slots.map(s => <li key={s.slotId || s.sequenceNo}>{dateLabel(s.startsAt)} → {dateLabel(s.endsAt)} · {s.status}</li>)}</ul>
          </details>}
        </div>
        <ShiftRoomPicker rooms={rooms} roomId={form.roomId} onChange={id => field('roomId', id)}
          period={period} shifts={data.shifts} staff={data.staff} disabled={busy} />
      </fieldset>
      {error && <p role="alert" className="ss-notice ss-notice-error">{error}</p>}
      <footer className="ss-dialog-footer">
        {period && <div className="ss-assign-time" aria-label="Thời gian cố định của ca">
          <span><Clock3 size={17} />Thời gian trực</span>
          <strong>{timeLabel(period.startsAt)} ngày {shortDate(period.startsAt)} → {timeLabel(period.endsAt)} ngày {shortDate(period.endsAt)}</strong>
          {started && <small>Ca đang diễn ra. Nhân viên cần check-in trên ứng dụng.</small>}
        </div>}
        <button type="button" disabled={busy} onClick={onClose}>Hủy</button>
        <button className="ss-primary" disabled={busy} type="submit"><Check size={18} />{busy ? 'Đang lưu…' : original ? 'Lưu thay đổi' : 'Lưu ca trực'}</button>
      </footer>
    </form>
  </Modal>;
}

export function ShiftCancellation({ shift, onClose, onSaved, onRefresh }) {
  const title = 'Hủy ca trực';
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [note, setNote] = useState('');
  const lock = useRef(false);
  const submit = async event => {
    event.preventDefault(); if (lock.current) return;
    setError('');
    const reason = note.trim();
    if (!reason) { setError('Vui lòng nhập lý do hủy ca.'); return; }
    lock.current = true; setBusy(true);
    try {
      const current = await callBackend('GET /api/v1/admin/shifts/{shiftId}', { path: { shiftId: shift.shiftId } });
      if (shiftFingerprint(current) !== shiftFingerprint(shift) || !shiftActions(current, Date.now()).cancel) { onRefresh(); throw Error('Ca trực đã thay đổi hoặc không còn phù hợp thời gian thao tác. Đóng hộp thoại để kiểm tra lại.'); }
      const combinedNote = [current.note, `[${title}] ${reason}`].filter(Boolean).join('\n');
      if (combinedNote?.length > 4000) throw Error('Tổng ghi chú vượt quá 4.000 ký tự. Hãy rút gọn lý do trước khi xác nhận.');
      const saved = await callBackend('POST /api/v1/admin/shifts/{shiftId}/transition', { path: { shiftId: shift.shiftId }, body: { status: 'CANCELLED', note: combinedNote } });
      onSaved(saved, `${title} thành công.`);
    } catch (cause) { toast.error('Không hủy được ca trực.', cause.message); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Modal title={title} busy={busy} onClose={onClose}>
    <div className="ss-action-summary"><strong>{shift.shiftName}</strong><span>{dateLabel(shift.startsAt)} → {dateLabel(shift.endsAt)}</span></div>
    <p className="ss-action-description">Ca sẽ ngừng hiệu lực và được giữ trong lịch sử. Kiểm tra lại phần giờ còn thiếu người sau khi hủy.</p>
    <form onSubmit={submit}><label className="ss-form-label">Lý do *<textarea rows={3} maxLength={4000} value={note} disabled={busy} onChange={e => setNote(e.target.value)} /></label>
      {error && <p role="alert" className="ss-notice ss-notice-error">{error}</p>}
      <footer className="ss-dialog-footer"><button type="button" disabled={busy} onClick={onClose}>Quay lại</button><button type="submit" disabled={busy} className="ss-danger">{busy ? 'Đang cập nhật…' : title}</button></footer>
    </form>
  </Modal>;
}

export function ShiftDetails({ shift, data, now, onClose }) {
  const person = data.staff.find(p => p.staffProfileId === shift.staffProfileId), room = data.rooms.find(r => r.roomId === shift.roomId);
  const state = shiftState(shift, now), attendance = shiftAttendance(shift);
  return <Modal title="Chi tiết ca trực" subtitle={shift.shiftName} onClose={onClose}>
    <div className="ss-detail-status"><span className={`ss-badge ss-${state.tone}`}>{state.label}</span><span className={`ss-badge ss-${attendance.tone}`}>{attendance.label}</span></div>
    <dl className="ss-facts"><div><dt>Người trực</dt><dd>{person ? staffName(person) : shift.staffCode}</dd></div><div><dt>Phòng phụ trách</dt><dd>{room ? roomName(room) : shift.roomCode}</dd></div><div><dt>Bắt đầu</dt><dd>{dateLabel(shift.startsAt)}</dd></div><div><dt>Kết thúc</dt><dd>{dateLabel(shift.endsAt)}</dd></div><div><dt>Check-in</dt><dd>{shift.checkedInAt ? dateLabel(shift.checkedInAt) : 'Chưa ghi nhận'}</dd></div><div><dt>Check-out</dt><dd>{shift.checkedOutAt ? dateLabel(shift.checkedOutAt) : 'Chưa ghi nhận'}</dd></div></dl>
    <section className="ss-detail-note"><h3>Ghi chú bàn giao</h3><p>{shift.note || 'Chưa có ghi chú.'}</p></section>
    <details className="ss-advanced"><summary>Mã tra cứu và khung giờ con</summary><p>Mã ca: {shift.shiftCode}</p>{shift.slots?.length ? <ul>{shift.slots.map(s => <li key={s.slotId}>{dateLabel(s.startsAt)} → {dateLabel(s.endsAt)} · {{ AVAILABLE: 'Sẵn sàng', BLOCKED: 'Tạm khóa', CLOSED: 'Đã đóng' }[s.status] || s.status}{s.note && ` · ${s.note}`}</li>)}</ul> : <p>Ca này không có khung giờ con.</p>}</details>
    <footer className="ss-dialog-footer"><button type="button" onClick={onClose}>Đóng</button></footer>
  </Modal>;
}
