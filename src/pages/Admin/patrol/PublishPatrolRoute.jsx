import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { patrolApi } from '../../../features/patrol/patrolApi.js';
import { fillPatrolDraftMap, preferredPatrolMap } from '../../../features/patrol/patrolMapSelection.js';
import { endpointAvailable, patrolDraftErrors, patrolTemplateErrors, patrolTemplateInputs, SENSING_OPTIONS } from '../../../features/patrol/patrolModel.js';
import { Button, Icon, Modal } from '../../../shared/ui/WorkspaceControls.jsx';
import { toast } from '../../../shared/notifications/toast.js';
import { API_BASE_URL } from '../../../shared/api/client.js';
import { getSession } from '../../../shared/session/session.js';
import NamedPatrolFields from './NamedPatrolFields.jsx';
import { newPatrolPoint, PatrolMapField, resizePatrolPoints } from './PatrolItineraryFields.jsx';
import './patrolComposer.css';
import PatrolMapPreview from './PatrolMapPreview.jsx';

const newPoint = () => ({ key: crypto.randomUUID(), endpointId: '', sensingType: '', zoneId: '' });
const numberValue = value => value === '' ? '' : Number(value);

export function readPendingPatrolRoute(key) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key));
    return value?.key && value.body?.name && Array.isArray(value.body.inputs?.checkpoints) ? value : null;
  } catch { return null; }
}

export default function PublishPatrolRoute({ catalog, preferredMapId, onClose, onCreated,
  publishStorageKey = `mediassist.patrol.route-save.v1:${API_BASE_URL}:${getSession()?.account?.accountId}`,
}) {
  const [type, setType] = useState('named');
  const [attempt, setAttempt] = useState(() => readPendingPatrolRoute(publishStorageKey));
  const defaultMapId = preferredPatrolMap(catalog.maps, { selectedId: preferredMapId })?.mapId || '';
  const [named, setNamed] = useState(() => {
    const inputs = attempt?.body.inputs;
    return {
      name: attempt?.body.name || '', mapId: inputs?.map_id || defaultMapId,
      checkpointCount: inputs?.checkpoints.length ?? 3,
      checkpoints: inputs?.checkpoints.map(newPatrolPoint) ?? resizePatrolPoints([], 3),
      repeatCount: inputs?.patrol_repeat_count ?? 1, maxSpeedMps: inputs?.max_speed_mps ?? .25,
    };
  });
  const [draft, setDraft] = useState(() => ({
    name: '', mapId: defaultMapId,
    checkpoints: [newPoint()], repeatCount: 3, maxSpeedMps: .25, moveTimeoutSec: 60, sensingWindowSec: 12,
  }));
  const [errors, setErrors] = useState([]), [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const frozen = busy || uncertain || !!attempt;
  useEffect(() => {
    if (!defaultMapId || frozen) return;
    setNamed(previous => fillPatrolDraftMap(previous, catalog.maps, defaultMapId));
    setDraft(previous => fillPatrolDraftMap(previous, catalog.maps, defaultMapId));
  }, [catalog.maps, defaultMapId, frozen]);
  const endpoints = catalog.endpoints.filter(point => endpointAvailable(point, draft.mapId));
  const zones = catalog.zones.filter(zone => zone.mapId === draft.mapId && zone.active);
  const map = catalog.maps.find(item => item.mapId === draft.mapId);
  const points = draft.checkpoints.map(point => endpoints.find(item => item.endpointId === point.endpointId));
  const canPick = !frozen && map?.status === 'ACTIVE' && (draft.checkpoints.length < 5 || draft.checkpoints.some(point => !point.endpointId));
  const namedActive = catalog.maps.some(item => item.mapId === named.mapId && item.status === 'ACTIVE');
  const minWindow = draft.checkpoints.some(point => point.sensingType === 'PATROL_FALL') ? 3 : 1;

  function change(patch) {
    setDraft(previous => ({ ...previous, ...patch }));
    setErrors([]);
  }
  function changePoint(key, patch) {
    change({ checkpoints: draft.checkpoints.map(point => point.key === key ? { ...point, ...patch } : point) });
  }
  function movePoint(index, offset) {
    const checkpoints = [...draft.checkpoints];
    [checkpoints[index], checkpoints[index + offset]] = [checkpoints[index + offset], checkpoints[index]];
    change({ checkpoints });
  }
  function chooseEndpoint(endpoint) {
    if (!canPick) return;
    const empty = draft.checkpoints.find(point => !point.endpointId);
    if (empty) changePoint(empty.key, { endpointId: endpoint.endpointId });
    else if (draft.checkpoints.length < 5) change({ checkpoints: [...draft.checkpoints, { ...newPoint(), endpointId: endpoint.endpointId }] });
  }

  function changeNamed(patch) {
    setNamed(previous => ({ ...previous, ...patch }));
    setErrors([]);
  }

  function recordAttempt(value) {
    if (value) sessionStorage.setItem(publishStorageKey, JSON.stringify(value));
    else sessionStorage.removeItem(publishStorageKey);
    setAttempt(value);
  }

  async function saveNamed() {
    if (!attempt) {
      const errors = patrolTemplateErrors(named, catalog);
      if (!named.name.trim()) errors.unshift('Nhập tên tuyến tuần tra.');
      if (errors.length) { setErrors(errors); return; }
    }
    lock.current = true; setBusy(true); setErrors([]);
    try {
      const current = attempt ?? { key: crypto.randomUUID(), body: { name: named.name.trim(), inputs: patrolTemplateInputs(named) } };
      if (!attempt) recordAttempt(current);
      const result = await patrolApi.createRoute(current.body, { headers: { 'Idempotency-Key': current.key } });
      if (!result?.routeId || !result.workflowId) throw new Error('Máy chủ chưa xác nhận mã tuyến đã lưu.');
      recordAttempt(null);
      onCreated({ routeId: result.routeId, workflowId: result.workflowId });
      toast.success('Đã lưu tuyến tuần tra', result.name || current.body.name);
    } catch (cause) {
      if (cause.status >= 400 && cause.status < 500 && ![408, 429].includes(cause.status)) recordAttempt(null);
      toast.error('Không thể lưu tuyến tuần tra', cause.message);
    } finally {
      lock.current = false; setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (lock.current || uncertain) return;
    if (type === 'named') {
      await saveNamed();
      return;
    }
    const validation = patrolDraftErrors(draft, catalog);
    if (validation.length) { setErrors(validation); return; }
    lock.current = true; setBusy(true); setErrors([]);
    try {
      const result = await patrolApi.createWorkflow({
        ...draft, name: draft.name.trim(),
        checkpoints: draft.checkpoints.map(({ endpointId, sensingType, zoneId }) => ({
          endpointId, sensingType, zoneId: sensingType === 'PATROL_FALL' ? null : zoneId,
        })),
      });
      if (!result?.workflowId) throw new Error('Máy chủ chưa trả mã tuyến.');
      onCreated({ workflowId: result.workflowId });
      toast.success('Đã phát hành tuyến tuần tra', draft.name.trim());
    } catch (error) {
      const unknown = !error.status || error.status >= 500;
      setUncertain(unknown);
      toast.error('Không thể phát hành tuyến tuần tra', error.message);
    } finally { lock.current = false; setBusy(false); }
  }

  const publishLabel = type === 'named' ? (attempt ? 'Kiểm tra lượt lưu' : 'Lưu tuyến tuần tra') : 'Tạo & phát hành tuyến';
  return <Modal title="Tạo tuyến tuần tra" onClose={onClose} busy={busy} wide>
    <form onSubmit={submit} className="pt-create-form pt-run-composer">
      <div className="pt-form-body">
        <fieldset className="pt-route-kind" disabled={frozen}><legend>Loại tuyến</legend>
          <label><input type="radio" name="route-kind" checked={type === 'named'} onChange={() => { setType('named'); setErrors([]); }}/> Tuyến theo mẫu</label>
          <label><input type="radio" name="route-kind" checked={type === 'fixed'} onChange={() => { setType('fixed'); setErrors([]); }}/> Quan sát nâng cao</label>
        </fieldset>
        {type === 'named' ? <NamedPatrolFields catalog={catalog} draft={named} onChange={changeNamed} disabled={frozen}/> : <>
          <PatrolMapField catalog={catalog} value={draft.mapId} checkpoints={draft.checkpoints} disabled={frozen}
            onChange={mapId => change({ mapId, checkpoints: draft.checkpoints.map(point => ({ ...point, endpointId: '', zoneId: '' })) })}/>
          <label className="pt-field">Tên tuyến
            <input autoFocus required maxLength={160} value={draft.name} onChange={event => change({ name: event.target.value })} disabled={frozen}/>
          </label>
          {map?.status === 'ACTIVE' && <>
          <div className="pt-create-map">
            <PatrolMapPreview map={map} points={points} zones={zones} availableEndpoints={endpoints} onEndpoint={canPick ? chooseEndpoint : undefined}
              simulationId={points.length > 1 && points.every(Boolean) ? map.mapId : undefined}/>
            {canPick && <p className="pt-muted">Chọn điểm trực tiếp trên bản đồ hoặc trong danh sách bên dưới.</p>}
          </div>
          <div className="pt-section-label"><h4>Thứ tự các điểm</h4><span>{draft.checkpoints.length}/5 điểm</span></div>
          <ol className="pt-draft-points">{draft.checkpoints.map((point, index) => <li key={point.key}>
            <span className="pt-point-number">{index + 1}</span>
            <div className="pt-point-fields">
              <label className="pt-field">Điểm đến {index + 1}
                <select required disabled={frozen} value={point.endpointId} onChange={event => changePoint(point.key, { endpointId: event.target.value })}>
                  <option value="">Chọn điểm đến</option>
                  {endpoints.map(item => <option key={item.endpointId} value={item.endpointId}>{item.endpointName || item.endpointCode}</option>)}
                </select>
              </label>
              <label className="pt-field">Hoạt động tại điểm {index + 1}
                <select required disabled={frozen} value={point.sensingType} onChange={event => changePoint(point.key, { sensingType: event.target.value, zoneId: '' })}>
                  <option value="">Chọn hoạt động kiểm tra</option>
                  {SENSING_OPTIONS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                </select>
              </label>
              {point.sensingType && point.sensingType !== 'PATROL_FALL' && <label className="pt-field pt-field-full">Vùng kiểm tra {index + 1}
                <select required disabled={frozen} value={point.zoneId} onChange={event => changePoint(point.key, { zoneId: event.target.value })}>
                  <option value="">Chọn vùng đã cấu hình</option>
                  {zones.filter(zone => point.sensingType !== 'RESTRICTED_ZONE' || zone.zoneType === 'KEEP_OUT')
                    .map(zone => <option key={zone.zoneId} value={zone.zoneId}>{zone.zoneName}</option>)}
                </select>
              </label>}
            </div>
            <div className="pt-point-tools">
              <button type="button" aria-label={`Đưa điểm ${index + 1} lên`} disabled={frozen || index === 0} onClick={() => movePoint(index, -1)}>↑</button>
              <button type="button" aria-label={`Đưa điểm ${index + 1} xuống`} disabled={frozen || index + 1 === draft.checkpoints.length} onClick={() => movePoint(index, 1)}>↓</button>
              <button type="button" aria-label={`Xóa điểm ${index + 1}`} disabled={frozen || draft.checkpoints.length === 1}
                onClick={() => change({ checkpoints: draft.checkpoints.filter(item => item.key !== point.key) })}><Icon name="close"/></button>
            </div>
          </li>)}</ol>
          <Button icon="plus" disabled={frozen || draft.checkpoints.length >= 5 || !endpoints.length}
            onClick={() => change({ checkpoints: [...draft.checkpoints, newPoint()] })}>Thêm điểm đến</Button>
          {!catalog.endpointsFailed && !endpoints.length && <p className="pt-notice">Bản đồ này chưa có điểm đến khả dụng. <Link to="/admin/map">Mở trang Bản đồ để thêm điểm.</Link></p>}
          <div className="pt-form-grid pt-form-grid-three">
            <label className="pt-field">Chế độ lặp
              <select value={draft.repeatCount === 0 ? 'continuous' : 'finite'} disabled={frozen} onChange={event => change({ repeatCount: event.target.value === 'continuous' ? 0 : 3 })}>
                <option value="finite">Theo số vòng</option><option value="continuous">Liên tục đến khi dừng</option>
              </select>
            </label>
            {draft.repeatCount !== 0 && <label className="pt-field">Số vòng
              <input type="number" min="1" max="1000" required disabled={frozen} value={draft.repeatCount} onChange={event => change({ repeatCount: numberValue(event.target.value) })}/>
            </label>}
            <label className="pt-field">Vận tốc tối đa (m/s)
              <input type="number" min="0.05" max="0.60" step="0.01" required disabled={frozen} value={draft.maxSpeedMps} onChange={event => change({ maxSpeedMps: numberValue(event.target.value) })}/>
            </label>
            <label className="pt-field">Thời gian quan sát (giây)
              <input type="number" min={minWindow} max="30" required disabled={frozen} value={draft.sensingWindowSec} onChange={event => change({ sensingWindowSec: numberValue(event.target.value) })}/>
            </label>
          </div>
          </>}
        </>}
        {attempt && <p className="pt-notice" role="status">Lượt lưu đang chờ xác nhận. Kiểm tra lại để nhận kết quả cho cùng tuyến.</p>}
        {uncertain && <p className="pt-notice" role="status">Kiểm tra danh sách tuyến đã phát hành trước khi gửi lại.</p>}
        {errors.length > 0 && <div className="pt-alert" role="alert"><ul>{errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
      </div>
      <footer className="pt-dialog-footer">
        <Button disabled={busy} onClick={onClose}>{uncertain ? 'Đóng và tải lại danh sách' : 'Để sau'}</Button>
        <Button type="submit" tone="primary" disabled={busy || uncertain || (type === 'fixed' ? map?.status !== 'ACTIVE' || !endpoints.length : !attempt && !namedActive)}>{busy ? 'Đang lưu…' : publishLabel}</Button>
      </footer>
    </form>
  </Modal>;
}
