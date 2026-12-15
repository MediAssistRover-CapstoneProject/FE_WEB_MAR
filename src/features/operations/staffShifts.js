export const SHIFT_ZONE = 'Asia/Ho_Chi_Minh';
export const staffName = person => person?.account?.fullName || person?.fullName || person?.staffCode || 'Chưa có tên';
export const roomName = room => room?.roomName || room?.roomCode || 'Chưa có tên phòng';
export const DAY_MS = 86400000;
export const HOUR_MS = 3600000;
export const SHIFT_STATUSES = { PLANNED: 'Đã lên lịch', ACTIVE: 'Đã kích hoạt', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy' };
export const dayKey = value => new Intl.DateTimeFormat('sv-SE', { timeZone: SHIFT_ZONE }).format(new Date(value));
export const dayStart = day => Date.parse(`${day}T00:00:00+07:00`);
export const timeLabel = value => new Intl.DateTimeFormat('vi-VN', { timeZone: SHIFT_ZONE, hour: '2-digit', minute: '2-digit' }).format(new Date(value));
export const dateLabel = value => new Intl.DateTimeFormat('vi-VN', { timeZone: SHIFT_ZONE, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
export const overlaps = (a, b, start, end) => Date.parse(a) < end && Date.parse(b) > start;
export const shiftsOnDay = (shifts, day) => shifts.filter(s => overlaps(s.startsAt, s.endsAt, dayStart(day), dayStart(day) + DAY_MS));
// Older responses can retain ACTIVE after checkout; attendance still ends the shift.
export const shiftStatus = shift => shift.status === 'ACTIVE' && shift.checkedOutAt ? 'COMPLETED' : shift.status;
export const effectiveShift = (shift, now) => shift.status === 'ACTIVE' && Date.parse(shift.checkedInAt) <= now && !shift.checkedOutAt && Date.parse(shift.startsAt) <= now && Date.parse(shift.endsAt) > now;

export function shiftAttendance(shift) {
  if (shift.checkedOutAt) return { label: 'Đã check-out', tone: 'violet' };
  if (shift.checkedInAt) return { label: 'Đã check-in', tone: 'green' };
  return { label: 'Chưa check-in', tone: 'muted' };
}

export function shiftState(shift, now) {
  const status = shiftStatus(shift);
  if (status === 'PLANNED' && Date.parse(shift.endsAt) <= now) return { label: 'Quá giờ · chưa check-in', tone: 'warning' };
  if (status === 'PLANNED' && Date.parse(shift.startsAt) <= now) return { label: 'Đến giờ · chờ check-in', tone: 'warning' };
  if (status === 'ACTIVE' && Date.parse(shift.endsAt) <= now) return { label: shift.checkedInAt ? 'Hết giờ · chờ check-out' : 'Hết giờ · chưa check-in', tone: 'warning' };
  if (status === 'ACTIVE' && Date.parse(shift.startsAt) > now) return { label: 'Đã kích hoạt · chưa đến giờ', tone: 'warning' };
  return { label: SHIFT_STATUSES[status] || status, tone: { PLANNED: 'blue', ACTIVE: 'green', COMPLETED: 'violet', CANCELLED: 'muted' }[status] || 'muted' };
}

export function shiftActions(shift, now) {
  const status = shiftStatus(shift);
  return {
    edit: status === 'PLANNED' && Date.parse(shift.endsAt) > now,
    cancel: status === 'PLANNED' || status === 'ACTIVE',
  };
}

export function displayBlocks(day, hours = 6) {
  const start = dayStart(day);
  const length = [4, 6, 8, 12].includes(hours) ? hours : 6;
  return Array.from({ length: 24 / length }, (_, index) => ({
    name: length === 6 ? ['Đêm', 'Sáng', 'Chiều', 'Tối'][index] : `Khung ${index + 1}`,
    start: start + index * length * HOUR_MS,
    end: start + (index + 1) * length * HOUR_MS,
  }));
}

// Assignment periods are independent of the coverage display scale.
export function fixedShiftPeriods(day) {
  return displayBlocks(day, 6).map(period => ({ ...period, name: `Ca ${period.name.toLocaleLowerCase('vi')}`, startsAt: new Date(period.start).toISOString(), endsAt: new Date(period.end).toISOString() }));
}

export function isFixedShiftPeriod(shift) {
  if (!Number.isFinite(Date.parse(shift.startsAt)) || !Number.isFinite(Date.parse(shift.endsAt))) return false;
  return fixedShiftPeriods(dayKey(shift.startsAt)).some(period => period.start === Date.parse(shift.startsAt) && period.end === Date.parse(shift.endsAt));
}

function coveragePeriod(shift, start, end, now) {
  const status = shiftStatus(shift);
  if (!['PLANNED', 'ACTIVE', 'COMPLETED'].includes(status)) return null;
  const started = Date.parse(shift.startsAt);
  const from = Math.max(start, started);
  let to = Math.min(end, Date.parse(shift.endsAt));
  if (status === 'COMPLETED') {
    // Prefer actual checkout; admin-ended shifts use the transition timestamp.
    const checkedOut = Date.parse(shift.checkedOutAt), updated = Date.parse(shift.updatedAt);
    const completedAt = checkedOut >= started ? checkedOut : updated >= started ? updated : to;
    to = Math.min(to, now, completedAt);
  }
  return from < to ? { from, to, shift } : null;
}

// Union intervals: multiple staff covering the same room must not inflate coverage.
function mergeCoverage(periods, start, end) {
  periods.sort((a, b) => a.from - b.from);
  let cursor = start;
  const gaps = [];
  for (const { from, to } of periods) {
    if (from > cursor) gaps.push({ start: cursor, end: from });
    cursor = Math.max(cursor, to);
  }
  if (cursor < end) gaps.push({ start: cursor, end });
  const missing = gaps.reduce((sum, gap) => sum + gap.end - gap.start, 0);
  return { gaps, coveredMs: end - start - missing, ratio: (end - start - missing) / (end - start), state: missing === 0 ? 'full' : missing === end - start ? 'empty' : 'partial' };
}

export function roomCoverage(shifts, roomId, start, end, now = Date.now()) {
  const periods = shifts.filter(shift => shift.roomId === roomId)
    .map(shift => coveragePeriod(shift, start, end, now)).filter(Boolean);
  return mergeCoverage(periods, start, end);
}

// Use the same covered intervals in the map, room list and daily coverage view.
export function assignmentCoverage(rooms, shifts, staff, start, end, now = Date.now()) {
  const people = new Map(staff.map(person => [person.staffProfileId, staffName(person)]));
  const byRoom = new Map();
  for (const shift of shifts) {
    const period = coveragePeriod(shift, start, end, now);
    if (!period) continue;
    if (!byRoom.has(shift.roomId)) byRoom.set(shift.roomId, []);
    byRoom.get(shift.roomId).push(period);
  }
  return new Map(rooms.map(room => {
    const periods = byRoom.get(room.roomId) || [];
    const names = [...new Set(periods.map(({ shift }) => people.get(shift.staffProfileId) || shift.staffCode).filter(Boolean))];
    return [room.roomId, { ...mergeCoverage(periods, start, end), names }];
  }));
}

export function shiftFingerprint(shift) {
  return JSON.stringify([shift.shiftId, shift.updatedAt, shift.status, shift.staffProfileId, shift.roomId, shift.shiftName, shift.startsAt, shift.endsAt, shift.checkedInAt, shift.checkedOutAt, shift.note, shift.slots]);
}

export function validateShift(body, shifts, original, now) {
  const start = Date.parse(body.startsAt), end = Date.parse(body.endsAt);
  if (!body.staffProfileId || !body.roomId || !body.shiftName.trim()) return 'Chọn người trực, phòng và nhập tên ca.';
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return 'Giờ kết thúc phải sau giờ bắt đầu.';
  if (end <= now) return 'Không thể lưu ca đã kết thúc. Hãy chọn lại thời gian.';
  if (!original && !isFixedShiftPeriod(body)) return 'Ca phân mới phải đúng khung giờ cố định. Hãy chọn lại ca trực.';
  if (original && (start !== Date.parse(original.startsAt) || end !== Date.parse(original.endsAt) || body.shiftName !== original.shiftName)) return 'Khi điều chỉnh phân công, tên ca và giờ trực phải giữ nguyên theo ca đã lưu.';
  if (shifts.some(s => s.shiftId !== original?.shiftId && s.staffProfileId === body.staffProfileId && ['PLANNED', 'ACTIVE'].includes(shiftStatus(s)) && overlaps(s.startsAt, s.endsAt, start, end))) return 'Nhân viên đã có ca trùng giờ. Hãy chọn người hoặc thời gian khác.';
  const slots = [...body.slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const sequences = new Set();
  let previousEnd = start;
  for (const slot of slots) {
    const from = Date.parse(slot.startsAt), to = Date.parse(slot.endsAt);
    if (!Number.isInteger(slot.sequenceNo) || slot.sequenceNo < 1 || sequences.has(slot.sequenceNo)) return 'Thứ tự khung giờ con phải là số nguyên dương và không trùng nhau.';
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to || from < start || to > end) return 'Mỗi khung giờ con phải nằm trong ca và có giờ kết thúc sau giờ bắt đầu.';
    if (from < previousEnd) return 'Các khung giờ con không được trùng nhau.';
    sequences.add(slot.sequenceNo); previousEnd = to;
  }
  return '';
}
