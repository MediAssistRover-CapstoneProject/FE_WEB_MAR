import { patrolCheckpointLabel, patrolGroupMembers } from '../../../features/patrol/patrolModel.js';
import { Button, Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import PatrolMapPreview from './PatrolMapPreview.jsx';

export default function SavedPatrolRouteDetail({ route, catalog, disabled, onOpen }) {
  const { map_id: mapId, checkpoints, patrol_repeat_count: repeats, max_speed_mps: speed } = route.inputs;
  const map = catalog.maps.find(item => item.mapId === mapId);
  const points = checkpoints.map(binding => {
    if (binding.endpoint_id) return catalog.endpoints.find(item => item.endpointId === binding.endpoint_id);
    const group = catalog.groups.find(item => item.endpointGroupId === binding.endpoint_group_id);
    return patrolGroupMembers(group, catalog)[0]?.endpoint;
  });

  return <section className="pt-card pt-route-detail pt-saved-route" aria-label="Chi tiết tuyến đã lưu">
    <header className="pt-card-heading">
      <h3>{route.name}</h3>
      <div className="pt-actions">
        <Button icon="play" tone="primary" disabled={disabled} onClick={() => onOpen('NOW')}>Chạy ngay</Button>
        <Button icon="calendar" disabled={disabled} onClick={() => onOpen('ONCE')}>Đặt lịch</Button>
      </div>
    </header>
    <div className="pt-route-meta">
      <span><Icon name="map"/>{map?.mapName || 'Chưa tải được bản đồ'}</span>
      <span><Icon name="route"/>{checkpoints.length} điểm</span>
      <span><Icon name="loop"/>{repeats === 0 ? 'Lặp liên tục' : `${repeats} vòng`}</span>
      <span>{Number(speed).toLocaleString('vi-VN')} m/s</span>
    </div>
    <PatrolMapPreview map={map} points={points} zones={catalog.zones}/>
    <div className="pt-stop-heading"><h4>Thứ tự ghé điểm</h4></div>
    <ol className="pt-checkpoints">{checkpoints.map((binding, index) => <li key={index}>
      <span className="pt-point-number">{index + 1}</span>
      <div><strong>{patrolCheckpointLabel(binding, catalog)}</strong>
        <span>{binding.endpoint_group_id ? 'Nhóm điểm' : 'Điểm đến'}</span></div>
    </li>)}</ol>
  </section>;
}
