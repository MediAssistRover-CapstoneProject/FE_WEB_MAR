import { cloneElement } from 'react';
import { ArrowLeft, Crosshair } from 'lucide-react';
import { roomTypePatch } from '../../../features/facility/roomDefaults.js';
import EndpointFields, { EndpointLifecycle } from '../mapStudio/EndpointFields.jsx';
import RoomTypeSelect from './RoomTypeSelect.jsx';
import RoomDepartmentSelect from './RoomDepartmentSelect.jsx';
import RoomSosNotice from './RoomSosNotice.jsx';

function Field({ label, children }) {
  return <label className="rw-field"><span>{label}</span>{cloneElement(children, { 'aria-label': label })}</label>;
}

function FormTitle({ title, onCancel, busy }) {
  return <header className="rw-form-title">
    <button type="button" className="rw-link" onClick={onCancel} disabled={busy}><ArrowLeft />Danh sách phòng</button>
    <h2>{title}</h2>
  </header>;
}

export function RoomForm({ catalog, room, creating, form, setForm, dirty, busy, locked, onCancel, onSave }) {
  const { maps, rooms, floors, groups } = catalog;
  const set = (key, value) => setForm(current => ({ ...current, ...(key === 'roomType'
    ? roomTypePatch(current, value, rooms, { roomId: creating ? null : room.roomId }) : { [key]: value }) }));
  const code = <Field label="Mã phòng">
    <input required maxLength={64} value={form.roomCode} onChange={event => set('roomCode', creating ? event.target.value.toUpperCase() : event.target.value)} />
  </Field>;
  return <form aria-label={creating ? 'Tạo phòng mới' : 'Chỉnh sửa thông tin phòng'} onSubmit={onSave}>
    <FormTitle title={creating ? 'Thêm phòng mới' : 'Chỉnh sửa phòng'} busy={busy} onCancel={onCancel} />
    <fieldset disabled={locked} className="rw-fieldset">
      {creating && <Field label="Tầng">
        <select required value={form.floorId} onChange={event => {
          const floorId = event.target.value;
          setForm(current => ({ ...current, floorId, defaultEndpointGroupId: '' }));
        }}>
          <option value="">Chọn tầng</option>
          {floors.filter(floor => floor.active).map(floor => <option key={floor.floorId} value={floor.floorId}>{floor.floorName}</option>)}
        </select>
      </Field>}
      <Field label="Tên phòng"><input required maxLength={160} value={form.roomName} onChange={event => set('roomName', event.target.value)} /></Field>
      {creating && code}
      <Field label="Loại phòng"><RoomTypeSelect required value={form.roomType} onChange={value => set('roomType', value)} /></Field>
      <Field label="Khoa phụ trách"><RoomDepartmentSelect value={form.departmentCode} onChange={value => set('departmentCode', value)} /></Field>
      <Field label="Mô tả phòng">
        <textarea rows={2} value={form.description} onChange={event => set('description', event.target.value)} placeholder="Chức năng phòng, hướng dẫn nhận hàng…" />
      </Field>
      <RoomSosNotice type={form.roomType} previousType={creating ? null : room.roomType} active={form.active} />
      <label className="rw-check"><input type="checkbox" checked={form.active} onChange={event => set('active', event.target.checked)} />Phòng hoạt động</label>
      <label className="rw-check"><input type="checkbox" checked={form.publicVisible} onChange={event => set('publicVisible', event.target.checked)} />Công khai cho người dùng tra cứu</label>
      <details className="rw-advanced" onInvalidCapture={event => { event.currentTarget.open = true; }}>
        <summary>Thiết lập nâng cao</summary>
        {!creating && code}
        <Field label="Nhóm điểm mặc định">
          <select value={form.defaultEndpointGroupId} onChange={event => set('defaultEndpointGroupId', event.target.value)}>
            <option value="">Không dùng nhóm mặc định</option>
            {groups.filter(group => maps.some(map => map.mapId === group.mapId && map.floorId === form.floorId)).map(group =>
              <option key={group.endpointGroupId} value={group.endpointGroupId}>{group.groupName}{!group.active ? ' · Ngừng hoạt động' : ''}</option>)}
          </select>
        </Field>
        <p className="rw-hint">Mã phòng phải duy nhất. Nhóm mặc định được cấu hình riêng với các điểm liên kết.</p>
      </details>
      <div className="rw-save">
        {dirty && <small>Có thay đổi chưa lưu</small>}
        <button type="button" className="rw-btn" onClick={onCancel}>Hủy chỉnh sửa</button>
        <button type="submit" className="rw-btn rw-primary" disabled={!dirty}>{busy ? 'Đang lưu…' : creating ? 'Lưu phòng mới' : 'Lưu thông tin phòng'}</button>
      </div>
    </fieldset>
  </form>;
}

export function PointForm({ point, draft, setDraft, room, rooms, zones, busy, locked, dirty, floorIssue, drawing, onDraw, onCancel, onSave, onToggleActive }) {
  return <>
    <form aria-label="Chỉnh sửa điểm đến" onSubmit={onSave}>
      <FormTitle title="Chỉnh sửa điểm đến" onCancel={onCancel} busy={busy} />
      <fieldset className="rw-fieldset" disabled={locked}>
        <button type="button" className="rw-btn" aria-pressed={drawing} onClick={onDraw}>
          <Crosshair />{drawing ? 'Hủy đặt điểm' : 'Đặt lại vị trí / hướng'}
        </button>
        <EndpointFields endpoint={draft} setEndpoint={setDraft} zones={zones} rooms={rooms} fixedRoom={room} />
        {floorIssue && <p className="rw-warn" role="alert">{floorIssue}</p>}
        <div className="rw-save">
          {dirty && <small>Điểm có thay đổi chưa lưu</small>}
          <button type="button" className="rw-btn" onClick={onCancel}>Bỏ thay đổi</button>
          <button type="submit" className="rw-btn rw-primary" disabled={!dirty || !!floorIssue}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
        </div>
      </fieldset>
    </form>
    <EndpointLifecycle point={point} locked={locked || (!point.active && !!floorIssue)} busy={busy} hasUnsavedChanges={dirty} onToggleActive={onToggleActive} />
  </>;
}

export function LinkForm({ replace, room, rooms, endpoints, selected, onChange, busy, locked, onCancel, onSave }) {
  const choices = endpoints.filter(item => item.roomId !== room.roomId);
  const available = choices.filter(item => !item.roomId && item.active && item.accessible);
  return <form aria-label="Chọn điểm cho phòng" onSubmit={onSave}>
    <FormTitle title={replace ? 'Đổi điểm hiện tại' : 'Gắn thêm điểm đến'} busy={busy} onCancel={onCancel} />
    <fieldset disabled={locked} className="rw-fieldset">
      <strong>{room.roomName}</strong>
      <Field label="Chọn endpoint mới">
        <select required value={selected} onChange={event => onChange(event.target.value)}>
          <option value="">Chọn điểm trên bản đồ này</option>
          {choices.map(item => <option key={item.endpointId} value={item.endpointId} disabled={!!item.roomId || !item.active || !item.accessible}>
            {item.endpointName} · {item.endpointCode}{item.roomId ? ` · Đang thuộc ${rooms.find(r => r.roomId === item.roomId)?.roomName || 'phòng khác'}` : !item.active ? ' · Ngừng sử dụng' : !item.accessible ? ' · Không thể tiếp cận' : ''}
          </option>)}
        </select>
      </Field>
      <p className="rw-hint">{!available.length ? 'Bản đồ này chưa có điểm khả dụng nào chưa gắn phòng.' : 'Chọn điểm chưa gắn phòng trong danh sách hoặc ngay trên bản đồ.'}</p>
      {replace && <p className="rw-hint">Điểm mới được gắn trước khi gỡ điểm đang chọn. Các điểm còn lại của phòng được giữ nguyên.</p>}
      <div className="rw-save">
        <button type="button" className="rw-btn" onClick={onCancel}>Hủy chọn điểm</button>
        <button type="submit" className="rw-btn rw-primary" disabled={!selected}>{busy ? 'Đang cập nhật…' : 'Lưu liên kết điểm'}</button>
      </div>
    </fieldset>
  </form>;
}
