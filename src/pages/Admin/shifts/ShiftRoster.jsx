import { Ban, CalendarDays, ChevronLeft, ChevronRight, CircleAlert, Ellipsis, Pencil } from 'lucide-react';
import { dateLabel, dayKey, effectiveShift, shiftActions, shiftAttendance, shiftState, timeLabel } from '../../../features/operations/staffShifts.js';

function AttendanceTime({ value }) {
  return value ? <time dateTime={value} title={dateLabel(value)}>{timeLabel(value)}</time> : <span>—</span>;
}

function Initials({ name }) {
  const words = name.trim().split(/\s+/);
  const letters = (words.length > 1 ? words.slice(-2).map(w => w[0]).join('') : name.slice(0, 2)).toLocaleUpperCase('vi');
  return <span aria-hidden="true" className="sr-avatar" data-color={letters.charCodeAt(0) % 6}>{letters}</span>;
}

function Row({ shift, room, staff, now, actions }) {
  const state = shiftState(shift, now);
  const attendance = shiftAttendance(shift);
  const allowed = shiftActions(shift, now);
  const crossesMidnight = dayKey(shift.startsAt) !== dayKey(shift.endsAt);
  const status = effectiveShift(shift, now) ? 'Đang trực' : state.label;
  const person = staff || shift.staffCode || 'Chưa có tên';
  const place = room?.roomName || shift.roomCode || 'Chưa có tên phòng';
  const code = room?.roomCode || shift.roomCode;
  return <tr className="ss-shift" data-shift-id={shift.shiftId} data-tone={state.tone}>
    <td className="sr-person"><div className="sr-line">
      <Initials name={person} /><div><b>{person}</b>{person !== shift.staffCode && <small>{shift.staffCode}</small>}</div>
    </div></td>
    <td className="sr-room"><b>{place}</b>{place !== code && <small>{code}</small>}</td>
    <td className="sr-period"><b>{shift.shiftName}</b>
      <small title={dateLabel(shift.startsAt) + ' – ' + dateLabel(shift.endsAt)}>
        {timeLabel(shift.startsAt)} – {timeLabel(shift.endsAt)}{crossesMidnight && ' (+1 ngày)'}
      </small>
    </td>
    <td className="sr-times">
      <AttendanceTime value={shift.checkedInAt} /> <span>/</span> <AttendanceTime value={shift.checkedOutAt} />
      <small>{attendance.label}</small>
    </td>
    <td className="sr-status">
      <span className={'ss-badge ss-' + state.tone}>
        {state.tone === 'warning' && <CircleAlert size={14} />}{status}
      </span>
    </td>
    <td className="sr-more">
      <div className="sr-tools">
        {actions.admin && <div className="ss-shift-actions">
          {allowed.edit && <button type="button" title="Chỉnh sửa" aria-label="Chỉnh sửa" disabled={actions.editDisabled} onClick={() => actions.edit(shift)}><Pencil size={15} /></button>}
          {allowed.cancel && <button className="sr-remove" type="button" title="Hủy ca" aria-label="Hủy ca" disabled={actions.cancelDisabled} onClick={() => actions.cancel(shift)}><Ban size={15} /></button>}
        </div>}
        <button type="button" title="Xem chi tiết" aria-label="Xem chi tiết →" onClick={() => actions.details(shift.shiftId)}><Ellipsis size={19} /></button>
      </div>
    </td>
  </tr>;
}

export default function ShiftRoster({ rows, total, loaded, error, admin, people, rooms, now, actions, clearFilters, page, pageSize, setPage }) {
  if (!loaded || !rows.length) return <div className="ss-empty" role="status">
    <CalendarDays />
    <h4>{!loaded ? (error ? 'Chưa tải được lịch trực' : 'Đang tải lịch trực…') : clearFilters ? 'Không có ca phù hợp bộ lọc' : 'Chưa có ca trực trong ngày'}</h4>
    {loaded && <p>{admin ? 'Chọn ngày khác hoặc phân ca cho nhân viên.' : 'Liên hệ quản trị viên nếu cần bổ sung lịch trực.'}</p>}
    {clearFilters && <button type="button" onClick={clearFilters}>Xóa bộ lọc</button>}
  </div>;
  const pages = Math.ceil(total / pageSize);
  const start = Math.max(0, Math.min(page - 1, pages - 3));
  return <>
    <table className="sr-table" aria-label="Danh sách ca trực">
      <thead><tr>
        <th>Nhân viên</th><th>Phòng phụ trách</th><th>Ca trực</th>
        <th>Vào / Ra</th><th>Trạng thái</th><th aria-label="Thao tác" />
      </tr></thead>
      <tbody>{rows.map(shift => <Row key={shift.shiftId} shift={shift} staff={people.get(shift.staffProfileId)}
        room={rooms.get(shift.roomId)} now={now} actions={actions} />)}</tbody>
    </table>
    <footer className="sr-page-nav sr-line">
      <span>Hiển thị <b>{page * pageSize + 1}–{page * pageSize + rows.length}</b> trong <b>{total}</b> ca trực</span>
      <div className="sr-line">
        <button type="button" aria-label="Trang trước" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft size={15} /></button>
        {Array.from({ length: Math.min(3, pages) }, (_, index) => index + start).map(n =>
          <button key={n} type="button" aria-current={n === page ? 'page' : undefined} onClick={() => setPage(n)}>{n + 1}</button>)}
        <button type="button" aria-label="Trang sau" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}><ChevronRight size={15} /></button>
      </div>
    </footer>
  </>;
}
