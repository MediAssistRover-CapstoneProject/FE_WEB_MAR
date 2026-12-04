import { getSession } from '../../../shared/session/session.js';
import ShiftCalendar from './ShiftCalendar.jsx';

export default function StaffShiftsPage() {
  const role = getSession()?.account?.role;
  if (!['ADMIN', 'STAFF'].includes(role)) return <p>Tài khoản này không có quyền xem lịch trực.</p>;
  return <ShiftCalendar key={role} role={role} />;
}
