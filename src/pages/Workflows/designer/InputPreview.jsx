import { useState } from 'react';
import { availableDestinations } from '../../../features/workflows/designer/designerModel.js';
import { roomIsOperational } from '../../../features/facility/roomAvailability.js';
import { variableValueError } from '../../../features/workflows/designer/stepCatalog.js';
import { Field, JsonField } from '../../../features/workflows/components/WorkflowFields.jsx';
import { toast } from '../../../shared/notifications/toast.js';

export default function InputPreview({ document, catalog, catalogError, loading, onRetry, onClose }) {
  const [values, setValues] = useState(() => Object.fromEntries(document.variables.filter(v => Object.hasOwn(v, 'defaultValue')).map(v => [v.key, v.defaultValue])));
  const [rooms, setRooms] = useState({}), [submitted, setSubmitted] = useState(false), [jsonErrors, setJsonErrors] = useState({});
  const update = (variable, value) => {
    setSubmitted(false);
    setValues(previous => { const next = { ...previous, [variable.key]: value }; if (variable.kind === 'map') document.variables.filter(v => v.mapVariable === variable.key).forEach(v => delete next[v.key]); return next; });
    if (variable.kind === 'map') setRooms(previous => { const next = { ...previous }; document.variables.filter(v => v.mapVariable === variable.key).forEach(v => delete next[v.key]); return next; });
  };
  const errors = {};
  document.variables.forEach(v => {
    const error = variableValueError(values[v.key], v);
    if (error) errors[v.key] = error;
    if (values[v.key] && v.kind === 'map' && !catalog.maps.some(m => m.mapId === values[v.key] && m.status === 'ACTIVE')) errors[v.key] = 'Bản đồ không còn hoạt động';
    if (values[v.key] && v.kind === 'endpoint' && !availableDestinations(catalog, values[v.mapVariable], rooms[v.key]).some(e => e.endpointId === values[v.key])) errors[v.key] = 'Điểm đến không thuộc bản đồ/phòng đang chọn hoặc không khả dụng';
    if (jsonErrors[v.key]) errors[v.key] = 'JSON chưa hợp lệ';
  });
  const checkInputs = () => {
    setSubmitted(true);
    if (!Object.keys(errors).length) toast.success('Đầu vào hợp lệ');
  };
  return <div className="wfd-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section className="wfd-modal" role="dialog" aria-modal="true" aria-labelledby="wfd-preview-title"><header><div><small>XEM TRƯỚC ĐẦU VÀO</small><h2 id="wfd-preview-title">{document.workflow.workflowName}</h2></div><button aria-label="Đóng xem trước" onClick={onClose}>×</button></header><p className="wfd-muted">Thử biểu mẫu người sử dụng sẽ điền khi gọi quy trình. Thao tác này không tạo nhiệm vụ.</p>{loading && <p role="status">Đang tải danh mục…</p>}{catalogError && <p className="wfd-error" role="alert">{catalogError} <button onClick={onRetry}>Tải lại danh mục</button></p>}<div className="wfd-preview-fields">{!document.variables.length && <p>Quy trình này chưa khai báo biến đầu vào.</p>}{document.variables.map(v => {
    const value = values[v.key], mapId = values[v.mapVariable], endpoints = availableDestinations(catalog, mapId, rooms[v.key]);
    const matchingRooms = catalog.rooms.filter(room => roomIsOperational(room, catalog.maps.filter(map => map.mapId === mapId), catalog.endpoints));
    return <div key={v.key} className="wfd-preview-variable">{v.kind === 'endpoint' && v.selection === 'room-endpoint' && <Field label={`Phòng · ${v.label}`}><select disabled={!mapId || loading || !!catalogError} value={rooms[v.key] ?? ''} onChange={e => { setRooms(previous => ({ ...previous, [v.key]: e.target.value })); update(v, undefined); }}><option value="">Chọn phòng</option>{matchingRooms.map(r => <option key={r.roomId} value={r.roomId}>{r.roomName} · {r.roomCode}</option>)}</select></Field>}{['object', 'array'].includes(v.kind) ? <JsonField label={v.label + (v.required ? ' *' : '')} value={value} onChange={(next, raw) => { update(v, next); setJsonErrors(previous => ({ ...previous, [v.key]: raw !== undefined })); }} /> : <Field label={v.label + (v.required ? ' *' : '')} help={v.description}>{v.kind === 'map' ? <select value={value ?? ''} disabled={loading || !!catalogError} onChange={e => update(v, e.target.value || undefined)}><option value="">Chọn bản đồ</option>{catalog.maps.filter(m => m.status === 'ACTIVE').map(m => <option key={m.mapId} value={m.mapId}>{m.mapName}</option>)}</select> : v.kind === 'endpoint' ? <select value={value ?? ''} disabled={!mapId || loading || !!catalogError || v.selection === 'room-endpoint' && !rooms[v.key]} onChange={e => update(v, e.target.value || undefined)}><option value="">{mapId ? 'Chọn endpoint' : 'Chọn bản đồ trước'}</option>{endpoints.map(e => <option key={e.endpointId} value={e.endpointId}>{e.endpointName} · {e.endpointCode}</option>)}</select> : v.kind === 'select' || v.kind === 'boolean' ? <select value={value === undefined ? '' : String(value)} onChange={e => update(v, e.target.value === '' ? undefined : v.kind === 'boolean' ? e.target.value === 'true' : e.target.value)}><option value="">Chọn giá trị</option>{(v.kind === 'boolean' ? [{ value: 'true', label: 'Đúng' }, { value: 'false', label: 'Sai' }] : v.options ?? []).map(o => <option key={typeof o === 'object' ? o.value : o} value={typeof o === 'object' ? o.value : o}>{typeof o === 'object' ? o.label : o}</option>)}</select> : <input type={['integer', 'number'].includes(v.kind) ? 'number' : 'text'} step={v.kind === 'integer' ? '1' : 'any'} value={value ?? ''} onChange={e => update(v, e.target.value === '' ? undefined : ['integer', 'number'].includes(v.kind) ? Number(e.target.value) : e.target.value)} />}</Field>}{v.kind === 'endpoint' && mapId && (v.selection !== 'room-endpoint' || rooms[v.key]) && !endpoints.length && !loading && <p className="wfd-muted">{rooms[v.key] ? 'Phòng này chưa có endpoint khả dụng trên bản đồ đã chọn.' : 'Bản đồ này chưa có endpoint khả dụng.'}</p>}{submitted && errors[v.key] && <p role="alert" className="wfd-error">{errors[v.key]}</p>}</div>;
  })}</div><footer><button onClick={onClose}>Đóng</button><button className="primary" disabled={loading || !!catalogError} onClick={checkInputs}>Kiểm tra đầu vào</button></footer></section></div>;
}
