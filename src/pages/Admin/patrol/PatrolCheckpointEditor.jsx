import { availablePatrolGroups, endpointAvailable, patrolCheckpointLabel, patrolGroupMembers } from '../../../features/patrol/patrolModel.js';
import PatrolMapPreview from './PatrolMapPreview.jsx';

export default function PatrolCheckpointEditor({ catalog, map, checkpoints, onChange, disabled, snapshot, robotName }) {
  if (!map) return null;
  const endpoints = catalog.endpoints.filter(point => endpointAvailable(point, map.mapId));
  const groups = availablePatrolGroups(catalog, map.mapId);
  const filled = checkpoints.filter(point => point.endpointId || point.endpointGroupId).length;
  const preview = checkpoints.map(point => {
    if (point.targetType === 'group') {
      const group = groups.find(item => item.endpointGroupId === point.endpointGroupId);
      return patrolGroupMembers(group, catalog)[0]?.endpoint;
    }
    return endpoints.find(item => item.endpointId === point.endpointId);
  });
  const canPick = !disabled && filled < checkpoints.length;
  const canSimulate = preview.length > 1 && preview.every(Boolean);

  function edit(key, patch) {
    onChange(checkpoints.map(point => point.key === key ? { ...point, ...patch } : point));
  }

  function chooseEndpoint(endpoint) {
    const empty = checkpoints.find(point => !point.endpointId && !point.endpointGroupId);
    if (empty) edit(empty.key, { targetType: 'endpoint', endpointId: endpoint.endpointId, endpointGroupId: '' });
  }

  function move(index, offset) {
    const ordered = [...checkpoints];
    [ordered[index], ordered[index + offset]] = [ordered[index + offset], ordered[index]];
    onChange(ordered);
  }

  return <section className="pt-composer-section">
    <div className="pt-section-label"><h4>Thứ tự ghé điểm</h4><span>Đã chọn {filled}/{checkpoints.length} điểm</span></div>
    <div className="pt-create-map">
      <PatrolMapPreview map={map} points={preview} zones={catalog.zones} availableEndpoints={endpoints}
        simulationId={canSimulate ? map.mapId : undefined}
        onEndpoint={canPick ? chooseEndpoint : undefined} snapshot={snapshot} robotName={robotName}/>
      {canPick && !!endpoints.length && <p className="pt-muted">Chọn điểm trên bản đồ để điền vị trí trống tiếp theo, hoặc chọn theo tên bên dưới.</p>}
      {canSimulate && checkpoints.some(point => point.endpointGroupId) && <p className="pt-muted">Mô phỏng sử dụng điểm chính của mỗi nhóm.</p>}
    </div>
    {!catalog.endpointsFailed && !endpoints.length && <p className="pt-notice">Bản đồ này chưa có điểm đến đang hoạt động, cho phép tiếp cận và có hướng di chuyển.</p>}
    <ol className="pt-draft-points">{checkpoints.map((point, index) => <li key={point.key}>
      <span className="pt-point-number">{index + 1}</span>
      <div className="pt-point-fields">
        <label className="pt-field">Loại điểm {index + 1}
          <select disabled={disabled} value={point.targetType}
            onChange={event => edit(point.key, { targetType: event.target.value, endpointId: '', endpointGroupId: '' })}>
            <option value="endpoint">Điểm đến</option><option value="group">Nhóm điểm trong phòng</option>
          </select>
        </label>
        {point.targetType === 'group' ? <label className="pt-field">Nhóm điểm {index + 1}
          <select required disabled={disabled} value={point.endpointGroupId}
            onChange={event => edit(point.key, { endpointGroupId: event.target.value, endpointId: '' })}>
            <option value="">Chọn nhóm chính → dự phòng</option>
            {groups.map(group => <option key={group.endpointGroupId} value={group.endpointGroupId}>{patrolCheckpointLabel({ group }, catalog)}</option>)}
          </select>
        </label> : <label className="pt-field">Điểm đến {index + 1}
          <select required disabled={disabled} value={point.endpointId}
            onChange={event => edit(point.key, { endpointId: event.target.value, endpointGroupId: '' })}>
            <option value="">Chọn điểm đến</option>
            {endpoints.map(endpoint => <option key={endpoint.endpointId} value={endpoint.endpointId}>{endpoint.endpointName || endpoint.endpointCode}</option>)}
          </select>
        </label>}
        {point.targetType === 'group' && !groups.length && <p className="pt-muted pt-field-full">Chưa có nhóm điểm chính và dự phòng hợp lệ trong cùng phòng trên bản đồ này.</p>}
      </div>
      <div className="pt-point-tools">
        <button type="button" aria-label={`Đưa điểm ${index + 1} lên`} disabled={disabled || index === 0} onClick={() => move(index, -1)}>↑</button>
        <button type="button" aria-label={`Đưa điểm ${index + 1} xuống`} disabled={disabled || index + 1 === checkpoints.length} onClick={() => move(index, 1)}>↓</button>
      </div>
    </li>)}</ol>
  </section>;
}
