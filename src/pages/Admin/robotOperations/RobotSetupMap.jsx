import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BatteryCharging, Expand, LocateFixed, Map as MapIcon, MapPinned, Minus, Plus, RefreshCw, Shrink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from '../../../shared/notifications/toast.js';
import { endpointHeading, snapMapPoint } from '../../../features/facility/mapCoordinates.js';
import { endpointRadius } from '../../../features/facility/mapMarkerSize.js';
import { setupContext, setupLivePose } from '../../../features/robotOperations/robotSetup.js';
import { presentationFeatureKind, worldToLocal } from '../../../features/facility/mapPresentation.js';
import { contentBounds, rotationBounds, toView } from '../../../features/facility/mapPresentationView.js';
import { mapViewport } from '../../../features/operations/monitorPresentation.js';
import MapPresentationCanvas from '../mapStudio/MapPresentationCanvas.jsx';
import MapRobotMarker from '../../../features/maps/components/MapRobotMarker.jsx';

const number = value => Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 });

function MapHeader({ label, controls }) {
  return <header className="rsu-panel-heading rsu-map-heading">
    <div className="rsu-map-title">
      <h3 id="rsu-active-map-label"><MapIcon aria-hidden="true" />Bản đồ vận hành</h3>
      <span title={label} aria-labelledby="rsu-active-map-label">{label}</span>
    </div>
    {controls}
  </header>;
}

function MapTools({ zoom, setZoom, canShowFullMap }) {
  const [fullscreen, setFullscreen] = useState(false);
  const tools = useRef(null);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === tools.current?.closest('.rsu-map-card'));
    onChange();
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFullscreen = async () => {
    try {
      if (fullscreen) await document.exitFullscreen();
      else await tools.current.closest('.rsu-map-card').requestFullscreen();
    } catch {
      toast.error('Không thể chuyển chế độ toàn màn hình.');
    }
  };
  const action = fullscreen ? 'Thoát toàn màn hình' : 'Xem bản đồ toàn màn hình';
  return <div className="rsu-map-tools" ref={tools}>
    <div className="rsu-zoom">
      <button type="button" aria-label="Thu nhỏ bản đồ thiết lập" title={zoom === 1 && canShowFullMap ? 'Xem toàn bộ bản đồ' : 'Thu nhỏ'} disabled={zoom <= (canShowFullMap ? 0 : 1)}
        onClick={() => setZoom(zoom <= 1 ? 0 : Math.max(1, zoom / 1.3))}><Minus /></button>
      <button type="button" aria-label="Vừa khung" title="Vừa khung" onClick={() => setZoom(1)}><LocateFixed /><span>Vừa khung</span></button>
      <button type="button" aria-label="Phóng to bản đồ thiết lập" title="Phóng to" disabled={zoom >= 5}
        onClick={() => setZoom(zoom === 0 ? 1 : Math.min(5, zoom * 1.3))}><Plus /></button>
    </div>
    {document.fullscreenEnabled && <button type="button" aria-label={action} title={action} onClick={toggleFullscreen}>{fullscreen ? <Shrink /> : <Expand />}</button>}
  </div>;
}

export default memo(function RobotSetupMap({ label, asset, showEndpoints, presentation, presentationNotice, endpoints, seed, pose, snapshot, poseFeed, allowLivePose, choosing, disabled, onPoint, onEndpoint, onLoaded, onImageError, onReload, reloading }) {
  const svgRef = useRef(null), worldRef = useRef(null), drag = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [followScope, setFollowScope] = useState(null);
  useEffect(() => {
    if (choosing && window.matchMedia('(max-width: 820px)').matches) {
      svgRef.current?.closest('.rsu-map-view')?.scrollIntoView({ block: 'center' });
    }
  }, [choosing]);
  useEffect(() => {
    if (!asset?.url || asset.loaded) return;
    // A drawing can hide the raster completely; still verify that the original
    // navigation image decodes before enabling any localization commands.
    const image = new Image();
    image.onload = onLoaded; image.onerror = onImageError; image.src = asset.url;
    return () => { image.onload = null; image.onerror = null; };
  }, [asset?.url, asset?.loaded, onLoaded, onImageError]);
  const livePose = useSyncExternalStore(poseFeed.subscribe, poseFeed.getSnapshot, poseFeed.getSnapshot);
  const current = (allowLivePose && setupLivePose(livePose, snapshot, asset)) || pose;
  const scope = JSON.stringify([asset?.mapId, asset?.metadata.asset_hash, setupContext(snapshot)]);
  const remembered = useRef(null);
  if (remembered.current?.scope !== scope) remembered.current = null;
  if (current) remembered.current = { scope, pose: current };
  const displayPose = current || remembered.current?.pose;
  // Fit the published floor plan and saved points, independently of live pose updates.
  const drawingBounds = useMemo(() => {
    if (!presentation) return null;
    const { source, document } = presentation;
    const rotation = document.rotationDegrees ?? 0;
    const bounds = contentBounds(source, document.features, endpoints, rotation);
    const full = rotationBounds(source, rotation);
    return bounds.width < full.width || bounds.height < full.height ? bounds : null;
  }, [presentation, endpoints]);
  const chargers = useMemo(() => new Set(presentation?.document.features
    .filter(feature => presentationFeatureKind(feature) === 'CHARGER')
    .map(feature => feature.endpointId)), [presentation]);
  if (!asset) return <>
    <MapHeader label={label} />
    <div className="rsu-map-empty"><MapPinned aria-hidden="true" /><strong>Chờ bản đồ đang hoạt động</strong><p>Bản đồ và vị trí robot sẽ xuất hiện tại đây.</p></div>
  </>;
  const map = asset.geometry, yaw = map.originYawRad, w = map.widthM, h = map.heightM;
  const corners = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => ({ x: map.originXM + Math.cos(yaw) * x - Math.sin(yaw) * y, y: map.originYM + Math.sin(yaw) * x + Math.cos(yaw) * y }));
  const left = Math.min(...corners.map(p => p.x)), right = Math.max(...corners.map(p => p.x)), bottom = Math.min(...corners.map(p => p.y)), top = Math.max(...corners.map(p => p.y));
  const scale = Math.max(1, zoom);
  const size = Math.max(right - left, top - bottom), pad = size * .05, width = (right - left + 2 * pad) / scale, height = (top - bottom + 2 * pad) / scale;
  // Keep the full map available if a robot or an existing seed is outside the drawing.
  const outsideDrawing = point => {
    const { source, document } = presentation;
    const { x, y } = toView(worldToLocal(point, source), source, document.rotationDegrees);
    const bounds = drawingBounds;
    return x < bounds.x || y < bounds.y || x > bounds.x + bounds.width || y > bounds.y + bounds.height;
  };
  const fit = drawingBounds && ![displayPose, choosing ? null : seed].some(point => point && outsideDrawing(point)) ? drawingBounds : undefined;
  // Zoom 0 always shows the full extent, zoom 1 fits the drawing.
  const fittedSpan = fit ? Math.min(Math.max(w, h), Math.max(fit.width, fit.height)) : Math.max(w, h);
  const unit = fittedSpan / 90;
  const pointRadius = endpointRadius(fittedSpan);
  const worldPoint = (event, inverse) => {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse);
    return { xM: p.x, yM: -p.y };
  };
  const marker = (point, color, label, key) => point && <g key={key} className="rsu-pose-marker" data-pose={key} transform={`translate(${point.xM} ${-point.yM})`} pointerEvents="none">
    {key === 'seed' ? <>
      <circle r={unit * 1.8} fill={color} opacity=".13" />
      <g transform={`rotate(${-point.yawRad * 180 / Math.PI})`}><circle r={unit * .65} fill={color} stroke="white" strokeWidth={unit * .2} /><path d={`M ${unit * .5} 0 H ${unit * 2.6} M ${unit * 1.6} ${-unit * .8} L ${unit * 2.6} 0 L ${unit * 1.6} ${unit * .8}`} fill="none" stroke={color} strokeWidth={unit * .4} strokeLinecap="round" strokeLinejoin="round" /></g>
    </> : <g transform={`rotate(${-point.yawRad * 180 / Math.PI})`}><MapRobotMarker length={unit * 3.2} live={key === 'verified'} /></g>}
    <title>{label}</title>
  </g>;
  const release = () => { drag.current = null; };
  const pointerEvents = { style: { touchAction: choosing ? 'none' : 'pan-y', cursor: choosing && !disabled ? 'crosshair' : 'default' }, onPointerDown: event => {
      if (!choosing || disabled || !asset.loaded || event.button !== 0) return;
      // A layout change while the pointer is held must not rotate the selected heading.
      const inverse = worldRef.current?.getScreenCTM()?.inverse(); if (!inverse) return;
      const p = worldPoint(event, inverse), point = snapMapPoint(map, p.xM, p.yM); if (!point) return;
      event.preventDefault(); drag.current = { point, inverse, x: event.clientX, y: event.clientY };
      event.currentTarget.setPointerCapture(event.pointerId); onPoint({ ...point, yawRad: seed?.yawRad || 0 });
    }, onPointerMove: event => {
      if (!drag.current || !choosing || disabled) return;
      const p = worldPoint(event, drag.current.inverse);
      if (Math.hypot(event.clientX - drag.current.x, event.clientY - drag.current.y) > 5) onPoint({ ...drag.current.point, yawRad: endpointHeading(drag.current.point, p) });
    }, onPointerUp: release, onPointerCancel: release, onLostPointerCapture: release };
  const overlay = <g ref={worldRef} className="rsu-world-overlay" transform={presentation ? `translate(0 ${h}) rotate(${yaw * 180 / Math.PI}) translate(${-map.originXM} ${map.originYM})` : undefined}>
      {showEndpoints && endpoints.map(point => <g key={point.endpointId} data-seed-endpoint={point.endpointId} role="button" tabIndex={disabled ? -1 : 0} aria-label={`Chọn vị trí ${point.endpointName}`} aria-disabled={disabled} transform={`translate(${point.xM} ${-point.yM})`} onPointerDown={event => event.stopPropagation()} onClick={() => { if (!disabled) onEndpoint(point); }} onKeyDown={event => { if (!disabled && ['Enter', ' '].includes(event.key)) { event.preventDefault(); onEndpoint(point); } }}>
        <circle r={Math.max(unit * 1.7, pointRadius)} fill="transparent" />
        {!chargers.has(point.endpointId) && <circle r={pointRadius} fill={point.endpointType === 'PARK' ? '#0d9488' : '#526887'} stroke="white" strokeWidth={1.8} vectorEffect="non-scaling-stroke" />}
        <title>{point.endpointName}</title>
      </g>)}
      {marker(seed, '#d97706', 'Vị trí khởi tạo dự kiến', 'seed')}
      {marker(displayPose, current ? '#2563eb' : '#8793a3', current ? 'Vị trí robot đã xác minh' : 'Vị trí cuối — đang chờ xác minh', current ? 'verified' : 'last')}
    </g>;
  const follow = followScope === scope && !showEndpoints && zoom > 1 ? displayPose : null;
  const local = follow && presentation && worldToLocal(follow, presentation.source);
  const pixel = local ? { x: local.x * presentation.source.widthPx / w, y: (h - local.y) * presentation.source.heightPx / h } : undefined;
  const view = presentation && mapViewport(presentation.source, presentation.document.rotationDegrees ?? 0, scale, pixel, zoom === 0 ? undefined : fit);
  const centerX = follow?.xM ?? (left + right) / 2, centerY = follow?.yM ?? (bottom + top) / 2;
  return <>
    <MapHeader label={label} controls={<MapTools zoom={zoom} setZoom={value => {
      if (value <= 1) setFollowScope(null);
      setZoom(value);
    }} canShowFullMap={!!fit} />} />
    <div className="rsu-map-view" data-map-view={presentation ? 'published' : 'original'}>
      {choosing && <p className="rsu-pick-hint" role="status">Chọn vị trí rồi kéo theo hướng robot đang quay.</p>}
      <div className="rsu-map-stage">
        {presentation ? <MapPresentationCanvas source={presentation.source} document={presentation.document} preview labelsAboveOverlays svgRef={svgRef}
          imageUrl={asset.url}
          viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} role="img" aria-label="Bản đồ thiết lập vận hành" {...pointerEvents}>
          {overlay}
        </MapPresentationCanvas> : <svg ref={svgRef} role="img" aria-label="Bản đồ thiết lập vận hành" viewBox={`${centerX - width / 2} ${-centerY - height / 2} ${width} ${height}`} {...pointerEvents}>
          <image href={asset.url} x="0" y={-h} width={w} height={h} preserveAspectRatio="none" transform={`translate(${map.originXM} ${-map.originYM}) rotate(${-yaw * 180 / Math.PI})`} onLoad={onLoaded} onError={onImageError} style={{ imageRendering: 'pixelated' }} />
          {overlay}
        </svg>}
      </div>
      {!asset.loaded && <p className="rsu-map-loading" role="status">Đang tải ảnh bản đồ…</p>}
      {presentationNotice && <p className="rsu-presentation-status" role="status">
        {presentationNotice}
        {!presentation && <Link className="rsu-text-link" to={`/admin/map?mapId=${encodeURIComponent(asset.mapId)}&stage=presentation`}>Mở bản chỉnh sửa →</Link>}
      </p>}
      <div className="rsu-map-legend">
        <span><i className="rsu-dot rsu-dot-blue" />Đã xác minh</span>
        <span><i className="rsu-dot rsu-dot-last" />Vị trí cuối</span>
        {chargers.size > 0 && <span><BatteryCharging aria-hidden="true" />Trạm sạc</span>}
        {showEndpoints && <>
          <span><i className="rsu-dot rsu-dot-orange" />Vị trí khởi tạo</span>
          <span><i className="rsu-dot rsu-dot-teal" />Điểm đỗ</span>
          <span><i className="rsu-dot rsu-dot-saved" />Điểm đã lưu</span>
        </>}
        {!showEndpoints && displayPose && <button type="button" className="rsu-text-button" aria-pressed={!!follow}
          onClick={() => { setFollowScope(follow ? null : scope); setZoom(follow ? 1 : Math.max(1.8, zoom)); }}>
          <LocateFixed aria-hidden="true" />{follow ? 'Xem toàn bản đồ' : current ? 'Về vị trí robot' : 'Về vị trí cuối'}
        </button>}
      </div>
      <footer className="rsu-map-footer">
        <span data-setup-position><LocateFixed aria-hidden="true" />{displayPose
          ? `${current ? 'Robot' : 'Vị trí cuối'}: X ${number(displayPose.xM)} m · Y ${number(displayPose.yM)} m · ${number(displayPose.yawRad * 180 / Math.PI)}°${current ? '' : ' · Đang chờ xác minh'}`
          : 'Chưa xác minh vị trí robot trên bản đồ.'}</span>
        <button type="button" className="rsu-text-button" disabled={reloading} onClick={onReload}><RefreshCw aria-hidden="true" />Tải lại bản đồ</button>
      </footer>
    </div>
  </>;
});
