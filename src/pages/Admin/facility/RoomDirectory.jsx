import { useLayoutEffect, useRef, useState } from 'react';
import {
  Accessibility, Bed, Bone, ChevronDown, ConciergeBell, DoorOpen, FlaskConical, HeartPulse,
  Hospital, LockKeyhole, MapPin, Pill, ScanLine, Search, Siren, SlidersHorizontal, Sofa, Stethoscope, Syringe, X,
} from 'lucide-react';
import { ROOM_TYPES } from '../../../features/facility/roomDefaults.js';
import { roomTypeLabel } from '../../../features/facility/roomEditing.js';

const roomIcons = {
  SOS: Siren, PHARMACY: Pill, EXAMINATION: Stethoscope, LABORATORY: FlaskConical,
  WARD: Bed, PATIENT_ROOM: Bed, WAITING_AREA: Sofa,
};
const stateLabels = {
  active: 'Đang hoạt động', inactive: 'Không hoạt động', private: 'Chỉ dùng nội bộ',
  unlinked: 'Chưa có điểm', '': 'Tất cả trạng thái',
};

export const searchText = value => String(value || '').toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replaceAll('đ', 'd').trim();

function roomIcon(room) {
  if (roomIcons[room.roomType]) return roomIcons[room.roomType];
  const name = searchText(room.roomName);
  if (/le tan|tiep don/.test(name)) return ConciergeBell;
  if (/thuoc|duoc/.test(name)) return Pill;
  if (/tiem chung/.test(name)) return Syringe;
  if (/sieu am|x[ -]?quang/.test(name)) return ScanLine;
  if (/chinh hinh/.test(name)) return Bone;
  if (/ve sinh/.test(name)) return Accessibility;
  if (/tri lieu/.test(name)) return HeartPulse;
  return room.roomType === 'GENERAL' ? DoorOpen : Hospital;
}

export default function RoomDirectory({ rooms, visible, floors, activeIds, pointsByRoom, selectedId,
  filters, onFilters, busy, onChoose }) {
  const [open, setOpen] = useState(false);
  const list = useRef(null);
  const filter = patch => onFilters({ ...filters, ...patch });
  const { search, floor, type, status } = filters;
  const count = visible.reduce((sum, room) => sum + (pointsByRoom.get(room.roomId)?.length || 0), 0);

  useLayoutEffect(() => {
    // Moving from the map only scrolls the list, never the entire page.
    const box = list.current;
    const button = box.querySelector('[aria-pressed="true"]');
    if (!button) return;
    const row = button.getBoundingClientRect(), bounds = box.getBoundingClientRect();
    if (row.top < bounds.top) box.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) box.scrollTop += row.bottom - bounds.bottom;
  }, [selectedId, filters, open]);

  return <aside className="rw-card rw-directory" aria-label="Danh sách phòng quản trị">
    <header>
      <div className="rw-line">
        <h2>{visible.length} phòng</h2>
        <label className={`rw-status-filter ${status === 'active' ? 'is-active' : ''}`}>
          <select aria-label="Lọc trạng thái phòng" value={status} disabled={busy}
            onChange={event => filter({ status: event.target.value })}>
            {Object.entries(stateLabels).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select><ChevronDown aria-hidden="true" />
        </label>
      </div>
      <div className="rw-line">
        <label className="rw-search"><Search aria-hidden="true" />
          <input type="search" aria-label="Tìm kiếm phòng" placeholder="Tìm phòng, mã, khoa…"
            value={search} disabled={busy} onChange={event => filter({ search: event.target.value })} />
        </label>
        <button type="button" className="rw-btn rw-square" aria-label="Bộ lọc phòng" aria-expanded={open}
          title="Lọc theo tầng và loại phòng" onClick={() => setOpen(!open)}><SlidersHorizontal /></button>
      </div>
      {open && <div className="rw-fields">
        <label className="rw-field">Tầng<select value={floor} aria-label="Lọc tầng" disabled={busy} onChange={event => filter({ floor: event.target.value })}>
          <option value="">Tất cả tầng</option>
          {floors.map(item => <option key={item.floorId} value={item.floorId}>{item.floorName}</option>)}
        </select></label>
        <label className="rw-field">Loại phòng<select value={type} aria-label="Lọc loại phòng" disabled={busy} onChange={event => filter({ type: event.target.value })}>
          <option value="">Tất cả loại phòng</option>
          {[...new Set(rooms.map(room => room.roomType))].map(key => <option key={key} value={key}>{roomTypeLabel(key, ROOM_TYPES)}</option>)}
        </select></label>
      </div>}
      {(floor || type) && <button type="button" className="rw-link" disabled={busy} onClick={() => filter({ floor: '', type: '' })}>
        <X />{[floors.find(f => f.floorId === floor)?.floorName, type && roomTypeLabel(type, ROOM_TYPES)].filter(Boolean).join(' · ')}
      </button>}
    </header>
    <div className="rw-rows" ref={list}>
      {!visible.length && <div className="rw-empty">
        <DoorOpen />
        {!rooms.length ? 'Chưa có phòng trong danh mục.' : <>Không tìm thấy phòng phù hợp.
          <button className="rw-link" type="button" disabled={busy}
            onClick={() => onFilters({ search: '', floor: '', type: '', status: '' })}>Xem tất cả phòng</button>
        </>}
      </div>}
      {visible.map(item => {
        const Icon = roomIcon(item);
        const selected = item.roomId === selectedId;
        const points = pointsByRoom.get(item.roomId)?.length || 0;
        const floorName = !floor && floors.length > 1 && floors.find(f => f.floorId === item.floorId)?.floorName;
        return <button type="button" className="rw-room" key={item.roomId} aria-pressed={selected}
          onClick={() => onChoose(item.roomId)} disabled={busy}>
          <span className="rw-icon"><Icon aria-hidden="true" /></span>
          <span className="rw-identity">
            <strong title={item.roomName}>{item.roomName} {!item.publicVisible && <LockKeyhole aria-label="Chỉ dùng nội bộ" />}</strong>
            <small>{[item.roomCode, floorName, item.roomType !== 'GENERAL' && roomTypeLabel(item.roomType, ROOM_TYPES)].filter(Boolean).join(' · ')}</small>
            {!activeIds.has(item.roomId) && <small className="rw-warn">Không hoạt động</small>}
          </span>
          <span className="rw-qty" title="Số điểm liên kết trên bản đồ đang xem"><MapPin aria-hidden="true" />{points} điểm</span>
        </button>;
      })}
    </div>
    <footer><MapPin aria-hidden="true" />{count} điểm liên kết trên bản đồ này</footer>
  </aside>;
}
