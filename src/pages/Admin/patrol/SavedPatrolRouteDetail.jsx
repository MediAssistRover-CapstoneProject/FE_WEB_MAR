import { useState } from 'react';
import { patrolCheckpointLabel, patrolGroupMembers } from '../../../features/patrol/patrolModel.js';
import { Button, Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import PatrolMapPreview from './PatrolMapPreview.jsx';

export default function SavedPatrolRouteDetail({ route, catalog, disabled, onOpen }) {
  const [simulationProgress, setSimulationProgress] = useState(null);
  const { map_id: mapId, checkpoints, patrol_repeat_count: repeats, max_speed_mps: speed } = route.inputs;
  const map = catalog.maps.find(item => item.mapId === mapId);
  const progress = map && simulationProgress?.routeId === route.routeId ? simulationProgress : null;
  const points = checkpoints.map(binding => {
    if (binding.endpoint_id) return catalog.endpoints.find(item => item.endpointId === binding.endpoint_id);
    const group = catalog.groups.find(item => item.endpointGroupId === binding.endpoint_group_id);
    return patrolGroupMembers(group, catalog)[0]?.endpoint;
  });

  return <section className="pt-card pt-route-detail pt-saved-route" aria-label="Chi tiết tuyến đã lưu">
    <header className="pt-card-heading">
      <div className="pt-saved-route-heading">
        <h3>{route.name}</h3>
        <div className="pt-route-meta">
          <span><Icon name="map"/>{map?.mapName || 'Chưa tải được bản đồ'}</span>
          <span><Icon name="loop"/>{repeats === 0 ? 'Lặp liên tục' : `${repeats} vòng`}</span>
          <span>{Number(speed).toLocaleString('vi-VN')} m/s</span>
        </div>
      </div>
      <div className="pt-actions">
        <Button icon="play" tone="primary" disabled={disabled} onClick={() => onOpen('NOW')}>Chạy ngay</Button>
        <Button icon="calendar" disabled={disabled} onClick={() => onOpen('ONCE')}>Đặt lịch</Button>
      </div>
    </header>
    <PatrolMapPreview map={map} points={points} zones={catalog.zones} simulationId={route.routeId} onSimulationProgress={setSimulationProgress}/>
    <div className="pt-saved-route-stops">
      <div className="pt-stop-heading"><h4>Thứ tự ghé điểm</h4><span>{checkpoints.length} điểm</span></div>
      <ol className="pt-checkpoints">{checkpoints.map((binding, index) => {
        const visited = index < (progress?.visited ?? 0);
        const destination = index + 1 === progress?.destination;
        const status = visited ? 'Đã ghé' : destination ? 'Điểm kế tiếp' : binding.endpoint_group_id ? 'Nhóm điểm' : '';
        return <li key={index} className={visited ? 'is-visited' : destination ? 'is-current' : undefined} aria-current={destination ? 'step' : undefined}>
          <span className="pt-point-number">{index + 1}</span>
          <div><strong>{patrolCheckpointLabel(binding, catalog)}</strong>{status && <span>{status}</span>}</div>
        </li>;
      })}</ol>
    </div>
  </section>;
}
