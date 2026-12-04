import { Link } from 'react-router-dom';
import PatrolCheckpointEditor from './PatrolCheckpointEditor.jsx';
import { PatrolMapField, PatrolMotionFields, resizePatrolPoints } from './PatrolItineraryFields.jsx';

const checkpointCounts = Array.from({ length: 9 }, (_, index) => index + 3);

export default function NamedPatrolFields({ catalog, draft, onChange, disabled }) {
  const map = catalog.maps.find(item => item.mapId === draft.mapId);
  return <>
    <p className="pt-muted">Robot theo dõi dấu hiệu té ngã trong khi tuần tra. Khi có người gọi, robot có thể tạm dừng để hội thoại.</p>
    <div className="pt-form-grid">
      <label className="pt-field pt-field-full">Tên tuyến
        <input autoFocus required maxLength={160} value={draft.name} disabled={disabled}
          onChange={event => onChange({ name: event.target.value })}/>
      </label>
      <PatrolMapField maps={catalog.maps} value={draft.mapId} disabled={disabled}
        onChange={mapId => onChange({ mapId, checkpoints: resizePatrolPoints([], draft.checkpointCount) })}/>
      <label className="pt-field">Số điểm mỗi vòng
        <select value={draft.checkpointCount} disabled={disabled} onChange={event => {
          const checkpointCount = Number(event.target.value);
          onChange({ checkpointCount, checkpoints: resizePatrolPoints(draft.checkpoints, checkpointCount) });
        }}>
          {checkpointCounts.map(count => <option key={count} value={count}>{count} điểm</option>)}
        </select>
      </label>
    </div>
    {!catalog.maps.some(item => item.status === 'ACTIVE') && <p className="pt-notice">
      Cần một bản đồ đang hoạt động để lưu tuyến. <Link to="/admin/map">Mở trang Bản đồ</Link>
    </p>}
    <PatrolCheckpointEditor catalog={catalog} map={map} checkpoints={draft.checkpoints} disabled={disabled}
      onChange={checkpoints => onChange({ checkpoints })}/>
    <PatrolMotionFields draft={draft} onChange={onChange} disabled={disabled}/>
  </>;
}
