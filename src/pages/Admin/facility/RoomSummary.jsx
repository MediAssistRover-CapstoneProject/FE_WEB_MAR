import { useState } from 'react';
import { CircleCheck, CircleOff, Ellipsis, Globe2, LockKeyhole, Move, Pencil, Plus, Replace, Unlink } from 'lucide-react';
import { ENDPOINT_CATEGORIES } from '../../../features/facility/facilityContract.js';
import { ROOM_TYPES, ROOM_DEPARTMENTS } from '../../../features/facility/roomDefaults.js';
import { roomTypeLabel } from '../../../features/facility/roomEditing.js';

const coordinates = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4, useGrouping: false });
const departments = new Map(ROOM_DEPARTMENTS);

export default function RoomSummary({ room, operational, floor, map, linked, point, editable, locked, busy,
  onSelect, onEditRoom, onEditPoint, onLink, onDetach }) {
  const [more, setMore] = useState(false);
  const usable = point?.active && point.accessible;
  const pointLocked = locked || !map || map.status === 'ARCHIVED';
  const PointStatus = usable ? CircleCheck : CircleOff;
  const Visibility = room.publicVisible ? Globe2 : LockKeyhole;
  return <div className="rw-summary">
    <header className="rw-line">
      <div>
        <div className="rw-actions">
          <h2>{room.roomName}</h2>
          <span className={`rw-state ${operational ? 'is-active' : ''}`}>{operational ? 'Hoạt động' : 'Không hoạt động'}</span>
        </div>
        <div className="rw-meta">
          <span>{room.roomCode}</span>
          <span><Visibility />{room.publicVisible ? 'Công khai' : 'Nội bộ'}</span>
          <span>{roomTypeLabel(room.roomType, ROOM_TYPES)}</span>
        </div>
      </div>
      <div className="rw-actions">
        {editable && <button type="button" className="rw-btn" aria-label="Chỉnh sửa phòng" disabled={locked} onClick={onEditRoom}>
          <Pencil />Sửa phòng
        </button>}
        <button type="button" className="rw-btn rw-square" aria-label="Chi tiết và liên kết phòng" title="Chi tiết và liên kết phòng"
          aria-expanded={more} onClick={() => setMore(!more)}><Ellipsis /></button>
      </div>
    </header>
    {more && <div className="rw-extra">
      <dl>
        <div><dt>Tầng</dt><dd>{floor?.floorName || room.floorId}</dd></div>
        <div><dt>Khoa phụ trách</dt><dd>{departments.get(room.departmentCode) || room.departmentCode || 'Chưa cập nhật'}</dd></div>
        <div><dt>Mô tả</dt><dd>{room.description || 'Chưa có mô tả'}</dd></div>
        {point && <div><dt>Điểm đang chọn</dt><dd>{point.endpointCode} · {ENDPOINT_CATEGORIES[point.endpointType] || point.endpointType} · {point.publicVisible ? 'Công khai' : 'Nội bộ'}</dd></div>}
      </dl>
      {point && editable && <div className="rw-actions">
        <button type="button" className="rw-btn" disabled={pointLocked} onClick={() => { setMore(false); onLink('replace'); }}><Replace />Đổi sang điểm khác</button>
        <button type="button" className="rw-btn rw-danger" disabled={pointLocked} onClick={onDetach}><Unlink />Bỏ liên kết</button>
      </div>}
    </div>}
    {!operational && <p className="rw-hint">Phòng và tầng phải được bật, đồng thời phòng phải có điểm đang sử dụng trên bản đồ hoạt động.</p>}
    {!editable && <p className="rw-hint">Chỉ quản trị viên được chỉnh sửa phòng và điểm đến.</p>}
    {map?.status === 'ARCHIVED' && <p className="rw-hint">Bản đồ đã lưu trữ, chỉ có thể xem điểm.</p>}
    <section className="rw-points" aria-label="Điểm đến robot của phòng">
      <header className="rw-line">
        <h3>Điểm đến robot <span aria-label={`${linked.length} điểm trên bản đồ`}>{linked.length}</span></h3>
        {editable && <button type="button" className="rw-link" disabled={pointLocked} aria-label="+ Gắn thêm điểm" onClick={() => onLink('attach')}><Plus />Gắn điểm</button>}
      </header>
      {point ? <>
        <div className="rw-point-list" role="group" aria-label="Điểm liên kết">
          {linked.map((item, index) => (
            <button type="button" key={item.endpointId} className="rw-point-card" disabled={busy}
              aria-pressed={point.endpointId === item.endpointId} onClick={() => onSelect(item)}>
              <span>{index + 1}</span>
              <span className="rw-identity">
                <strong>{item.endpointName || item.endpointCode}</strong>
                <small>X {coordinates.format(item.xM)} · Y {coordinates.format(item.yM)} m</small>
                {(!item.active || !item.accessible) && <small className="rw-warn">{item.active ? 'Không thể tiếp cận' : 'Ngừng sử dụng'}</small>}
              </span>
            </button>
          ))}
        </div>
        <div className="rw-line">
          <div className="rw-meta">
            <span className={usable ? 'rw-good' : 'rw-warn'}><PointStatus />{!point.active ? 'Ngừng sử dụng' : usable ? 'Có thể tiếp cận' : 'Không thể tiếp cận'}</span>
            <span>Hướng {Number((point.yawRad * 180 / Math.PI).toFixed(1))}°</span>
            {!point.publicVisible && <span><LockKeyhole />Nội bộ</span>}
          </div>
          {editable && <button type="button" className="rw-link" disabled={pointLocked} aria-label="Chỉnh sửa điểm" onClick={onEditPoint}>
            <Move />Sửa điểm
          </button>}
        </div>
      </> : <p className="rw-hint">{map ? 'Chưa có điểm trên bản đồ này.' : 'Tầng này chưa có bản đồ để liên kết điểm.'}</p>}
    </section>
  </div>;
}
