import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import { patrolCheckpointLabel } from '../../../features/patrol/patrolModel.js';
import { patrolChoices, patrolLimits } from '../../../features/workflows/patrolDispatchInputs.js';
import './patrolDispatchInputs.css';

function PointPicker({ index, point, endpoints, groups, catalog, mapId, disabled, error, onChange }) {
  const selected = point?.endpoint_group_id ? 'group:' + point.endpoint_group_id : point?.endpoint_id || '';
  const label = 'Điểm tuần tra ' + (index + 1);
  return <div className="wd-stop-field">
    <div className="wd-patrol-picker">
      <svg className="pt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
        <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>
      </svg>
      <select aria-label={label} required value={selected} disabled={disabled || !mapId}
        aria-invalid={!!error} onChange={event => {
          const value = event.target.value;
          onChange(value.startsWith('group:') ? { endpoint_group_id: value.slice(6) } : value ? { endpoint_id: value } : {});
        }}>
        <option value="">{mapId ? 'Chọn điểm đến' : 'Chọn bản đồ trước'}</option>
        {endpoints.map(item => <option key={item.endpointId} value={item.endpointId}>{item.endpointName || item.endpointCode}</option>)}
        {groups.length > 0 && <optgroup label="Nhóm điểm chính và dự phòng">
          {groups.map(group => <option key={group.endpointGroupId} value={'group:' + group.endpointGroupId}>{patrolCheckpointLabel({ group }, catalog)}</option>)}
        </optgroup>}
      </select>
    </div>
    {error && <small role="alert" className="wd-field-error">{error}</small>}
  </div>;
}

function PatrolStops({ values, catalog, errors, disabled, onChange }) {
  const list = useRef(null);
  const [drag, setDrag] = useState(null);
  const [menu, setMenu] = useState(null);
  const { map_id: mapId, checkpoints } = values;
  const choices = patrolChoices(catalog, mapId);
  const reorder = (from, to) => {
    if (disabled || from === to || to < 0 || to >= checkpoints.length) return;
    const ordered = [...checkpoints];
    const [item] = ordered.splice(from, 1);
    ordered.splice(to, 0, item);
    onChange(ordered);
    setMenu(null);
    list.current.children[to].querySelector('.wd-stop-grip').focus();
  };
  function position(pointerY) {
    const row = [...list.current.children].findIndex(item => pointerY <= item.getBoundingClientRect().bottom);
    return row < 0 ? checkpoints.length - 1 : row;
  }
  return <>
    {mapId && !choices.endpoints.length && !choices.groups.length &&
      <p className="wd-patrol-hint" role="status">Bản đồ này chưa có điểm tuần tra khả dụng.</p>}
    <ol className="wd-stops" aria-label="Thứ tự điểm tuần tra" ref={list}>
      {checkpoints.map((point, i) => <li key={i} className={drag?.to === i ? 'wd-stop-target' : ''}>
        <span className="wd-stop-number" aria-hidden="true">{i + 1}</span>
        <PointPicker point={point} index={i} {...choices} catalog={catalog} mapId={mapId} disabled={disabled}
          error={errors['point' + i]} onChange={next => onChange(checkpoints.map((item, j) => i === j ? next : item))}/>
        <div className="wd-stop-tools" onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null);
        }} onKeyDown={event => {
          if (event.key === 'Escape') {
            setMenu(null);
            setDrag(null);
            event.currentTarget.querySelector('.wd-stop-grip').focus();
          }
        }}>
          <button type="button" className="wd-stop-grip" disabled={disabled || !mapId}
            title="Kéo thả hoặc dùng phím ↑ ↓ để đổi thứ tự" aria-label={'Sắp xếp điểm ' + (i + 1)}
            aria-expanded={menu === i} aria-keyshortcuts="ArrowUp ArrowDown"
            onKeyDown={event => {
              if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                event.preventDefault();
                reorder(i, i + (event.key === 'ArrowUp' ? -1 : 1));
              }
            }}
            onPointerDown={event => {
              if (event.button !== 0 || !event.isPrimary) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ from: i, to: i });
            }}
            onPointerMove={event => {
              if (drag?.from !== i || !event.isPrimary) return;
              const to = position(event.clientY);
              if (to !== drag.to) setDrag({ from: i, to });
            }}
            onLostPointerCapture={() => setDrag(null)}
            onPointerUp={event => {
              if (drag?.from === i && event.isPrimary) reorder(i, position(event.clientY));
              setDrag(null);
            }}
            onClick={event => {
              if (event.detail === 0 || position(event.clientY) === i) setMenu(menu === i ? null : i);
            }}>
            <svg viewBox="0 0 16 20" width="16" height="20" fill="currentColor" aria-hidden="true">
              {[4, 10, 16].map(y => <g key={y}><circle cx="5" cy={y} r="1.4"/><circle cx="11" cy={y} r="1.4"/></g>)}
            </svg>
          </button>
          {menu === i && !disabled && <div className="wd-stop-moves">
            <button type="button" disabled={!i} onClick={() => reorder(i, i - 1)}>↑ Lên</button>
            <button type="button" disabled={i === checkpoints.length - 1} onClick={() => reorder(i, i + 1)}>↓ Xuống</button>
          </div>}
        </div>
      </li>)}
    </ol>
    {errors.checkpoints && <small role="alert" className="wd-field-error">{errors.checkpoints}</small>}
  </>;
}

export default function PatrolDispatchInputs({ workflow, values, catalog, errors, disabled, onUpdate }) {
  const [advanced, setAdvanced] = useState(false);
  const advancedId = useId();
  useEffect(() => {
    if (errors.patrol_repeat_count || errors.max_speed_mps) setAdvanced(true);
  }, [errors]);
  const { min, max } = patrolLimits(workflow);
  const { map_id: mapId, checkpoints } = values;
  const update = patch => onUpdate({ ...values, ...patch });
  const number = event => event.target.value === '' ? undefined : Number(event.target.value);
  return <div className="wd-patrol">
    <div className="wd-patrol-grid">
      <label>Bản đồ
        <span className="wd-patrol-picker">
          <Icon name="map"/>
          <select aria-label="Bản đồ" required value={mapId || ''} disabled={disabled} aria-invalid={!!errors.map_id}
            onChange={event => update({ map_id: event.target.value || undefined, checkpoints: checkpoints.map(() => ({})) })}>
            <option value="">Chọn bản đồ</option>
            {catalog.maps.filter(map => map.status === 'ACTIVE').map(map => <option key={map.mapId} value={map.mapId}>{map.mapName}</option>)}
          </select>
        </span>
        {errors.map_id && <small role="alert" className="wd-field-error">{errors.map_id}</small>}
      </label>
      <label>Số điểm tuần tra
        <select aria-label="Số điểm tuần tra" value={checkpoints.length} disabled={disabled || min === max}
          onChange={event => update({ checkpoints: Array.from({ length: number(event) }, (_, i) => checkpoints[i] || {}) })}>
          {Array.from({ length: max - min + 1 }, (_, i) => <option key={i} value={i + min}>{i + min} điểm</option>)}
        </select>
      </label>
    </div>
    <div className="wd-patrol-heading">
      <h4>Lộ trình tuần tra</h4>
      <button type="button" aria-expanded={advanced} aria-controls={advancedId} onClick={() => setAdvanced(!advanced)}>
        Tùy chọn nâng cao <Icon name="chevron"/>
      </button>
    </div>
    <div className="wd-patrol-grid wd-patrol-advanced" hidden={!advanced} id={advancedId}>
      <label>Số vòng tuần tra
        <input type="number" aria-label="Số vòng tuần tra" min="0" max="1000" step="1" required disabled={disabled}
          value={values.patrol_repeat_count ?? ''} onChange={event => update({ patrol_repeat_count: number(event) })}/>
        <small className="wd-patrol-hint">Nhập 0 để lặp liên tục đến khi dừng.</small>
        {errors.patrol_repeat_count && <small role="alert" className="wd-field-error">{errors.patrol_repeat_count}</small>}
      </label>
      <label>Tốc độ tối đa (m/s)
        <input type="number" aria-label="Tốc độ tối đa (m/s)" min="0.05" max="0.35" step="any" required disabled={disabled}
          value={values.max_speed_mps ?? ''} onChange={event => update({ max_speed_mps: number(event) })}/>
        <small className="wd-patrol-hint">Từ 0,05 đến 0,35 m/s.</small>
        {errors.max_speed_mps && <small role="alert" className="wd-field-error">{errors.max_speed_mps}</small>}
      </label>
    </div>
    <PatrolStops values={values} catalog={catalog} errors={errors} disabled={disabled} onChange={next => update({ checkpoints: next })}/>
  </div>;
}
