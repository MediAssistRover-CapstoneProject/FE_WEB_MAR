import { useEffect, useMemo, useState } from 'react';
import { toast } from '../../../shared/notifications/toast.js';
import { readCatalog } from '../../../features/facility/operationalCatalog.js';
import { DAY_MS, SHIFT_STATUSES, dayKey, dayStart, effectiveShift, fixedShiftPeriods, roomName, shiftState, shiftStatus, shiftsOnDay, staffName, timeLabel } from '../../../features/operations/staffShifts.js';
import { ShiftCancellation, ShiftDetails, ShiftForm } from './ShiftDialogs.jsx';
import {
  ArrowDownWideNarrow, Building2, CalendarDays, ChevronLeft, ChevronRight, Clock3, CloudCheck,
  Globe, Grid2X2, List, ListFilter, Plus, RefreshCw, Search, TriangleAlert, UserRoundCheck,
} from 'lucide-react';
import ShiftCoverage from './ShiftCoverage.jsx';
import ShiftMonth from './ShiftMonth.jsx';
import ShiftRoster from './ShiftRoster.jsx';
import './shiftCalendar.css';
import './shiftRoster.css';

const HOURS_KEY = 'mar.shift-calendar.display-hours';
const PAGE_SIZE = 8;
const savedHours = () => { try { const value = Number(localStorage.getItem(HOURS_KEY)); return [4, 6, 8, 12].includes(value) ? value : 6; } catch { return 6; } };

const dayTitle = day => new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
}).format(dayStart(day));

function matchesStatus(shift, status, now) {
  switch (status) {
    case '': return true;
    case 'ASSIGNED': return shift.status !== 'CANCELLED';
    case 'ATTENTION': return shiftState(shift, now).tone === 'warning';
    case 'ON_DUTY': return effectiveShift(shift, now);
    case 'UPCOMING': return shift.status === 'PLANNED' && Date.parse(shift.startsAt) > now;
    case 'PENDING': return !shift.checkedInAt && !shift.checkedOutAt && ['PLANNED', 'ACTIVE'].includes(shift.status)
      && Date.parse(shift.startsAt) <= now && Date.parse(shift.endsAt) > now;
    default: return shiftStatus(shift) === status;
  }
}

function priority(shift, now) {
  if (matchesStatus(shift, 'ATTENTION', now)) return 0;
  if (effectiveShift(shift, now)) return 1;
  return ['PLANNED', 'ACTIVE'].includes(shiftStatus(shift)) ? 2 : 3;
}

export default function ShiftCalendar({ role }) {
  const admin = role === 'ADMIN';
  const [now, setNow] = useState(Date.now()), [selected, setSelected] = useState(() => dayKey(Date.now()));
  const [hours, setHours] = useState(savedHours), [prioritize, setPrioritize] = useState(true);
  const [revision, setRevision] = useState(0), [tick, setTick] = useState(0), [auto, setAuto] = useState(true);
  const [data, setData] = useState({ shifts: null, staff: [], rooms: [] });
  const [refreshing, setRefreshing] = useState(true), [catalogsReady, setCatalogsReady] = useState(!admin);
  const [error, setError] = useState(''), [catalogError, setCatalogError] = useState(''), [loadedAt, setLoadedAt] = useState(null);
  const [roomId, setRoomId] = useState(''), [search, setSearch] = useState(''), [status, setStatus] = useState(''), [page, setPage] = useState(0), [tab, setTab] = useState('list');
  const [draft, setDraft] = useState(null), [detailId, setDetailId] = useState(null), [shiftToCancel, setShiftToCancel] = useState(null);
  const today = dayKey(now), refresh = () => setRevision(n => n + 1);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!auto) return;
    const synchronize = () => { if (document.visibilityState === 'visible') { setNow(Date.now()); setTick(n => n + 1); } };
    const timer = setInterval(synchronize, 30000);
    window.addEventListener('focus', synchronize);
    document.addEventListener('visibilitychange', synchronize);
    return () => { clearInterval(timer); window.removeEventListener('focus', synchronize); document.removeEventListener('visibilitychange', synchronize); };
  }, [auto]);
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    Promise.allSettled(['GET /api/v1/admin/staff', 'GET /api/v1/rooms'].map(key => readCatalog(key, { signal: controller.signal }))).then(results => {
      if (controller.signal.aborted) return;
      setData(previous => ({ ...previous, staff: results[0].status === 'fulfilled' ? results[0].value : previous.staff, rooms: results[1].status === 'fulfilled' ? results[1].value : previous.rooms }));
      const ready = results.every(r => r.status === 'fulfilled');
      setCatalogsReady(ready); setCatalogError(ready ? '' : 'Chưa tải đủ danh mục nhân viên/phòng. Bạn vẫn có thể xem ca; hãy tải lại trước khi phân hoặc sửa ca.');
    });
    return () => controller.abort();
  }, [admin, revision, tick]);
  useEffect(() => {
    const controller = new AbortController(); setRefreshing(true);
    readCatalog(admin ? 'GET /api/v1/admin/shifts' : 'GET /api/v1/staff/shifts', { signal: controller.signal }).then(shifts => {
      if (controller.signal.aborted) return;
      setData(previous => ({ ...previous, shifts })); setError(''); setLoadedAt(Date.now()); setNow(Date.now());
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message || 'Không tải được lịch trực.'); })
      .finally(() => { if (!controller.signal.aborted) setRefreshing(false); });
    return () => controller.abort();
  }, [admin, revision, tick]);
  useEffect(() => setPage(0), [selected, roomId, search, status, prioritize]);
  useEffect(() => { if (roomId && !data.rooms.some(room => room.roomId === roomId)) setRoomId(''); }, [data.rooms, roomId]);
  const people = useMemo(() => new Map(data.staff.map(p => [p.staffProfileId, staffName(p)])), [data.staff]);
  const rooms = useMemo(() => new Map(data.rooms.map(r => [r.roomId, r])), [data.rooms]);
  // Room coverage is calculated across all employees, regardless of list filters.
  const term = tab === 'list' ? search.trim().toLocaleLowerCase('vi') : '';
  const scoped = useMemo(() => (data.shifts || []).filter(s => {
    if (roomId && s.roomId !== roomId) return false;
    const room = rooms.get(s.roomId);
    return !term || [s.shiftName, s.shiftCode, s.staffCode, s.roomCode, people.get(s.staffProfileId), room?.roomName, room?.roomCode]
      .join(' ').toLocaleLowerCase('vi').includes(term);
  }), [data.shifts, roomId, term, people, rooms]);
  const daily = shiftsOnDay(scoped, selected);
  const filtered = daily.filter(s => matchesStatus(s, status, now)).sort((a, b) =>
    (prioritize && priority(a, now) - priority(b, now)) || Date.parse(a.startsAt) - Date.parse(b.startsAt)
    || String(a.shiftId).localeCompare(String(b.shiftId)));
  const safePage = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const activeRooms = data.rooms.filter(r => r.active !== false && (!roomId || r.roomId === roomId));
  const detail = data.shifts?.find(s => s.shiftId === detailId);
  const canCreate = admin && catalogsReady && data.shifts !== null && !error && dayStart(selected) + DAY_MS > now;
  const create = (period, presetRoomId = roomId) => {
    const current = Date.now();
    const anchor = Math.max(period?.start ?? dayStart(selected), current);
    const periods = fixedShiftPeriods(selected);
    const target = periods.find(block => block.start <= anchor && block.end > anchor) || periods.find(block => block.start > anchor);
    if (!target) return;
    if (!canCreate) return;
    setDraft({ day: selected, preset: { roomId: presetRoomId, shiftCode: `SHIFT-${crypto.randomUUID().toUpperCase()}`, shiftName: target.name, startsAt: target.startsAt, endsAt: target.endsAt, slots: [] } });
  };
  const saved = (shift, message, detail) => {
    setDraft(null); setShiftToCancel(null); toast.success(message, detail);
    setData(previous => ({ ...previous, shifts: [...(previous.shifts || []).filter(s => s.shiftId !== shift.shiftId), shift] }));
    refresh();
  };

  const openList = filter => {
    if (tab !== 'list') setSearch('');
    setTab('list');
    setStatus(filter);
    setPage(0);
  };
  const clear = () => { setRoomId(''); setSearch(''); setStatus(''); };
  const showWaiting = () => { clear(); setSelected(today); openList('PENDING'); };
  const roomFilter = admin && <label className="sr-input">
    <Building2 size={16} />
    <select aria-label="Phòng phụ trách" value={roomId} onChange={e => setRoomId(e.target.value)}>
      <option value="">Tất cả phòng</option>
      {data.rooms.map(room => <option value={room.roomId} key={room.roomId}>
        {roomName(room)}{room.active === false ? ' · Ngừng hoạt động' : ''}
      </option>)}
    </select>
  </label>;
  const current = selected === today;
  const metrics = [
    ['Ca trong ngày', 'ASSIGNED', CalendarDays, 'blue'],
    current ? ['Đang trực lúc này', 'ON_DUTY', UserRoundCheck, 'green'] : ['Ca đang kích hoạt', 'ACTIVE', UserRoundCheck, 'green'],
    selected >= today ? ['Sắp tới', 'UPCOMING', Clock3, 'violet'] : ['Hoàn tất', 'COMPLETED', Clock3, 'violet'],
    ['Cần kiểm tra', 'ATTENTION', TriangleAlert, 'amber'],
  ];
  const changeTab = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = !admin || event.key === 'Home' ? 'list' : event.key === 'End' || tab === 'list' ? 'coverage' : 'list';
    setTab(next);
    event.currentTarget.querySelector('#ss-' + next + '-tab')?.focus();
  };
  return <section className="ss-page ss-roster" aria-label={admin ? 'Quản lý ca trực' : 'Ca trực của tôi'}>
    <header className="sr-heading sr-line">
      <h2>{admin ? 'Quản lý ca trực' : 'Ca trực của tôi'}</h2>
      <div className="sr-line sr-controls">
        <label className="sr-line"><input type="checkbox" aria-label="Tự đồng bộ mỗi 30 giây" checked={auto} onChange={e => setAuto(e.target.checked)} />Tự đồng bộ</label>
        <button type="button" disabled={refreshing} onClick={refresh}><RefreshCw size={16} />{refreshing && !loadedAt ? 'Đang tải…' : 'Tải lại'}</button>
        {admin && <button type="button" className="ss-primary" disabled={!canCreate} onClick={() => create()}><Plus size={18} />Phân ca</button>}
      </div>
    </header>
    {error && <p className="ss-notice ss-notice-error" role="alert">{error} {loadedAt && 'Đang giữ dữ liệu lần tải trước. Hãy tải lại trước khi thao tác.'}<button type="button" onClick={refresh}>Thử lại</button></p>}
    {catalogError && <p className="ss-notice ss-notice-warning" role="status">{catalogError}</p>}
    <div className="ss-metrics" aria-label="Tóm tắt ngày đang chọn">
      {metrics.map(([label, filter, Icon, tone]) => <button type="button" key={filter}
        className={'ss-metric ss-metric-' + tone} aria-pressed={status === filter && tab === 'list'}
        onClick={() => openList(status === filter && tab === 'list' ? '' : filter)}>
        <span><Icon size={24} /></span>
        <div><p>{label}</p><strong>{data.shifts === null ? '—' : daily.filter(s => matchesStatus(s, filter, now)).length}</strong></div>
        <ChevronRight size={17} />
      </button>)}
    </div>
    <div className="sr-layout">
      <ShiftMonth selected={selected} selectDay={setSelected} today={today} scoped={scoped} now={now}
        shifts={data.shifts} people={people} showWaiting={showWaiting} />
      <section className="ss-panel sr-day" aria-label="Chi tiết ngày trực">
        <div className="sr-toolbar sr-line">
          <div className="ss-tabs" role="tablist" aria-label="Chế độ xem lịch" onKeyDown={changeTab}>
            <button role="tab" id="ss-list-tab" tabIndex={tab === 'list' ? 0 : -1} aria-controls="ss-list-panel" aria-selected={tab === 'list'} onClick={() => setTab('list')}>
              <List size={18} />Danh sách ca <span>{filtered.length}</span>
            </button>
            {admin && <button role="tab" id="ss-coverage-tab" tabIndex={tab === 'coverage' ? 0 : -1} aria-controls="ss-coverage-panel" aria-selected={tab === 'coverage'} onClick={() => setTab('coverage')}>
              <Grid2X2 size={16} />Độ phủ phòng
            </button>}
          </div>
          <div className="sr-line sr-date">
            <button aria-label="Ngày trước" onClick={() => setSelected(dayKey(dayStart(selected) - DAY_MS))}><ChevronLeft size={17} /></button>
            <strong>{dayTitle(selected)}</strong>
            {current && <span>Hôm nay</span>}
            <button aria-label="Ngày sau" onClick={() => setSelected(dayKey(dayStart(selected) + DAY_MS))}><ChevronRight size={17} /></button>
          </div>
        </div>
        {tab === 'list' ? <div role="tabpanel" id="ss-list-panel" aria-labelledby="ss-list-tab">
          <div className="sr-filters">
            <label className="sr-input sr-search"><Search size={17} />
              <input type="search" aria-label="Tìm kiếm" value={search} placeholder="Tìm nhân viên, tên ca, mã phòng…" onChange={e => setSearch(e.target.value)} />
            </label>
            {roomFilter}
            <label className="sr-input">
              <ListFilter size={17} />
              <select aria-label="Trạng thái" value={status} onChange={e => setStatus(e.target.value)}>
                <option value="">Tất cả trạng thái</option>
                {Object.entries(SHIFT_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                <option value="ASSIGNED">Ca chưa hủy</option>
                <option value="ON_DUTY">Đang trực</option>
                <option value="PENDING">Chờ check-in</option>
                <option value="UPCOMING">Sắp tới</option>
                <option value="ATTENTION">Cần kiểm tra</option>
              </select>
            </label>
            <button type="button" aria-label="Ưu tiên ca cần kiểm tra" title={prioritize ? 'Sắp xếp theo giờ bắt đầu' : 'Ưu tiên ca cần kiểm tra'}
              aria-pressed={prioritize} onClick={() => setPrioritize(v => !v)}><ArrowDownWideNarrow size={18} /></button>
          </div>
          <ShiftRoster rows={visible} total={filtered.length} loaded={data.shifts !== null} error={error} admin={admin}
            people={people} rooms={rooms} now={now} clearFilters={search || roomId || status ? clear : null}
            page={safePage} pageSize={PAGE_SIZE} setPage={setPage}
            actions={{ admin, editDisabled: !catalogsReady || !!error, cancelDisabled: !!error,
              edit: row => setDraft({ row }), cancel: setShiftToCancel, details: setDetailId }} />
        </div> : <div role="tabpanel" id="ss-coverage-panel" aria-labelledby="ss-coverage-tab">
          <ShiftCoverage rooms={activeRooms} day={selected} shifts={catalogsReady ? data.shifts : null} hours={hours}
            setHours={value => {
              setHours(value);
              try { localStorage.setItem(HOURS_KEY, String(value)); } catch { /* View still works without storage. */ }
            }} now={now} create={canCreate ? create : null} roomFilter={roomFilter} />
        </div>}
      </section>
    </div>
    <footer className="sr-line sr-foot">
      <span><Globe size={15} />Giờ Việt Nam (UTC+7)</span>
      <span><CloudCheck size={16} />{loadedAt ? 'Đồng bộ lúc ' + timeLabel(loadedAt) : 'Chưa nhận dữ liệu'} · {error ? 'Dữ liệu có thể đã cũ' : auto ? 'Mỗi 30 giây' : 'Đồng bộ thủ công'}</span>
    </footer>
    {admin && draft && <ShiftForm draft={draft} data={{ ...data, shifts: data.shifts || [] }} onClose={() => setDraft(null)} onSaved={saved} onRefresh={refresh} />}
    {admin && shiftToCancel && <ShiftCancellation shift={shiftToCancel} onClose={() => setShiftToCancel(null)} onSaved={saved} onRefresh={refresh} />}
    {detail && <ShiftDetails shift={detail} data={data} now={now} onClose={() => setDetailId(null)} />}
  </section>;
}
