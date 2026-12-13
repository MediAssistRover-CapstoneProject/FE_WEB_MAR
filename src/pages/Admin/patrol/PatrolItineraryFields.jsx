import { Link } from 'react-router-dom';
import { endpointAvailable } from '../../../features/patrol/patrolModel.js';
import { hasPatrolTargets } from '../../../features/patrol/patrolMapSelection.js';
import { confirmAction } from '../../../shared/ui/appDialog.js';
import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import './patrolMapField.css';

export function newPatrolPoint(binding = {}) {
  return {
    key: crypto.randomUUID(), targetType: binding.endpoint_group_id ? 'group' : 'endpoint',
    endpointId: binding.endpoint_id || '', endpointGroupId: binding.endpoint_group_id || '',
  };
}

export function resizePatrolPoints(points, count) {
  return Array.from({ length: count }, (_, index) => points[index] || newPatrolPoint());
}

export function confirmPatrolMapChange(checkpoints, robotMapName) {
  const prefix = robotMapName ? 'Robot đang dùng bản đồ “' + robotMapName + '”. ' : '';
  return !hasPatrolTargets(checkpoints)
    || confirmAction(prefix + 'Đổi bản đồ sẽ xóa các điểm và vùng đã chọn trong tuyến này. Bạn có muốn tiếp tục?');
}

export function PatrolMapField({ catalog, value, checkpoints, onChange, disabled }) {
  if (catalog.mapsFailed) return <p className="pt-notice pt-field-full" role="alert">Chưa tải được bản đồ tuần tra. Đóng biểu mẫu và làm mới danh sách để thử lại.</p>;
  const map = catalog.maps.find(item => item.mapId === value);
  const choices = catalog.maps.filter(item => item.status === 'ACTIVE');
  const active = map?.status === 'ACTIVE';
  const editable = onChange && !disabled && choices.length > (active ? 1 : 0);
  const name = item => item.mapName || item.mapCode || item.mapId;
  const floor = item => catalog.floors?.find(level => level.floorId === item.floorId)?.floorName || item.floorName;
  const version = item => item.versionNo != null && 'v' + item.versionNo;
  const count = map && catalog.endpoints.filter(point => endpointAvailable(point, value)).length;
  const availability = catalog.endpointsFailed ? 'Chưa tải được điểm đến' : count + ' điểm khả dụng';
  const select = async event => {
    const mapId = event.target.value;
    if (mapId && mapId !== value && await confirmPatrolMapChange(checkpoints)) onChange(mapId);
  };

  return <div className="pt-map-field pt-field-full" role="group" aria-label="Bản đồ tuần tra">
    <div className="pt-map-field-summary">
      <span className="pt-map-field-icon"><Icon name="map"/></span>
      <div className="pt-map-field-info">
        {editable ? <select aria-label="Bản đồ" value={active ? value : ''} onChange={select} required>
          {!active && <option value="" disabled>{map ? name(map) : 'Chọn bản đồ đang hoạt động'}</option>}
          {choices.map(item => <option key={item.mapId} value={item.mapId}>
            {[name(item), floor(item), version(item)].filter(Boolean).join(' · ')}
          </option>)}
        </select> : <strong>{map ? name(map) : value ? 'Không tìm thấy bản đồ của tuyến' : 'Chưa có bản đồ đang hoạt động'}</strong>}
        {map && <small>{[!editable && floor(map), !editable && version(map), availability].filter(Boolean).join(' · ')}</small>}
      </div>
      {map && <span className={active ? 'is-active' : 'is-inactive'}>{active ? 'Đang hoạt động' : 'Chưa kích hoạt'}</span>}
    </div>
    {!active && <p className="pt-notice">
      {value ? 'Bản đồ của tuyến không còn hoạt động. ' : ''}
      {editable ? 'Chọn bản đồ khác để tiếp tục.' : <Link to="/admin/map" aria-label="Mở trang Bản đồ để kích hoạt bản đồ">Kích hoạt bản đồ</Link>}
    </p>}
  </div>;
}

export function PatrolMotionFields({ draft, onChange, disabled }) {
  return <section className="pt-composer-section">
    <h4>Vòng tuần tra và vận tốc</h4>
    <div className="pt-form-grid pt-form-grid-three">
      <label className="pt-field">Chế độ lặp
        <select value={draft.repeatCount === 0 ? 'continuous' : 'finite'} disabled={disabled}
          onChange={event => onChange({ repeatCount: event.target.value === 'continuous' ? 0 : 1 })}>
          <option value="finite">Theo số vòng</option><option value="continuous">Liên tục đến khi dừng</option>
        </select>
      </label>
      {draft.repeatCount !== 0 && <label className="pt-field">Số vòng
        <input type="number" min="0" max="1000" step="1" required value={draft.repeatCount} disabled={disabled}
          onChange={event => onChange({ repeatCount: event.target.value === '0' ? 0 : event.target.value })}/>
      </label>}
      <label className="pt-field">Vận tốc tối đa (m/s)
        <input type="number" min="0.05" max="0.35" step="any" required value={draft.maxSpeedMps} disabled={disabled}
          onChange={event => onChange({ maxSpeedMps: event.target.value })}/>
      </label>
    </div>
  </section>;
}
