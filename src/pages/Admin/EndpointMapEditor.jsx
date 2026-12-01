import { useRef, useState } from 'react';
import { confirmAction } from '../../components/appDialog.js';
import { ENDPOINT_CATEGORIES } from '../../features/facility/facilityContract.js';
import { endpointFloorIssue } from '../../features/facility/mapFloor.js';
import FacilityGeometryPreview from './FacilityGeometryPreview.jsx';
import EndpointFields, { EndpointLifecycle } from './EndpointFields.jsx';
import { Icon } from './patrol/PatrolUi.jsx';
import './endpointMapEditor.css';

const measure = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const searchable = value => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');

function EndpointList({ points, onSelect, busy }) {
  const [query, setQuery] = useState('');
  const filter = searchable(query.trim());
  const rows = points.filter(point => searchable(`${point.endpointName} ${point.endpointCode}`).includes(filter));
  return <section aria-label="Điểm đã lưu" className="ep-directory">
    <header className="ep-side-heading"><h3>Điểm đã lưu</h3><span className="ep-count">{points.length}</span></header>
    {points.length > 0 && <label className="ep-search"><Icon name="search"/>
      <input type="search" aria-label="Tìm điểm đích" placeholder="Tìm tên hoặc mã điểm" value={query} onChange={e => setQuery(e.target.value)}/>
    </label>}
    {rows.length ? <ul className="ep-point-list">{rows.map(point => (
      <li key={point.endpointId}><button type="button" data-endpoint-id={point.endpointId} disabled={busy} onClick={() => onSelect(point)}>
        <i className={'ep-point-dot ' + (!point.active || !point.accessible ? 'inactive' : '')} aria-hidden="true"/>
        <span><strong>{point.endpointName}</strong><small>{point.endpointCode} · {ENDPOINT_CATEGORIES[point.endpointType] || point.endpointType}</small>
          {(!point.active || !point.accessible) && <small>{point.active ? 'Không thể tiếp cận' : 'Ngừng sử dụng'}</small>}
        </span><Icon name="chevron"/>
      </button></li>
    ))}</ul> : <p className="ep-list-empty">{points.length ? 'Không tìm thấy điểm phù hợp.' : 'Bản đồ này chưa có điểm đích.'}</p>}
  </section>;
}

export default function EndpointMapEditor({ map, zones, rooms, endpoints, endpoint, setEndpoint, onNew, drawing, setDrawing, busy, onSave, hasUnsavedChanges, onToggleActive }) {
  const locked = busy || map.status === 'ARCHIVED';
  const selected = endpoints.find(point => point.endpointId === endpoint?.endpointId);
  const [floor, setFloor] = useState(null);
  const floorIssue = endpointFloorIssue(floor, map.mapId, endpoint);
  const hasPosition = endpoint?.xM != null && endpoint.xM !== '' && endpoint?.yM != null && endpoint.yM !== '';
  const mapRef = useRef(null), sideRef = useRef(null), poseRef = useRef(null);
  const showOnMobile = ref => {
    if (window.matchMedia('(max-width: 900px)').matches) {
      requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'start' }));
    }
  };
  const startPlacement = () => { setDrawing(true); showOnMobile(mapRef); };
  const enterCoordinates = () => {
    setDrawing(false);
    if (poseRef.current) {
      poseRef.current.open = true;
      poseRef.current.querySelector('input')?.focus();
    }
  };
  const create = event => {
    onNew(); startPlacement();
    if (event.detail === 0) requestAnimationFrame(() => sideRef.current?.querySelector('form input')?.focus());
  };
  const showList = () => { setEndpoint(null); setDrawing(false); showOnMobile(sideRef); };
  const back = async () => {
    if (!hasUnsavedChanges || await confirmAction('Bỏ thay đổi chưa lưu và quay lại danh sách điểm đích?')) showList();
  };
  const select = point => {
    if (busy || hasUnsavedChanges || (endpoint && !selected)) return false;
    setEndpoint({ ...point }); setDrawing(false);
    return true;
  };
  const pickFromList = point => { if (select(point)) showOnMobile(sideRef); };
  const endPlacement = () => {
    setDrawing(false);
    showOnMobile(sideRef);
  };
  let guide = endpoints.length ? 'Chọn một điểm trên bản đồ để xem chi tiết.' : 'Chọn Tạo điểm đích để đặt điểm đầu tiên.';
  if (endpoint) guide = hasPosition ? 'Kéo điểm đang chỉnh để đổi vị trí, sau đó lưu.' : 'Chọn vị trí trên bản đồ hoặc nhập tọa độ trong biểu mẫu.';
  if (map.status === 'ARCHIVED') guide = 'Bản đồ đã lưu trữ.';
  if (drawing && !locked) guide = 'Chạm hoặc bấm vào sàn trắng để đặt điểm. Kéo trước khi thả để chọn hướng.';
  return <div className={'ep-editor' + (endpoint ? ' is-editing' : ' is-browsing')} data-map-id={map.mapId}>
    <header className="ep-workspace-heading">
      <span className="ep-map-symbol"><Icon name="map"/></span>
      <div className="ep-map-title"><h3>{map.mapName}</h3>
        <p>Phiên bản {map.versionNo} · {measure.format(map.widthM)} × {measure.format(map.heightM)} m · {measure.format(map.resolutionMPerPixel * 100)} cm/ô</p>
      </div>
      {(!endpoint || selected) && <button type="button" className={'ls-btn ep-create' + (!endpoint ? ' primary' : '')}
        disabled={locked || hasUnsavedChanges} onClick={create}><Icon name="plus"/>Tạo điểm đích</button>}
    </header>
    <section ref={mapRef} className="ls-panel ep-map-panel" aria-label="Bản đồ điểm đích">
      <div className={'ep-map-guide' + (drawing ? ' placing' : '')}>
        <span className="ep-guide-dot" aria-hidden="true"/>
        <span>{guide}</span>
        {drawing && <button type="button" className="ep-text-button" onClick={enterCoordinates}>Nhập tọa độ</button>}
      </div>
      <FacilityGeometryPreview map={map} zones={zones} endpoints={endpoints} endpointEdit={endpoint} endpointWorkspace
        onFloorChange={setFloor} showInactiveEndpoints drawing={!!endpoint && drawing && !locked} allowDraftMove={!locked}
        onEndpoint={select} onPoint={point => setEndpoint(current => current && { ...current, ...point })} onPlacementEnd={endPlacement}/>
      <div className="ep-legend"><span><i className="saved"/>Đang hoạt động</span>
        {endpoints.some(point => !point.active) && <span><i className="inactive"/>Ngừng sử dụng</span>}
        {hasPosition && !floorIssue && <span><i className="draft"/>Đang chỉnh</span>}
      </div>
    </section>
    <aside ref={sideRef} className="ls-panel ep-properties">
      {!endpoint ? <EndpointList points={endpoints} busy={busy} onSelect={pickFromList}/> : <>
        <header className="ep-side-heading">
          <h3>{selected ? 'Chỉnh điểm đích' : 'Điểm đích mới'}</h3>
          {selected && <button type="button" className="ep-text-button" disabled={busy} aria-label="Danh sách điểm đích" onClick={back}>Danh sách</button>}
        </header>
        <form aria-label={selected ? 'Chỉnh điểm đích' : 'Tạo điểm đích'} onSubmit={e => { e.preventDefault(); if (!locked && !floorIssue) onSave(); }}>
          <fieldset disabled={locked}>
            <EndpointFields compact poseRef={poseRef} endpoint={endpoint} setEndpoint={setEndpoint} mapId={map.mapId} zones={zones} rooms={rooms}/>
            {!drawing && <button type="button" className="ep-position-action" onClick={startPlacement}><Icon name="map"/>{selected || endpoint.xM !== '' ? 'Đặt lại vị trí / hướng' : 'Chọn vị trí trên bản đồ'}</button>}
            {floorIssue && <p className="ls-error" role="alert">{floorIssue}</p>}
            <div className="ep-save-bar">
              <button type="submit" disabled={!!floorIssue || (selected && !hasUnsavedChanges)} className="ls-btn primary">{busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Lưu điểm đích'}</button>
              <button type="button" className="ls-btn" onClick={selected ? () => {setEndpoint({ ...selected }); setDrawing(false);} : showList}>{selected ? 'Bỏ thay đổi' : 'Hủy tạo điểm'}</button>
            </div>
          </fieldset>
        </form>
        {selected && <details className="ep-manage"><summary>Trạng thái sử dụng</summary>
          <EndpointLifecycle point={selected} locked={locked || (!selected.active && !!floorIssue)} busy={busy} hasUnsavedChanges={hasUnsavedChanges} onToggleActive={onToggleActive}/>
        </details>}
      </>}
    </aside>
  </div>;
}
