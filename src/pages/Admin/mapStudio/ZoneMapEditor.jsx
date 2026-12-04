import { useEffect, useMemo, useRef, useState } from 'react';
import { confirmAction } from '../../../shared/ui/appDialog.js';
import { parseZonePolygon, ZONE_CATEGORIES } from '../../../features/facility/facilityContract.js';
import { floorUnavailable, polygonOnFloor, zoneFloorWarning } from '../../../features/facility/mapFloor.js';
import { polygonPoints, zoneColors } from '../../../features/facility/mapZones.js';
import CatalogMapHeading from './CatalogMapHeading.jsx';
import FacilityGeometryPreview from '../../../features/facility/components/FacilityGeometryPreview.jsx';
import ZoneFields from './ZoneFields.jsx';
import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import './zoneMapEditor.css';

const measure = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const searchable = value => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');

function nextCode(zones) {
  const used = new Set(zones.map(z => z.zoneCode?.toUpperCase()));
  let number = 1;
  while (used.has('ZONE_' + String(number).padStart(3, '0'))) number++;
  return 'ZONE_' + String(number).padStart(3, '0');
}

function ZoneDirectory({ zones, hidden, busy, onSelect }) {
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const term = searchable(query.trim());
  const rows = zones.filter(z => (filter === 'all' || z.active === (filter === 'active'))
    && searchable([z.zoneName, z.zoneCode].join(' ')).includes(term));
  return <section className="zm-saved" hidden={hidden} aria-label="Vùng đã lưu">
    <header className="zm-side-heading"><h3 tabIndex={-1}>Vùng đã lưu</h3><span className="zm-count">{zones.length}</span></header>
    {zones.length > 0 && <>
      <label className="zm-search"><Icon name="search"/>
        <input type="search" aria-label="Tìm vùng" placeholder="Tìm tên hoặc mã vùng" value={query} onChange={e => setQuery(e.target.value)}/>
      </label>
      <nav className="zm-filters" aria-label="Lọc danh sách vùng">
        {[['all', 'Tất cả'], ['active', 'Đang hoạt động'], ['inactive', 'Đã ngừng']].map(([value, label]) =>
          <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
      </nav>
    </>}
    {rows.length ? <ul className="zm-list">{rows.map(z => <li key={z.zoneId}>
      <button type="button" disabled={busy} onClick={() => onSelect(z.zoneId)}>
        <i aria-hidden="true" className={'zm-swatch' + (z.active ? '' : ' inactive')} style={{color: zoneColors[z.zoneType]}}/>
        <span><strong>{z.zoneName || z.zoneCode}</strong><small>{ZONE_CATEGORIES[z.zoneType] || z.zoneType} · {z.zoneCode}</small>
          {!z.active && <small className="zm-inactive-label">Đã ngừng hoạt động</small>}
        </span><Icon name="chevron"/>
      </button>
    </li>)}</ul> : <p className="zm-empty">{zones.length ? 'Không tìm thấy vùng phù hợp.' : 'Bản đồ này chưa có vùng nào.'}</p>}
  </section>;
}

function ZoneLifecycle({ selected, locked, canManage, busy, dirty, ready, onToggle }) {
  const [reason, setReason] = useState('');
  useEffect(() => setReason(''), [selected.active]);
  const canUpdate = !locked && !dirty && reason.trim().length >= 5 && (selected.active || ready);
  return <details className="zm-manage">
    <summary>Trạng thái hoạt động <span className={'zm-state' + (selected.active ? ' active' : '')}>{selected.active ? 'Đang hoạt động' : 'Đã ngừng'}</span></summary>
    <section aria-label="Trạng thái vùng">
      {canManage && <form onSubmit={e => { e.preventDefault(); if (canUpdate) onToggle(reason); }}>
        <fieldset disabled={locked || dirty}>
          <label className="ls-field"><span>Lý do đổi trạng thái vùng</span>
            <textarea required minLength={5} maxLength={500} rows={2} placeholder="Nhập lý do (5–500 ký tự)" value={reason} onChange={e => setReason(e.target.value)}/>
          </label>
          <button type="submit" className={'ls-btn ' + (selected.active ? 'danger' : 'primary')} disabled={!canUpdate}>
            {busy ? 'Đang cập nhật…' : selected.active ? 'Ngừng hoạt động vùng' : 'Kích hoạt lại vùng'}
          </button>
        </fieldset>
        {dirty && <small role="status">Lưu hoặc bỏ thay đổi trước khi đổi trạng thái vùng.</small>}
      </form>}
      <small>Robot áp dụng thay đổi sau khi nhận cấu hình vùng mới.</small>
    </section>
  </details>;
}

function showOnMobile(ref) {
  if (window.matchMedia('(max-width: 900px)').matches) {
    requestAnimationFrame(() => ref.current?.scrollIntoView({block: 'start'}));
  }
}

export default function ZoneMapEditor({ map, zones, endpoints, zone, setZone, drawing, setDrawing, busy, canManage,
  onNew, onBrowse, onSelect, onSave, hasUnsavedChanges, onToggleActive }) {
  const readOnly = !canManage || map.status === 'ARCHIVED';
  const locked = busy || readOnly;
  const selected = zones.find(z => z.zoneId === zone?.zoneId);
  const isDrawing = !!zone && drawing && !readOnly;
  const [floor, setFloor] = useState(null);
  const mapRef = useRef(null), sideRef = useRef(null), coordinatesRef = useRef(null);
  const json = zone?.polygonJson;
  const points = useMemo(() => polygonPoints(json), [json]);
  const issue = useMemo(() => {
    if (points.length < 3) return '';
    if (points.length > 256) return 'Một vùng có tối đa 256 đỉnh.';
    try { parseZonePolygon(json); } catch (error) { return error.message; }
    if (floor?.mapId !== map.mapId) return floorUnavailable;
    return polygonOnFloor(floor, points) ? '' : zoneFloorWarning;
  }, [json, points, floor, map.mapId]);
  const ready = points.length >= 3 && !issue;
  const area = Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0)) / 2;
  const code = zone?.zoneCode?.trim() || nextCode(zones);
  const changePoints = update => setZone(current => current && { ...current,
    polygonJson: JSON.stringify({points: update(polygonPoints(current.polygonJson))}, null, 2) });
  const create = event => {
    onNew();
    if (event.detail === 0) requestAnimationFrame(() => sideRef.current?.querySelector('form input')?.focus());
    else showOnMobile(mapRef);
  };
  const browse = () => {
    onBrowse();
    requestAnimationFrame(() => sideRef.current?.querySelector('h3')?.focus({preventScroll: true}));
    showOnMobile(sideRef);
  };
  const confirmDiscard = () => !hasUnsavedChanges || confirmAction('Bỏ thay đổi chưa lưu của vùng này?');
  const select = async id => {
    if (busy || id === zone?.zoneId || !await confirmDiscard()) return;
    onSelect(id);
    requestAnimationFrame(() => sideRef.current?.querySelector('.zm-detail-title')?.focus({preventScroll: true}));
    showOnMobile(sideRef);
  };
  const startBoundary = () => { setDrawing(true); showOnMobile(mapRef); };
  const finishBoundary = () => {
    setDrawing(false);
    sideRef.current?.querySelector('form input')?.focus({preventScroll: true});
    showOnMobile(sideRef);
  };
  const enterCoordinates = () => {
    setDrawing(false);
    coordinatesRef.current.open = true;
    coordinatesRef.current.querySelector('textarea')?.focus();
  };
  const save = e => {
    e.preventDefault();
    if (!locked && ready) onSave({...zone, zoneCode: code});
  };
  const revealInvalid = e => {
    for (let el = e.target.closest('details'); el; el = el.parentElement.closest('details')) el.open = true;
  };
  let guide = zones.length ? 'Chọn vùng trên bản đồ hoặc trong danh sách.' : 'Ranh giới vùng sẽ hiển thị trên bản đồ này.';
  if (zone) guide = 'Ranh giới vùng đang chọn';
  if (readOnly) guide = map.status === 'ARCHIVED' ? 'Bản đồ đã lưu trữ · Chỉ xem' : 'Bản đồ vùng · Chỉ xem';
  if (isDrawing) guide = 'Bấm lần lượt ít nhất 3 góc trên phần sàn trắng.';
  return <div className={'catalog-map-workspace zm-editor' + (zone ? ' is-editing' : ' is-browsing')} data-map-id={map.mapId}>
    <CatalogMapHeading map={map} createLabel="Tạo vùng" onCreate={!readOnly && (!zone || selected) ? create : undefined}
      primary={!zone} disabled={busy || hasUnsavedChanges}/>
    <section ref={mapRef} className="ls-panel catalog-map-canvas zm-map-panel" aria-label="Bản đồ vùng">
      <header className={'zm-map-guide' + (isDrawing ? ' drawing' : '')}>
        <span>{isDrawing && <strong>Vẽ ranh giới</strong>}{guide}</span>
        {isDrawing && <button type="button" className="zm-link" onClick={enterCoordinates}>Nhập tọa độ</button>}
      </header>
      <FacilityGeometryPreview map={map} zones={zones} endpoints={endpoints} zoneEdit={zone} onFloorChange={setFloor}
        editorWorkspace zoneCanClose={ready} showInactiveZones drawing={isDrawing && !busy} onZone={select}
        onPoint={point => changePoints(previous => [...previous, [point.xM, point.yM]])}/>
      {isDrawing ? <div className="zm-draw-tools" role="group" aria-label="Vẽ ranh giới">
        <span className="zm-progress" role="status">{points.length} đỉnh{ready && ' · ' + measure.format(area) + ' m²'}</span>
        <button type="button" className="ls-btn small" disabled={busy || !points.length} onClick={() => changePoints(previous => previous.slice(0, -1))}>Bỏ đỉnh cuối</button>
        <button type="button" className="ls-btn small" disabled={busy || !points.length} onClick={() => changePoints(() => [])}>Vẽ lại</button>
        <button type="button" className="ls-btn primary" disabled={busy || !ready} onClick={finishBoundary}><Icon name="check"/>Hoàn tất vẽ</button>
        {issue && <p className="ls-error" role="alert">{issue}</p>}
      </div> : zones.length > 0 && <div className="zm-legend" aria-label="Chú giải vùng">
        {Object.entries(ZONE_CATEGORIES).filter(([type]) => zones.some(z => z.active && z.zoneType === type)).map(([type, label]) =>
          <span key={type}><i className="zm-swatch" style={{color: zoneColors[type]}}/>{label}</span>)}
        {zones.some(z => !z.active) && <span><i className="zm-swatch inactive"/>Đã ngừng</span>}
      </div>}
    </section>
    <aside ref={sideRef} className="ls-panel catalog-map-sidebar zm-properties">
      <ZoneDirectory zones={zones} hidden={!!zone} busy={busy} onSelect={select}/>
      {zone && <>
        <header className="zm-side-heading"><h3 className="zm-detail-title" tabIndex={-1}>{selected ? readOnly ? 'Chi tiết vùng' : 'Chỉnh sửa vùng' : 'Vùng mới'}</h3>
          {selected && <button type="button" className="zm-link" disabled={busy} aria-label="Danh sách vùng"
            onClick={async () => { if (await confirmDiscard()) browse(); }}>Danh sách</button>}
        </header>
        <form aria-label={selected ? 'Chi tiết vùng' : 'Tạo vùng'} onSubmit={save} onInvalidCapture={revealInvalid}>
          <fieldset disabled={locked}>
            <ZoneFields key={zone.zoneId || 'new'} zone={zone} setZone={setZone} code={code} points={points} area={area}
              ready={ready} floorIssue={issue} coordinatesRef={coordinatesRef} onManualFocus={() => setDrawing(false)}
              boundaryAction={!isDrawing && !readOnly && <button type="button" className="zm-boundary-action" onClick={startBoundary}>{points.length ? 'Chỉnh ranh giới' : 'Vẽ vùng'}</button>}/>
            {!readOnly && <div className="catalog-save-bar zm-save-bar">
              <button type="submit" className="ls-btn primary" disabled={!ready || !zone.zoneName?.trim() || (selected && !hasUnsavedChanges)}>
                {busy ? 'Đang lưu…' : selected ? 'Lưu thay đổi' : 'Lưu vùng'}
              </button>
              <button type="button" className="ls-btn" onClick={selected ? () => onSelect(selected.zoneId) : browse}>{selected ? 'Bỏ thay đổi' : 'Hủy tạo vùng'}</button>
            </div>}
          </fieldset>
        </form>
        {selected && <ZoneLifecycle key={selected.zoneId} selected={selected} locked={locked} canManage={!readOnly}
          busy={busy} dirty={hasUnsavedChanges} ready={ready} onToggle={onToggleActive}/>}
      </>}
    </aside>
  </div>;
}
