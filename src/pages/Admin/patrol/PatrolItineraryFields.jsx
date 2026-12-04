export function newPatrolPoint(binding = {}) {
  return {
    key: crypto.randomUUID(), targetType: binding.endpoint_group_id ? 'group' : 'endpoint',
    endpointId: binding.endpoint_id || '', endpointGroupId: binding.endpoint_group_id || '',
  };
}

export function resizePatrolPoints(points, count) {
  return Array.from({ length: count }, (_, index) => points[index] || newPatrolPoint());
}

export function PatrolMapField({ maps, value, onChange, disabled }) {
  return <label className="pt-field">Bản đồ
    <select required aria-label="Bản đồ" value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="">Chọn bản đồ đang hoạt động</option>
      {maps.filter(item => item.status === 'ACTIVE').map(item => <option key={item.mapId} value={item.mapId}>{item.mapName}</option>)}
    </select>
  </label>;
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
