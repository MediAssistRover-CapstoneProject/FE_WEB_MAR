import { ArrowRight, ChevronLeft, ChevronRight, ClockAlert } from 'lucide-react';
import { dayKey, fixedShiftPeriods, shiftStatus, shiftsOnDay, timeLabel } from '../../../features/operations/staffShifts.js';
import ShiftIllustration from './ShiftIllustration.jsx';

const dateAt = (year, month, day) => new Date(Date.UTC(year, month, day));
const asDate = date => date.toISOString().slice(0, 10);

function CurrentPeriod({ now, shifts, people, showWaiting }) {
  const period = fixedShiftPeriods(dayKey(now)).find(p => p.start <= now && p.end > now);
  const live = shifts.filter(s => shiftStatus(s) !== 'CANCELLED' && Date.parse(s.startsAt) <= now && Date.parse(s.endsAt) > now);
  const waiting = live.filter(s => !s.checkedInAt && !s.checkedOutAt && shiftStatus(s) !== 'COMPLETED');
  const arrived = live.filter(s => Date.parse(s.checkedInAt) <= now).length;
  const [first] = waiting;
  return <section className="ss-panel sr-now">
    <div className="sr-banner">
      <ShiftIllustration night={period.name === 'Ca tối' || period.name === 'Ca đêm'} />
      <div>
        <span className="sr-live-label">Đang diễn ra</span>
        <h3>{period.name}</h3>
        <time>{timeLabel(period.start)} – {timeLabel(period.end)}</time>
      </div>
    </div>
    <div className="sr-progress">
      {live.length ? <>
        <div className="sr-line"><span>Đã check-in</span><strong>{arrived}/{live.length} ca</strong></div>
        <progress max={live.length} value={arrived} aria-label="Số ca đã check-in" />
        {first ? <button type="button" className="sr-late" onClick={showWaiting}>
          <ClockAlert size={19} />
          <span>{waiting.length} ca chưa check-in
            <small>{people.get(first.staffProfileId) || first.staffCode} · {first.roomCode}{waiting.length > 1 && '…'}</small>
          </span>
          <ArrowRight size={16} />
        </button> : <p>Không có ca đang chờ check-in.</p>}
      </> : <p>Chưa có ca được phân trong khung giờ hiện tại.</p>}
    </div>
  </section>;
}

export default function ShiftMonth({ selected, selectDay, today, scoped, now, shifts, people, showWaiting }) {
  const [year, month] = selected.split('-').map(Number);
  const first = dateAt(year, month - 1, 1);
  const offset = (first.getUTCDay() + 6) % 7;
  const weeks = Math.ceil((dateAt(year, month, 0).getUTCDate() + offset) / 7);
  const moveMonth = delta => selectDay(asDate(dateAt(year, month - 1 + delta, 1)));
  return <aside className="sr-sidebar">
    <section className="ss-panel sr-month" aria-label="Lịch ca trực theo tháng">
      <div className="sr-line">
        <h3>Tháng {month} năm {year}</h3>
        <button type="button" aria-label="Tháng trước" onClick={() => moveMonth(-1)}><ChevronLeft size={18} /></button>
        <button type="button" aria-label="Tháng sau" onClick={() => moveMonth(1)}><ChevronRight size={18} /></button>
      </div>
      <div className="sr-grid">
        {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map(d => <strong key={d}>{d}</strong>)}
        {Array.from({ length: weeks * 7 }, (_, index) => {
          const date = dateAt(year, month - 1, 1 + index - offset);
          const day = asDate(date);
          const count = shiftsOnDay(scoped, day).filter(s => shiftStatus(s) !== 'CANCELLED').length;
          const label = day + ', ' + (shifts === null ? 'chưa tải' : count + ' ca trực');
          return <button type="button" key={day} aria-label={label} title={label}
            className={date.getUTCMonth() !== month - 1 ? 'sr-other' : ''}
            aria-pressed={selected === day} aria-current={day === today ? 'date' : undefined}
            onClick={() => selectDay(day)}>
            {date.getUTCDate()}{count > 0 && <i />}
          </button>;
        })}
      </div>
      <div className="sr-line sr-month-foot">
        <span title="Theo phòng và từ khóa đã chọn, trừ các ca đã hủy"><i />Có ca trực</span>
        <button type="button" className="ss-text-button" onClick={() => selectDay(today)}>Về hôm nay</button>
      </div>
    </section>
    {shifts !== null && <CurrentPeriod now={now} shifts={shifts} people={people} showWaiting={showWaiting} />}
  </aside>;
}
