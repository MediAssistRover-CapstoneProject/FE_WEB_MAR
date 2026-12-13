import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Layers, LocateFixed, Map as MapIcon, Maximize2, Minimize2, Minus, Plus, RotateCw, Scan, X } from 'lucide-react';
import { request } from '../../../features/robotOperations/api.js';
import { loadSavedMap } from '../../../features/robotOperations/savedMap.js';
import { endpointHeading, mapGeometry, snapMapPoint } from '../../../features/facility/mapCoordinates.js';
import { endpointFloorIssue, floorUnavailable, onMapFloor, pointFloorWarning, readMapFloor } from '../../../features/facility/mapFloor.js';
import { clipMapPolygon, mapZoneShapes } from '../../../features/facility/mapZones.js';
import { insideMap, localToWorld, presentationFeatureKind, roomLabelPosition, svgPoint, worldToLocal } from '../../../features/facility/mapPresentation.js';
import { contentBounds, normalizeRotation, rotationBounds, toView } from '../../../features/facility/mapPresentationView.js';
import { featureAlignment, nearestAlignment } from '../../../features/facility/mapDisplayAlignment.js';
import { endpointRadius } from '../../../features/facility/mapMarkerSize.js';
import useMapImageAlignment from '../../../features/facility/useMapImageAlignment.js';
import { imagePoint, imagePolygon } from '../../../features/operations/monitorGeometry.js';
import { matchingPresentation, pixelToLocal } from '../../../features/operations/monitorPresentation.js';
import MapChargingStation from '../../../features/maps/components/MapChargingStation.jsx';
import MapPresentationCanvas from '../mapStudio/MapPresentationCanvas.jsx';
import './roomMap.css';

const mapStates = { ACTIVE: 'Đang hoạt động', DRAFT: 'Nháp', INACTIVE: 'Chưa kích hoạt', ARCHIVED: 'Đã lưu trữ' };
const original = { features: [], rotationDegrees: 0, backgroundColor: '#fff' };
const canLink = p => !p.roomId && p.active && p.accessible;
const label = p => p.endpointName || p.endpointCode || 'Điểm đến';

function useMapAsset(map, revision, onFloorChange) {
  const [asset, setAsset] = useState(null);
  const [error, setError] = useState('');
  const id = map?.mapId;
  useEffect(() => {
    setAsset(null); setError(''); onFloorChange(null);
    if (!id) return;
    const controller = new AbortController(), { signal } = controller;
    let url;
    const load = async () => {
      const [{ metadata, blob }, presentation] = await Promise.all([
        loadSavedMap(id, request, signal),
        request(`/api/v1/maps/${encodeURIComponent(id)}/presentation/published`, { signal }).catch(() => null),
      ]);
      if (signal.aborted) return;
      if (map.assetHash && metadata.asset_hash !== map.assetHash) throw Error('Ảnh bản đồ chưa khớp phiên bản đã chọn.');
      const geometry = mapGeometry(metadata);
      const published = matchingPresentation(presentation, metadata);
      const source = published?.source ?? { ...geometry, widthPx: metadata.width_px, heightPx: metadata.height_px };
      const floor = await readMapFloor(metadata, blob).catch(() => null);
      if (signal.aborted) return;
      url = URL.createObjectURL(blob);
      setAsset({ source, metadata, document: published?.document ?? original, url, floor });
      onFloorChange(floor);
    };
    load().catch(cause => { if (!signal.aborted) setError(cause.message || 'Không tải được bản đồ.'); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [id, map?.assetHash, map?.versionNo, revision, onFloorChange]);
  return { asset, error };
}

// All overlays are in the published drawing's local metres, including on older scans
// without the pixel-centre matrix. The robot view and this map use the same fit.
function project(asset, rooms, endpoints, zones) {
  const { source, metadata, document } = asset;
  const fromPixel = p => pixelToLocal(p, source);
  const matrix = metadata.pixel_center_to_map;
  const toLocal = p => {
    if (!matrix) return worldToLocal(p, source);
    const pixel = imagePoint(p, metadata);
    return pixel && fromPixel(pixel);
  };
  const byRoom = new Map(rooms.map(r => [r.roomId, r]));
  const roomByCode = new Map(rooms.map(r => [r.roomCode, r.roomId]));
  const roomByPoint = new Map(endpoints.map(p => [p.endpointId, p.roomId]));
  const outlines = [], chargers = new Set();
  for (const f of document.features) {
    if (presentationFeatureKind(f) === 'CHARGER' && f.endpointId) chargers.add(f.endpointId);
    if (f.type !== 'ROOM') continue;
    const id = f.roomId || (f.roomCode && roomByCode.get(f.roomCode)) || roomByPoint.get(f.endpointId);
    if (byRoom.has(id)) outlines.push({ feature: f, room: byRoom.get(id) });
  }
  const markers = endpoints.map(endpoint => ({ endpoint, at: toLocal(endpoint) }))
    .filter(({ at }) => at && insideMap(at, source));
  const areas = mapZoneShapes(zones, metadata.map_id, points => matrix
    ? imagePolygon(points, metadata).map(fromPixel)
    : clipMapPolygon(points.map(([xM, yM]) => toLocal({ xM, yM })), source.widthM, source.heightM));
  const localPoints = markers.map(p => p.at).concat(areas.flatMap(zone => zone.points));
  return { markers, areas, outlines, chargers, localPoints, toLocal, byRoom };
}

function Tool({ name, icon: Icon, ...props }) {
  return <button className="rmw-tool" type="button" aria-label={name} title={name} {...props}><Icon size={17} aria-hidden="true" /></button>;
}

function LayerMenu({ layers, setLayers, rotate, align }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const outside = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return <div ref={ref} className="rmw-layers" onKeyDown={e => {
    if (e.key === 'Escape') { setOpen(false); ref.current.firstChild.focus(); }
  }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <Tool name="Lớp bản đồ" icon={Layers} aria-expanded={open} onClick={() => setOpen(!open)} />
    {open && <div className="rmw-menu" role="group" aria-label="Hiển thị bản đồ">
      <div><strong>Lớp bản đồ</strong><Tool name="Đóng tùy chọn" icon={X} onClick={() => setOpen(false)} /></div>
      {Object.entries({ names: 'Tên phòng', points: 'Điểm đích', zones: 'Vùng vận hành' }).map(([key, title]) =>
        <label key={key}><input type="checkbox" checked={layers[key]} onChange={e => setLayers({ ...layers, [key]: e.target.checked })} />{title}</label>)}
      <div>
        <button type="button" onClick={rotate}><RotateCw size={15} /> Xoay 90°</button>
        <button type="button" disabled={!align} onClick={align}>Căn thẳng</button>
      </div>
    </div>}
  </div>;
}

// The inverse SVG transform removes presentation rotation, zoom, letterboxing and pan.
// Only snap to the underlying occupancy grid, never to a cosmetic room polygon.
function useGestures({ asset, draft, drawing, locked, onDraftChange, onPlacementEnd, unit, pan, setPan, zoom }) {
  const content = useRef(null), drag = useRef(null), suppress = useRef(false);
  const [warning, setWarning] = useState('');
  const floor = asset?.floor;
  const movable = !!draft && !!floor && !locked;
  useEffect(() => { drag.current = null; setWarning(''); }, [asset, drawing, draft?.endpointId, locked]);
  const world = (e, inverse) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
    return localToWorld({ x: p.x, y: asset.source.heightM - p.y }, asset.source);
  };
  const valid = position => {
    const p = position && snapMapPoint(floor.geometry, position.xM, position.yM);
    if (!p || !onMapFloor(floor, position.xM, position.yM) || endpointFloorIssue(floor, floor.mapId, p)) {
      setWarning(pointFloorWarning);
      return null;
    }
    setWarning(''); return p;
  };
  const start = e => {
    if (e.button !== 0 || !e.isPrimary || drag.current) return;
    suppress.current = false;
    const start = { id: e.pointerId, x: e.clientX, y: e.clientY };
    if (drawing || (movable && e.target.closest('[data-draft-endpoint]'))) {
      if (!movable) return;
      // Hold the same coordinate frame for the entire gesture. A dirty-state
      // message in the editor can move the SVG after the first pointer event.
      const inverse = content.current?.getScreenCTM()?.inverse();
      if (!inverse) return;
      const origin = world(e, inverse);
      if (drawing) {
        const p = valid(origin);
        if (!p) return;
        onDraftChange(p);
      }
      drag.current = { ...start, inverse, origin, mode: drawing ? 'heading' : 'move', point: draft };
    } else if (zoom > 1) {
      drag.current = { ...start, mode: 'pan', pan };
      return;
    } else return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = e => {
    const g = drag.current;
    if (g?.id !== e.pointerId) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!suppress.current && Math.hypot(dx, dy) < (g.mode === 'heading' ? 6 : 4)) return;
    suppress.current = true;
    if (g.mode === 'pan') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setPan({ x: g.pan.x - dx * unit, y: g.pan.y - dy * unit });
      return;
    }
    if (!movable) return;
    const pos = world(e, g.inverse);
    if (g.mode === 'heading') onDraftChange({ yawRad: endpointHeading(g.origin, pos) });
    if (g.mode === 'move') {
      const next = valid({ xM: Number(g.point.xM) + pos.xM - g.origin.xM, yM: Number(g.point.yM) + pos.yM - g.origin.yM });
      if (next) onDraftChange(next);
    }
  };
  const end = e => {
    const g = drag.current;
    if (g?.id !== e.pointerId) return;
    drag.current = null;
    if (g.mode === 'heading') { suppress.current = true; onPlacementEnd(); }
  };
  const button = (action, name, selected) => action && !drawing ? {
    role: 'button', tabIndex: 0, 'aria-label': name, 'aria-pressed': selected, className: 'rmw-pick',
    onClick: () => { if (!suppress.current) action(); },
    onKeyDown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); } },
  } : {};
  return { warning, button, handlers: {
    contentRef: content, onPointerDown: start, onPointerMove: move, onPointerUp: end,
    onPointerCancel: end, onLostPointerCapture: end,
    onPointerLeave: e => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) end(e); },
  } };
}

function RoomMarkers({ projection, source, rotation, pinRadius, unit, room, point, draft, linked, linking, targetId, onPickRoom, onPickPoint, busy, button, showPoints }) {
  const order = new Map(linked.map((p, index) => [p.endpointId, index + 1]));
  const chosen = linking ? targetId : point?.endpointId;
  const pins = [...projection.markers];
  if (draft) {
    const at = projection.toLocal({ xM: Number(draft.xM), yM: Number(draft.yM) });
    if (draft.xM !== '' && draft.yM !== '' && at && insideMap(at, source)) {
      const old = pins.findIndex(p => p.endpoint.endpointId === draft.endpointId);
      if (old >= 0) pins.splice(old, 1);
      pins.push({ endpoint: draft, at });
    }
  }
  const priority = ({ endpoint: p }) => p.endpointId === chosen ? 3 : linking && canLink(p) ? 2 : order.has(p.endpointId) ? 1 : 0;
  return <>
    {projection.outlines.map(({ feature, room: item }) => {
      const selected = item.roomId === room?.roomId;
      return <polygon key={feature.id} data-room-id={item.roomId}
        points={feature.points.map(p => p.x + ',' + (source.heightM - p.y)).join(' ')}
        fill={selected ? '#2166e61a' : 'transparent'} stroke={selected ? '#2563eb' : 'none'}
        strokeLinejoin="round" strokeWidth="2.5" vectorEffect="non-scaling-stroke"
        {...button(!busy && !linking && (() => onPickRoom(item.roomId)), 'Chọn phòng ' + item.roomName, selected)}>
        <title>{item.roomName}</title>
      </polygon>;
    })}
    {pins.sort((a, b) => priority(a) - priority(b)).map(({ at, endpoint: p }) => {
      const id = p.endpointId, num = order.get(id), selected = id === chosen, editing = p === draft;
      const candidate = linking && canLink(p);
      if (!num && !candidate && (!showPoints || p.active === false || projection.chargers.has(id))) return null;
      const clickable = !busy && !editing && (linking ? candidate : projection.byRoom.has(p.roomId));
      const { x, y } = svgPoint(at, source);
      const color = editing ? '#d97706' : candidate ? '#04775e' : p.active === false ? '#64748b' : '#2563eb';
      const radius = unit * (num || selected ? 11 : Math.max(5, Math.min(pinRadius / unit, 9)));
      return <g key={id} transform={`translate(${x} ${y})`} data-endpoint-id={id}
        data-draft-endpoint={editing || undefined} data-endpoint-state={p.active === false ? 'inactive' : 'active'}
        {...button(clickable && (() => onPickPoint(p)), 'Chọn điểm ' + label(p), selected)}>
        <title>{label(p)}{!p.active ? ' · Ngừng sử dụng' : ''}</title>
        <circle r={unit * 14} fill="transparent" />
        {selected && <circle r={radius + unit * 5} fill={color} fillOpacity=".18" />}
        {editing && <path transform={`rotate(${(source.originYawRad - Number(p.yawRad || 0)) * 180 / Math.PI}) scale(${unit})`}
          d="M9 -6L26 0L9 6Z" fill={color} stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />}
        {p.endpointType === 'CHARGER' && !num && !candidate
          ? <MapChargingStation point={{ x: 0, y: 0 }} radius={Math.max(pinRadius, unit * 9)} rotation={rotation} label={label(p)} />
          : <circle r={radius} fill={num && !selected ? '#fff' : color} stroke={num && !selected ? color : '#fff'} strokeWidth={1.8} vectorEffect="non-scaling-stroke" />}
        {num && <text transform={`rotate(${-rotation})`} dominantBaseline="central" textAnchor="middle"
          pointerEvents="none" fontSize={(num > 99 ? 9 : 12) * unit} fontWeight="700" fill={selected ? '#fff' : color}>{num}</text>}
      </g>;
    })}
  </>;
}

const initialPan = { x: 0, y: 0 };
const emptyView = { ...initialPan, width: 1, height: 1 };
const clip = (n, min, max) => Math.max(min, Math.min(max, n));

function RoomMapView(props) {
  const { map, maps, floor, rooms, zones, endpoints, room, point, linking, targetId,
    onMapChange, expanded, onToggleExpand, busy, draft, drawing, locked, onFloorChange } = props;
  const [revision, retry] = useState(0);
  const { asset, error } = useMapAsset(map, revision, onFloorChange);
  const scan = useMapImageAlignment(asset?.url);
  const projection = useMemo(() => asset && project(asset, rooms, endpoints, zones), [asset, rooms, endpoints, zones]);
  const [layers, setLayers] = useState({ names: true, zones: true, points: true });
  const [angle, setAngle] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState(initialPan);
  const [size, setSize] = useState({ width: 600, height: 400 });
  const canvas = useRef(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  const source = asset?.source;
  const rotation = angle ?? asset?.document.rotationDegrees ?? 0;
  const alignment = useMemo(() => asset && (featureAlignment(asset.document.features, rotation)
    ?? nearestAlignment(scan.angle, rotation)), [asset, scan.angle, rotation]);
  const fit = useMemo(() => !asset ? emptyView : contentBounds(source, asset.document.features, [], rotation,
    { outline: scan.outline, localPoints: projection.localPoints }), [asset, source, rotation, scan.outline, projection]);
  const bounds = source ? rotationBounds(source, rotation) : fit;
  const width = fit.width / zoom, height = fit.height / zoom;
  const left = fit.x + (fit.width - width) / 2, top = fit.y + (fit.height - height) / 2;
  const pan = zoom === 1 ? initialPan : {
    x: clip(offset.x, bounds.x - left, bounds.x + bounds.width - width - left),
    y: clip(offset.y, bounds.y - top, bounds.y + bounds.height - height - top),
  };
  const unit = Math.max(width / size.width, height / size.height);
  const span = Math.max(fit.width, fit.height);
  const gestures = useGestures({ ...props, asset, unit, zoom, pan, setPan: setOffset });
  const activeId = linking && targetId ? targetId : point?.endpointId;
  const shape = projection?.outlines.find(o => o.room.roomId === room?.roomId);
  const target = projection?.markers.find(m => m.endpoint.endpointId === activeId)?.at
    ?? (shape && roomLabelPosition(shape.feature));
  const focus = target && toView(target, source, rotation);
  const focusX = focus && focus.x - fit.x - fit.width / 2;
  const focusY = focus && focus.y - fit.y - fit.height / 2;
  useEffect(() => {
    if (focusX != null && focusY != null) setOffset({ x: focusX, y: focusY });
    else { setOffset(initialPan); setZoom(1); }
  }, [activeId, room?.roomId, focusX, focusY]);
  const reset = () => { setZoom(1); setOffset(initialPan); };
  const rotate = value => { setAngle(value); reset(); };
  const scale = n => {
    const next = clip(Math.round(zoom * n * 100) / 100, 1, 6);
    if (next === 1) reset();
    else { setZoom(next); setOffset(pan); }
  };
  const move = e => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Home') reset();
    else if (e.key === '+' || e.key === '=') scale(1.4);
    else if (e.key === '-') scale(1 / 1.4);
    else if (zoom > 1 && e.key.startsWith('Arrow')) {
      const x = (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0) * width / 8;
      const y = (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0) * height / 8;
      setOffset({ x: pan.x + x, y: pan.y + y });
    } else return;
    e.preventDefault();
  };
  const view = !map ? 'empty' : error ? 'error' : !asset ? 'loading' : asset.document === original ? 'original' : 'published';
  const state = map && (mapStates[map.status] || map.status);
  const notice = asset && !asset.floor ? floorUnavailable : gestures.warning;
  return <div className="rmw-map" data-expanded={expanded}>
    <div className="rmw-toolbar">
      <div className="rmw-info">
        <span className="rmw-icon"><MapIcon size={19} /></span>
        <div>
          <strong title={floor?.floorName}>{floor?.floorName || 'Bản đồ tầng'}</strong>
          <select value={map?.mapId || ''} aria-label="Bản đồ của phòng" disabled={busy || !maps.length}
            title={map?.mapName} onChange={e => onMapChange(e.target.value)}>
            {!map && <option value="">{maps.length ? 'Chọn bản đồ' : 'Chưa có bản đồ'}</option>}
            {maps.map(m => <option key={m.mapId} value={m.mapId}>
              {m.mapName} · v{m.versionNo}{m.mapId !== map?.mapId && m.status ? ' · ' + (mapStates[m.status] || m.status) : ''}
            </option>)}
          </select>
        </div>
        {state && <span className="rmw-state" data-active={map.status === 'ACTIVE'}>{state}</span>}
      </div>
      <div className="rmw-tools">
        <Tool name="Thu nhỏ bản đồ" icon={Minus} onClick={() => scale(1 / 1.4)} disabled={!asset || zoom <= 1} />
        <span>{Math.round(zoom * 100)}%</span>
        <Tool name="Phóng to bản đồ" icon={Plus} onClick={() => scale(1.4)} disabled={!asset || zoom >= 6} />
        <Tool name="Vừa khung bản đồ" icon={Scan} onClick={reset} disabled={!asset} />
        <LayerMenu layers={layers} setLayers={setLayers} rotate={() => rotate(normalizeRotation(rotation + 90))}
          align={alignment != null && (() => rotate(alignment))} />
        <Tool name={expanded ? 'Thu gọn bản đồ' : 'Mở rộng bản đồ'}
          icon={expanded ? Minimize2 : Maximize2} onClick={onToggleExpand} />
      </div>
    </div>
    <div className="rmw-canvas" data-map-view={view} ref={canvas} data-names={layers.names} data-pan={zoom > 1}
      data-drawing={!!drawing} data-editable={!!draft && !locked && !!asset?.floor}>
      {asset ? <MapPresentationCanvas source={source} document={{ ...asset.document, rotationDegrees: rotation }}
        imageUrl={scan.url || asset.url} preview labelsAboveOverlays endpointSpan={span}
        zones={layers.zones ? projection.areas : []} viewBox={[left + pan.x, top + pan.y, width, height].join(' ')}
        aria-label="Bản đồ đối chiếu phòng" role="group" {...gestures.handlers} onKeyDown={move}
        afterLabels={<RoomMarkers {...props} projection={projection} source={source} rotation={rotation}
          unit={unit} pinRadius={endpointRadius(span)} showPoints={layers.points} button={gestures.button} />} />
        : <div className="rmw-placeholder" role="status">
          <MapIcon size={32} />
          {error || (map ? 'Đang tải bản đồ…' : 'Tầng này chưa có bản đồ.')}
          {error && <button type="button" onClick={() => retry(n => n + 1)}>Thử lại</button>}
        </div>}
    </div>
    {notice && <div role="status" className="rmw-notice">{notice}
      {asset && !asset.floor && <button type="button" onClick={() => retry(n => n + 1)}>Thử lại</button>}
    </div>}
    <div className="rmw-legend">
      {view === 'original' && <span>Bản đồ gốc</span>}
      {shape && <span className="rmw-selected">Đang chọn</span>}
      {linking ? <span className="rmw-dot rmw-candidate">Có thể gắn</span>
        : layers.points && !!projection?.markers.length && <span className="rmw-dot">Điểm đến</span>}
      {layers.zones && projection?.areas.some(z => z.type === 'KEEP_OUT') && <span className="rmw-zone">Vùng cấm</span>}
      <button type="button" className="rmw-focus" aria-label="Định vị phòng" disabled={!focus}
        onClick={() => { setOffset({ x: focusX, y: focusY }); setZoom(Math.max(2, zoom)); }}>
        <LocateFixed size={15} /> Định vị<span>phòng</span>
      </button>
      <Link to={map ? '/admin/map?mapId=' + encodeURIComponent(map.mapId) : '/admin/map'}
        target="_blank" rel="noopener noreferrer" title="Mở Map Studio" aria-label="Mở Map Studio">
        <span>Map Studio</span><ArrowUpRight size={16} />
      </Link>
    </div>
  </div>;
}

export default function RoomMap(props) {
  const { map } = props;
  return <RoomMapView key={[map?.mapId, map?.assetHash, map?.versionNo].join(':')} {...props} />;
}
