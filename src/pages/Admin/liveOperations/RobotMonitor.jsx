import PatrolCheckpointProgress from '../../../features/patrol/components/PatrolCheckpointProgress.jsx';
import { PATROL_RESUME_BLOCK_LABELS, jobStatus as patrolJobStatus, patrolHoldSummary } from '../../../features/patrol/patrolModel.js';
import { lazy, memo, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { readCatalog } from '../../../shared/api/contractRequest.js';
import { request } from '../../../features/robotOperations/api.js';
import { loadSavedMap } from '../../../features/robotOperations/savedMap.js';
import { imagePoint, imagePolygon, matchingPlan, monitorPoseScope, monitorPoseView } from '../../../features/operations/monitorGeometry.js';
import { ZONE_CATEGORIES } from '../../../features/facility/facilityContract.js';
import { mapViewport, matchingPresentation, pixelToLocal } from '../../../features/operations/monitorPresentation.js';
import { contentBounds } from '../../../features/facility/mapPresentationView.js';
import { presentationFeatureKind } from '../../../features/facility/mapPresentation.js';
import { endpointRadius } from '../../../features/facility/mapMarkerSize.js';
import useMapImageAlignment from '../../../features/facility/useMapImageAlignment.js';
import MapPresentationCanvas from '../mapStudio/MapPresentationCanvas.jsx';
import { mapZoneShapes, zoneColors } from '../../../features/facility/mapZones.js';
import { cameraZoneStatus } from '../../../features/media/cameraZones.js';
import MapZonePolygons from '../../../features/maps/components/MapZonePolygons.jsx';
import MapChargingStation, { ChargingStationGlyph } from '../../../features/maps/components/MapChargingStation.jsx';
import { allowedJobActions, dataFreshness, jobPresentation, newerJob, selectedStep, statusInfo, stepTitle } from '../../../features/operations/liveOperations.js';
import RobotCamera from '../robotOperations/RobotCamera.jsx';
import { useJobFeed } from '../../../features/operations/useJobFeed.js';
import { useRobotRealtime } from '../../../features/operations/useRobotRealtime.js';
import { robotConnection } from '../../../features/operations/robotConnection.js';
import MissionProgress from './MissionProgress.jsx';
import OperationsIcon from './OperationsIcon.jsx';
import RobotBattery, { useRobotBatteryRead } from './RobotBattery.jsx';
import MapRobotMarker from '../../../features/maps/components/MapRobotMarker.jsx';
import BrandMark from '../../../shared/ui/BrandMark.jsx';
import './robotMonitor.css';

const dateTime = value => value ? new Date(value).toLocaleString('vi-VN') : 'Chưa ghi nhận';
const noMapItems = [];
const LiveMap3D = lazy(() => import('./LiveMap3D.jsx').catch(() => ({ default: LiveMap3DUnavailable })));

function LiveMap3DUnavailable() {
  return <p className="rm-caption" role="alert">Không tải được trình xem 3D. Tải lại trang để thử lại hoặc chọn 2D.</p>;
}

const DestinationMarkers = memo(function DestinationMarkers({ endpoints, drawnChargerIds, radius, rotation }) {
  return <g className="rm-facility-overlay">
    {endpoints.filter(item => !drawnChargerIds.has(item.id)).map(({ id, point, name, endpointType }) => endpointType === 'CHARGER'
      ? <g key={id} data-endpoint-id={id}><MapChargingStation point={point} rotation={rotation} radius={radius} label={name || 'Trạm sạc'} /></g>
      : <circle key={id} data-endpoint-id={id} cx={point.x} cy={point.y} r={radius} fill="#2563eb" stroke="white" strokeWidth={1.8} vectorEffect="non-scaling-stroke">
      <title>{name || 'Điểm đích'}</title>
    </circle>)}
  </g>;
});

function MonitorWorkspace({ robotId, snapshot, livePose, job, endpoints, chargerId, fresh, revision, auto, stepDetail, serverClockOffsetMs, children }) {
  const [mapCatalog, setMapCatalog] = useState(null);
  const [catalogError, setCatalogError] = useState('');
  const [params, setParams] = useSearchParams();
  const chosenMapId = params.get('mapId');
  const maps = mapCatalog ?? noMapItems;
  const [viewMode, setViewMode] = useState('2d');
  const [viewControls, setViewControls] = useState(null);
  const robotMapId = snapshot?.robot?.currentMapId;
  const activeMap = chosenMapId ? maps.find(map => map.mapId === chosenMapId)
    : maps.find(map => map.mapId === robotMapId) || (maps.length === 1 ? maps[0] : null);
  const unavailableMap = chosenMapId && mapCatalog && !activeMap;
  const selectMap = id => {
    const next = new URLSearchParams(params);
    if (id) next.set('mapId', id);
    else next.delete('mapId');
    setParams(next, { replace: true, preventScrollReset: true });
  };
  const mapId = activeMap?.mapId;
  const assetHash = activeMap?.assetHash;
  const mapVersion = activeMap?.versionNo;
  const [zoneData, setZoneData] = useState(null);
  const [showPoints, setShowPoints] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [openChargerId, setOpenChargerId] = useState(null);
  const chargerInfoId = useId();
  useEffect(() => {
    if (!mapId) return;
    const controller = new AbortController();
    let timer;
    const load = async () => {
      try {
        const rows = await readCatalog('GET /api/v1/zones', { signal: controller.signal });
        if (!controller.signal.aborted) setZoneData({ mapId, assetHash, rows, receivedAt: Date.now() });
      } catch {
        if (!controller.signal.aborted) setZoneData(previous => ({
          mapId, assetHash, error: true,
          rows: previous?.mapId === mapId && previous.assetHash === assetHash ? previous.rows : [],
        }));
      }
      if (!controller.signal.aborted && auto) timer = setTimeout(load, 60000);
    };
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [mapId, assetHash, revision, auto]);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const load = async () => {
      try {
        const rows = await readCatalog('GET /api/v1/maps', { signal: controller.signal, query: { status: 'ACTIVE' } });
        if (!controller.signal.aborted) {
          setMapCatalog(rows.filter(map => map.status === 'ACTIVE'));
          setCatalogError('');
        }
      } catch (cause) {
        if (!controller.signal.aborted) { setCatalogError(cause.message); }
      }
      if (!controller.signal.aborted && auto) timer = setTimeout(load, 60000);
    };
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [revision, auto]);
  const [loaded, setSaved] = useState(null), [error, setError] = useState('');
  const saved = loaded?.mapId === mapId && (!assetHash || loaded?.metadata.asset_hash === assetHash) ? loaded : null;
  const scan = useMapImageAlignment(saved?.url);
  const [presentation, setPresentation] = useState(null), [presentationNotice, setPresentationNotice] = useState('');
  const [retry, setRetry] = useState(0), [zoom, setZoom] = useState(1), [follow, setFollow] = useState(false);
  const remembered = useRef(null), followCenter = useRef(null);
  useEffect(() => { setZoom(1); remembered.current = null; followCenter.current = null; }, [mapId]);
  useEffect(() => {
    setSaved(previous => previous?.mapId === mapId && (!assetHash || previous.metadata.asset_hash === assetHash) ? previous : null); setError('');
    if (!mapId) return;
    const controller = new AbortController();
    loadSavedMap(mapId, request, controller.signal).then(({ blob, metadata }) => {
      if (controller.signal.aborted) return;
      if (assetHash && metadata.asset_hash !== assetHash) throw new Error('Phiên bản ảnh bản đồ chưa khớp danh sách. Hãy tải lại trang.');
      const url = URL.createObjectURL(blob);
      setSaved(previous => {
        if (previous?.mapId === mapId && previous.metadata.asset_hash === metadata.asset_hash) { URL.revokeObjectURL(url); return previous; }
        return { mapId, url, metadata };
      });
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [mapId, assetHash, mapVersion, retry, revision]);
  useEffect(() => { const url = loaded?.url; return () => { if (url) URL.revokeObjectURL(url); }; }, [loaded?.url]);
  useEffect(() => {
    setPresentation(previous => previous?.source?.mapId === mapId ? previous : null); setPresentationNotice('Đang kiểm tra giao diện bản đồ đã áp dụng…');
    if (!mapId) return;
    const controller = new AbortController();
    let timer, sequence = 0;
    const load = async () => {
      clearTimeout(timer);
      const current = ++sequence;
      try {
        const value = await request(`/api/v1/maps/${encodeURIComponent(mapId)}/presentation/published`, { signal: controller.signal });
        if (!controller.signal.aborted && current === sequence) { setPresentation(previous => JSON.stringify(previous) === JSON.stringify(value) ? previous : value); setPresentationNotice(''); }
      } catch (cause) {
        if (!controller.signal.aborted && current === sequence) {
          if ([404, 409].includes(cause.status)) setPresentation(null);
          setPresentationNotice(cause.status === 404 ? 'Chưa có giao diện đã áp dụng. Đang hiển thị map gốc.'
            : cause.status === 409 ? 'Giao diện đã cũ so với map gốc. Đang hiển thị map gốc.'
            : 'Chưa tải được giao diện đã áp dụng. Đang hiển thị map gốc.');
        }
      }
      if (!controller.signal.aborted && current === sequence && auto) timer = setTimeout(load, 60000);
    };
    load();
    window.addEventListener('focus', load);
    window.addEventListener('mediassist-facility-updated', load);
    return () => {
      controller.abort(); clearTimeout(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('mediassist-facility-updated', load);
    };
  }, [mapId, assetHash, mapVersion, retry, revision, auto]);
  const meta = saved && saved.mapId === mapId ? saved.metadata : null;
  const savedPoints = useMemo(() => meta ? endpoints
    .filter(item => item.mapId === mapId && item.active !== false)
    .map(item => ({ id: item.endpointId, point: imagePoint(item, meta), name: item.endpointName || item.endpointCode, endpointType: item.endpointType }))
    .filter(item => item.point) : [], [endpoints, mapId, meta]);
  const mapPoints = showPoints ? savedPoints : noMapItems;
  const charger = savedPoints.find(item => item.id === chargerId);
  const chargerOpen = viewMode === '2d' && !!charger && openChargerId === charger.id;
  useEffect(() => setOpenChargerId(null), [mapId, chargerId, viewMode]);
  const currentZones = zoneData && zoneData.mapId === mapId && zoneData.assetHash === assetHash ? zoneData : null;
  // Keep zone vertices in map metres for the camera, independent of the map view and its layer toggles.
  const groundZones = useMemo(() => currentZones
    ? mapZoneShapes(currentZones.rows, mapId, points => points) : [], [mapId, currentZones]);
  const savedZones = useMemo(() => meta ? groundZones
    .map(zone => ({ ...zone, points: imagePolygon(zone.points, meta) }))
    .filter(zone => zone.points.length >= 3) : [], [meta, groundZones]);
  const mapZones = showZones ? savedZones : noMapItems;
  const visibleZoneTypes = useMemo(() => [...new Set(mapZones.map(zone => zone.type))], [mapZones]);
  const clientNow = Date.now();
  const view = monitorPoseView(remembered.current, { snapshot, livePose, metadata: meta, job, fresh, now: clientNow, serverNow: clientNow + (serverClockOffsetMs ?? 0) });
  remembered.current = view.memory;
  const pose = view.live ? view.pose : null;
  const zoneStatus = cameraZoneStatus({
    auto, robotId, snapshot, meta, view, mapError: catalogError || error, currentZones, now: clientNow,
  });
  const zoneSource = { zones: groundZones, pose: zoneStatus ? null : pose, status: zoneStatus };
  const displayPose = view.pose;
  const position = pose && imagePoint(pose, meta);
  const displayPosition = displayPose && imagePoint(displayPose, meta);
  const plan = fresh ? matchingPlan(snapshot, meta, job) : null;
  const planPoints = useMemo(() => plan?.points.map(point => imagePoint(point, meta)), [plan, meta]);
  const validPlan = planPoints?.length > 1 && planPoints.every(Boolean);
  const endpointId = plan?.endpointId || job?.inputJson?.destinationEndpointId || job?.inputJson?.endpointId;
  const endpoint = endpoints.find(item => item.endpointId === endpointId && item.mapId === mapId);
  const destination = endpoint && imagePoint(endpoint, meta);
  const width = meta?.width_px || 1, height = meta?.height_px || 1;
  const centerScope = monitorPoseScope(snapshot, meta, job);
  if (followCenter.current?.scope !== centerScope) followCenter.current = null;
  if (displayPosition) followCenter.current = { scope: centerScope, position: displayPosition };
  const published = matchingPresentation(presentation, meta);
  const drawnChargers = useMemo(() => published?.document.features.filter(feature => presentationFeatureKind(feature) === 'CHARGER') ?? noMapItems, [published]);
  const drawnChargerIds = useMemo(() => new Set(drawnChargers.map(feature => feature.endpointId).filter(Boolean)), [drawnChargers]);
  const showStationKey = drawnChargers.length > 0 || mapPoints.some(item => item.endpointType === 'CHARGER') || !!charger;
  const drawnZones = useMemo(() => published ? mapZones.map(zone => ({
    ...zone, points: zone.points.map(point => pixelToLocal(point, published.source)),
  })) : noMapItems, [published, mapZones]);
  const source = useMemo(() => published?.source ?? (meta && {
    widthM: width * meta.resolution_m_per_pixel, heightM: height * meta.resolution_m_per_pixel,
    widthPx: width, heightPx: height,
  }), [published?.source, meta, width, height]);
  const rotation = published?.document.rotationDegrees ?? 0;
  const fit = useMemo(() => {
    if (!source) return null;
    const pixels = savedPoints.map(item => item.point).concat(savedZones.flatMap(zone => zone.points), validPlan ? planPoints : []);
    if (displayPosition) pixels.push(displayPosition);
    if (destination) pixels.push(destination);
    return contentBounds(source, published?.document.features, [], rotation, { outline: scan.outline, localPoints: pixels.map(p => pixelToLocal(p, source)) });
  }, [source, savedPoints, savedZones, validPlan, planPoints, displayPosition?.x, displayPosition?.y, destination?.x, destination?.y, published, rotation, scan.outline]);
  const mapView = source && mapViewport(source, rotation, zoom, follow ? followCenter.current?.position : null, fit);
  const pixelsPerMeter = meta ? 1 / meta.resolution_m_per_pixel : 1;
  const fittedSpan = fit ? Math.min(Math.max(width, height), Math.max(fit.width, fit.height) * pixelsPerMeter) : 0;
  const pointRadius = endpointRadius(fittedSpan);
  const radius = .014 * fittedSpan;
  const viewBox = mapView && [mapView.x, mapView.y, mapView.width, mapView.height]
    .map(value => published ? value : value * pixelsPerMeter).join(' ');
  const overlay = <g className="rm-navigation-overlay">
    <DestinationMarkers endpoints={mapPoints} drawnChargerIds={drawnChargerIds} radius={pointRadius} rotation={rotation} />
    {validPlan && <polyline className="rm-plan" points={planPoints.map(point => point.x + ',' + point.y).join(' ')} fill="none" stroke="#2563eb" strokeWidth={radius * .35} strokeDasharray={radius + ' ' + radius * .6} />}
    {destination && <g className="rm-destination" transform={`translate(${destination.x} ${destination.y})`}><title>{`Đích nhiệm vụ · ${endpoint.endpointName || endpoint.endpointCode || 'Điểm đến'}`}</title><circle r={radius * 1.35} fill="#f59e0b" stroke="white" strokeWidth={radius * .2} /></g>}
    {displayPosition && <g className={view.live ? "rm-position" : "rm-position-stale"} transform={`translate(${displayPosition.x} ${displayPosition.y}) rotate(${-(displayPose.yawRad - meta.origin_yaw_rad) * 180 / Math.PI})`}>
      <title>{view.live ? "Vị trí robot hiện tại" : "Vị trí ghi nhận gần nhất · không còn trực tiếp"}</title>
      <MapRobotMarker length={radius * 2.8} live={view.live} />
    </g>}
    {charger && <g className="rm-charger-target" transform={`translate(${charger.point.x} ${charger.point.y}) rotate(${-rotation})`}
      role="button" tabIndex={0} aria-label={`Điểm sạc · ${charger.name || 'Đã chọn'}`} aria-expanded={chargerOpen} aria-controls={chargerInfoId}
      onClick={() => setOpenChargerId(chargerOpen ? null : charger.id)} onKeyDown={event => {
        if (event.key === 'Escape') setOpenChargerId(null);
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpenChargerId(chargerOpen ? null : charger.id); }
      }}>
      <title>{`Điểm sạc · ${charger.name || 'Đã chọn'}`}</title>
      <circle r={pointRadius * 1.85} fill="transparent" stroke="transparent" strokeWidth={20} vectorEffect="non-scaling-stroke" />
      <circle r={pointRadius * 1.85} fill="none" stroke="white" strokeWidth={3.5} vectorEffect="non-scaling-stroke" />
      <circle r={pointRadius * 1.85} fill="none" stroke="#6d28d9" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {!showPoints && !drawnChargerIds.has(charger.id) && <MapChargingStation point={{ x: 0, y: 0 }} radius={pointRadius} label={charger.name || 'Trạm sạc'} />}
    </g>}
  </g>;
  const map = <section className="rm-card rm-map" id="live-map">
    <header><div className="rm-card-title"><span className="rm-card-icon"><OperationsIcon name="map" /></span><div><h3>Bản đồ trực tiếp</h3><small>{activeMap ? activeMap.mapName + ' · Đang hoạt động · v' + activeMap.versionNo : 'Chưa chọn bản đồ đang hoạt động'}</small></div></div><div className="rm-tools">{(maps.length > 1 || unavailableMap && maps.length > 0) && <select aria-label="Bản đồ đang hoạt động" value={mapId || ''} onChange={event => selectMap(event.target.value)}><option value="">Chọn bản đồ</option>{maps.map(map => <option key={map.mapId} value={map.mapId}>{map.mapName}</option>)}</select>}
      <div className="rm-view-switch" role="group" aria-label="Chế độ bản đồ">
        <button type="button" aria-pressed={viewMode === '2d'} onClick={() => setViewMode('2d')}>2D</button>
        <button type="button" aria-pressed={viewMode === '3d'} onClick={() => setViewMode('3d')}>3D</button>
      </div>
      <div className="rm-view-switch" role="group" aria-label="Lớp bản đồ">
        <button type="button" aria-pressed={showZones} onClick={() => setShowZones(value => !value)}>Vùng</button>
        <button type="button" aria-pressed={showPoints} onClick={() => setShowPoints(value => !value)}>Điểm đích</button>
        {viewMode === '3d' && <button type="button" aria-pressed={showLabels} onClick={() => setShowLabels(value => !value)}>Nhãn</button>}
      </div>
      {viewMode === '3d' && <div className="rm-view-switch" role="group" aria-label="Khung nhìn 3D">
        <button type="button" disabled={!viewControls} aria-label="Thu nhỏ bản đồ" onClick={() => viewControls.zoomBy(1 / 1.4)}>−</button>
        <button type="button" disabled={!viewControls} onClick={() => viewControls.fit()}>Căn thẳng</button>
        <button type="button" disabled={!viewControls} aria-label="Phóng to bản đồ" onClick={() => viewControls.zoomBy(1.4)}>+</button>
      </div>}
      {viewMode === '2d' && <><button type="button" aria-pressed={follow} disabled={!position} onClick={() => { setFollow(!follow); setZoom(value => Math.max(value, 2)); }}>Theo robot</button>
      <button type="button" aria-label="Thu nhỏ bản đồ" disabled={!saved || zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - .5))}>−</button>
      <button type="button" disabled={!saved || (zoom === 1 && !follow)} onClick={() => { setFollow(false); setZoom(1); }}>Vừa khung</button>
      <button type="button" aria-label="Phóng to bản đồ" disabled={!saved || zoom >= 5} onClick={() => setZoom(value => Math.min(5, value + .5))}>+</button></>}
    </div></header>
    {stepDetail}
    <div className="rm-map-canvas" data-map-view={viewMode === '3d' ? '3d' : published ? 'published' : 'original'}>
      {saved && viewMode === '3d' ? <Suspense fallback={<p role="status">Đang tải trình xem 3D…</p>}>
        <LiveMap3D asset={saved} presentation={published} position={displayPosition} heading={displayPose?.yawRad - meta.origin_yaw_rad}
          live={view.live} path={validPlan ? planPoints : null} destination={destination} endpoints={mapPoints} zones={mapZones}
          charger={charger} pointRadiusM={pointRadius / pixelsPerMeter} showLabels={showLabels} onViewControls={setViewControls} />
      </Suspense> : saved && published ? <MapPresentationCanvas source={published.source} document={published.document} preview labelsAboveOverlays
        imageUrl={scan.url || saved.url}
        zones={drawnZones}
        endpointSpan={fittedSpan / pixelsPerMeter}
        viewBox={viewBox}
        role={charger ? 'group' : 'img'} aria-label="Bản đồ đã chỉnh sửa với vùng, điểm đích, vị trí robot và lộ trình">
        <g transform={`scale(${published.source.widthM / width} ${published.source.heightM / height})`}>{overlay}</g>
      </MapPresentationCanvas> : saved ? <svg viewBox={viewBox} role={charger ? 'group' : 'img'} aria-label="Bản đồ với vùng, điểm đích, vị trí robot và lộ trình">
        <image href={scan.url || saved.url} width={width} height={height} style={{ imageRendering: 'pixelated' }} />
        <MapZonePolygons zones={mapZones} />
        {overlay}
      </svg> : <div className="rm-placeholder">
        <span>⌖</span>
        <p>{error || catalogError || (mapId ? 'Đang tải ảnh bản đồ…'
          : unavailableMap ? 'Bản đồ trong liên kết chưa có trong danh sách đang hoạt động.'
          : !mapCatalog ? 'Đang tải danh sách bản đồ…'
          : maps.length > 1 ? 'Chọn bản đồ đang hoạt động để theo dõi.'
          : 'Chưa có bản đồ đang hoạt động trên máy chủ.')}</p>
        {error && <button onClick={() => setRetry(n => n + 1)}>Tải lại bản đồ</button>}
        {unavailableMap && <Link to="/admin/map">Mở thư viện bản đồ →</Link>}
      </div>}
    </div>
    <div id={chargerInfoId} hidden={!chargerOpen} className="rm-charger-info" role="status">
      {chargerOpen && <>Điểm sạc robot đang hướng tới · <strong>{charger.name || 'Điểm sạc đã chọn'}</strong></>}
    </div>
    {showZones && currentZones?.error && <p className="rm-caption" role="status">Chưa cập nhật được vùng trên bản đồ. Hãy bấm Làm mới để thử lại.</p>}
    {saved && <p className="rm-caption rm-presentation-status" role="status">
      {published ? 'Đang dùng giao diện bản đồ đã áp dụng.' : presentationNotice || 'Giao diện không khớp phiên bản map này. Đang hiển thị map gốc.'}
      {viewMode === '3d' && ' Kéo để xoay, phóng to để xem thêm tên phòng và điểm đích.'}
      {!published && mapId && <> <Link to={`/admin/map?mapId=${encodeURIComponent(mapId)}&stage=presentation`}>Mở chỉnh sửa và áp dụng bản đồ →</Link></>}
    </p>}
    <div className="rm-legend">
      {visibleZoneTypes.map(type => <span key={type}><i className="rm-zone-key" style={{ color: zoneColors[type] || '#7c3aed' }} />{ZONE_CATEGORIES[type] || 'Vùng'}</span>)}
      {mapPoints.some(item => item.endpointType !== 'CHARGER') && <span><i className="rm-endpoint-key" />Điểm đích</span>}
      {showStationKey && <span><svg width="14" height="14" viewBox="-14 -14 28 28" aria-hidden="true"><ChargingStationGlyph /></svg>Điểm sạc</span>}
      {charger && <span><i className="rm-charger-key" />Điểm sạc robot đang hướng tới{viewMode === '3d' && charger.name && ` · ${charger.name}`}</span>}
      <span><i className="rm-goal-key" />Đích nhiệm vụ</span><span><i className="rm-blue" />Đường dự kiến</span>
    </div>
    <p className="rm-caption rm-pose-caption">
      <span title={position ? 'Vị trí robot đang cập nhật.' : displayPosition ? 'Đang giữ vị trí ghi nhận gần nhất; chưa có vị trí trực tiếp.' : 'Chưa có vị trí robot còn hiệu lực trên bản đồ này.'}>{position ? 'Vị trí robot đang cập nhật.' : displayPosition ? `Vị trí gần nhất lúc ${new Date(displayPose.capturedAt).toLocaleTimeString('vi-VN')} · ${Math.floor(view.ageMs / 1000)} giây trước` : 'Chưa có vị trí robot trên bản đồ này.'}</span>
      <span>{validPlan ? 'Đường dự kiến của bước hiện tại.' : 'Chờ cập nhật đường đi.'}</span>
    </p>
  </section>;
  return <div className="rm-layout">
    <div className="rm-left">{map}</div>
    <aside className="rm-right">
      <RobotCamera key={robotId} robotId={robotId} zoneSource={zoneSource} placeholderIcon={<OperationsIcon name="camera" />} />
      {children}
    </aside>
  </div>;
}

function useMonitorJobFeed(job, auto, revision, onJobDetail) {
  const feed = useJobFeed(job, auto, revision);
  const { detail } = feed;
  useEffect(() => {
    if (job && detail?.job?.jobId === job.jobId && detail.job.status !== job.status && newerJob(job, detail.job) === detail.job) {
      onJobDetail(detail);
    }
  }, [job, detail, onJobDetail]);
  return feed;
}

function PausedJobReason({ job, auto, revision, onJobDetail }) {
  const { detail, error } = useMonitorJobFeed(job, auto, revision, onJobDetail);
  if (error) return 'Chưa cập nhật được lý do tạm dừng.';
  if (!detail || detail.job.status !== job.status || newerJob(job, detail.job) !== detail.job) return 'Đang cập nhật lý do…';
  const holds = patrolHoldSummary(detail.patrol);
  if (holds.labels.length) return holds.labels.join(' · ');
  if (holds.blockedReason) return PATROL_RESUME_BLOCK_LABELS[holds.blockedReason] || 'Đang chờ điều kiện tiếp tục.';
  if (job.status === 'SUSPENDING') return 'Chờ robot xác nhận dừng.';
  if (holds.resumeRequested) return 'Đang chờ robot đủ điều kiện tiếp tục.';
  return 'Chưa có thông tin về lý do tạm dừng.';
}

export default function RobotMonitor({ jobs, catalogs, auto, revision, onJobDetail, onOpen, onCancel, role }) {
  const robotId = catalogs.robots[0]?.robotId;
  const { snapshot, livePose, error, receivedAt, serverClockOffsetMs } = useRobotRealtime(robotId, auto, revision);
  const [now, setNow] = useState(Date.now()), [tab, setTab] = useState('queue');
  const policyReading = useRobotBatteryRead(robotId, 'battery-policy', auto, revision);
  const policyUnavailable = !!policyReading?.error || !!policyReading?.data && now - policyReading.receivedAt > 60000;
  const policy = policyUnavailable ? null : policyReading?.data;
  const chargerId = ['RETURN_REQUESTED', 'WAITING_FOR_STOP', 'RETURNING'].includes(policy?.state) ? policy.chargerEndpointId : null;
  const charger = chargerId && (policy.eligibleChargers?.find(item => item.endpointId === chargerId) || catalogs.endpoints.find(item => item.endpointId === chargerId));
  const [schedules, setSchedules] = useState([]), [scheduleError, setScheduleError] = useState('');

  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    const load = async () => {
      try {
        const rows = await readCatalog('GET /api/v1/schedules', { signal: controller.signal });
        if (!controller.signal.aborted) { setSchedules(rows); setScheduleError(''); }
      } catch (cause) {
        if (!controller.signal.aborted) setScheduleError(cause.message);
      }
      if (!controller.signal.aborted && auto) timer = setTimeout(load, 60000);
    };
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [revision, auto]);
  const active = jobs.filter(job => ['RUNNING', 'ACCEPTED'].includes(job.status) && job.robotId === robotId);
  const rememberedJob = useRef(null);
  // Keep the last result visible until another job takes over; isolate by robot.
  const previous = rememberedJob.current?.robotId === robotId ? rememberedJob.current : null;
  const observedJob = active.find(job => job.jobId === snapshot?.activeJobId) || active[0]
    || jobs.find(job => job.robotId === robotId && job.status === 'RECOVERY_REQUIRED')
    || (previous && (jobs.find(job => job.jobId === previous.jobId) || previous));
  const { detail, error: detailError, receivedAt: detailReceivedAt } = useMonitorJobFeed(observedJob && snapshot?.activeJobId === observedJob.jobId
    ? { ...observedJob, selectedJobStepId: snapshot.selectedJobStepId || observedJob.selectedJobStepId } : observedJob, auto, revision, onJobDetail);
  const current = detail?.job && detail.job.jobId === observedJob?.jobId ? newerJob(observedJob, detail.job) : observedJob;
  rememberedJob.current = current;
  const robot = snapshot?.robot || catalogs.robots[0];
  const clientNow = Date.now();
  const observedAge = clientNow + (serverClockOffsetMs ?? 0) - Date.parse(snapshot?.observedAt);
  const fresh = !error && receivedAt > 0 && clientNow - receivedAt <= 5000
    && (!snapshot?.observedAt || Number.isFinite(observedAge) && observedAge >= -1000 && observedAge <= 5000);
  const connected = fresh && snapshot?.mqttConnected && snapshot?.heartbeatFresh;
  // The interval only triggers a repaint; its cached tick can predate a newly
  // received snapshot and must not make that observation appear to be future data.
  const connection = robotConnection({ snapshot, receivedAt, now: clientNow });
  const waiting = jobs.filter(job => job.status === 'QUEUED' && (!job.robotId || job.robotId === robotId))
    .sort((a, b) => (b.priority || 0) - (a.priority || 0) || Date.parse(a.queuedAt) - Date.parse(b.queuedAt));
  const upcoming = schedules.filter(item => item.status === 'ACTIVE' && (!item.robotId || item.robotId === robotId) && item.nextRunAt && Date.parse(item.nextRunAt) >= now)
    .sort((a, b) => Date.parse(a.nextRunAt) - Date.parse(b.nextRunAt));
  const paused = jobs.filter(job => job.robotId === robotId && !!robotId && ['SUSPENDING', 'SUSPENDED'].includes(job.status));
  const tabs = {
    running: { title: 'Đang thực hiện', rows: active, caption: 'Công việc đang được robot tiếp nhận hoặc thực hiện.', empty: 'Robot chưa có công việc đang thực hiện.' },
    queue: { title: 'Chờ thực hiện', rows: waiting, caption: 'Sắp theo ưu tiên và thời điểm vào hàng đợi. Máy chủ quyết định công việc đủ điều kiện chạy tiếp.', empty: 'Chưa có công việc chờ thực hiện.' },
    paused: { title: 'Tạm dừng', rows: paused, caption: 'Các lượt đang dừng an toàn hoặc chờ tiếp tục.', empty: 'Không có công việc tạm dừng.' },
    scheduled: { title: 'Theo lịch', rows: upcoming, caption: 'Thời điểm kích hoạt kế tiếp từ lịch trên máy chủ.', empty: 'Chưa có lịch chạy tiếp theo.' },
  };
  const { rows, caption, empty } = tabs[tab];
  return <div className="rm-monitor">
    <div className={`rm-robot-bar is-${connection.phase}`}>
      <div className="rm-robot-identity"><span className="rm-robot-avatar"><BrandMark /></span><div><small>Robot đang theo dõi</small><div className="rm-robot-name"><strong>{[robot?.robotName, robot?.robotCode].find(value => value?.trim() && value.trim().toLowerCase() !== 'string') || 'Robot'}</strong><span className={'rm-pill ' + (connection.connected ? 'is-good' : '')}>{connection.connected ? robot?.status : connection.phase === 'syncing' ? 'Đang đồng bộ' : 'Chưa có kết nối mới'}</span></div></div></div>
      <div className="rm-robot-telemetry"><div title={connection.detail + (error ? ` ${error}` : '')}><OperationsIcon name="signal" /><span><small>Kết nối</small><strong>{connection.label}</strong></span></div>
        <RobotBattery key={robotId} robotId={robotId} auto={auto} revision={revision} now={now} policy={policy} policyUnavailable={policyUnavailable} chargerName={charger?.endpointName || charger?.endpointCode} />
        <div className="rm-robot-updated"><OperationsIcon name="time" /><span><small>Lần nhận gần nhất</small><strong>{receivedAt ? new Date(receivedAt).toLocaleTimeString('vi-VN') : 'Đang chờ dữ liệu'}</strong></span></div></div>
    </div>
    <MonitorWorkspace robotId={robotId} snapshot={snapshot} livePose={livePose} job={current} endpoints={catalogs.endpoints} chargerId={chargerId}
      fresh={connection.connected} revision={revision} auto={auto} serverClockOffsetMs={serverClockOffsetMs}
      stepDetail={<MissionProgress current={current} detail={detail} catalogs={catalogs} stale={dataFreshness(detailReceivedAt, now, !!detailError).stale} connected={!!connected} auto={auto} />}>
      <CurrentMission role={role} onCancel={onCancel} current={current} catalogs={catalogs} detail={detail} error={detailError} onOpen={onOpen} />
    </MonitorWorkspace>
      <section className="rm-card rm-queue"><header><div className="rm-card-title"><span className="rm-card-icon"><OperationsIcon name="list" /></span><div><h3>Công việc của robot</h3></div></div><span className="rm-card-count">{rows.length} công việc</span></header>
        <nav aria-label="Hàng đợi của robot">{Object.entries(tabs).map(([key, item]) => <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{item.title} <b>{item.rows.length}</b></button>)}</nav>
        <p className="rm-caption">{caption}</p>
        {tab === 'scheduled' ? <>{scheduleError && <p role="alert">{scheduleError}</p>}{!rows.length && !scheduleError && <p className="rm-caption">{empty}</p>}{rows.map(item => <div className="rm-queue-row" key={item.scheduleId}><strong>{item.scheduleName?.trim().toLowerCase() === 'string' ? 'Lịch công việc' : item.scheduleName}</strong><span>{dateTime(item.nextRunAt)}</span><Link to="/admin/patrol">Xem lịch →</Link></div>)}</> : <>
          {!rows.length && <div className="rm-queue-empty"><span><OperationsIcon name="list" /></span><div><strong>{empty}</strong></div></div>}
          {rows.map((job, index) => {
            const entry = jobPresentation(job, catalogs);
            return <button className="rm-queue-row" key={job.jobId} onClick={() => onOpen(job)}>
              <span className="rm-order" title="Thứ tự hiển thị">{index + 1}</span>
              <strong>{entry.title}</strong>
              {tab === 'paused' ? <>
                <span><PausedJobReason job={job} auto={auto} revision={revision} onJobDetail={onJobDetail} /></span>
                <span className="rm-pill is-paused">{patrolJobStatus(job).label}</span>
              </> : <>
                <span>{entry.target || 'Chưa có điểm đến'}</span>
                <span className="rm-pill">{job.status === 'QUEUED' ? 'Chờ thực hiện' : statusInfo(job.status).label}</span>
              </>}
              <span aria-hidden="true">›</span>
            </button>;
          })}
        </>}
      </section>
  </div>;
}

const CurrentMission = memo(function CurrentMission({ current, catalogs, detail, error: detailError, onOpen, onCancel, role }) {
  const info = current && jobPresentation(current, catalogs), step = detail && selectedStep(detail);
  const canCancel = current && allowedJobActions(current, role, step).cancel;
  const pendingCancel = current && !['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(current.status) && (current.cancelRequestedAt || current.cancelCommandId);
  return <section className="rm-card rm-current">
      <header><div className="rm-card-title"><span className="rm-card-icon"><OperationsIcon name="activity" /></span><h3>Nhiệm vụ hiện tại</h3></div>{current && <span className={`rm-pill is-${statusInfo(current.status).tone}`}>{statusInfo(current.status).label}</span>}</header>
      <div className="rm-mission-body" role="region" aria-label="Nội dung nhiệm vụ hiện tại" tabIndex={current ? 0 : undefined}>
      {current ? <><strong className="rm-mission-title">{info.title}</strong><p>{info.target || 'Chưa có điểm đến'}</p><small>{current.jobCode}</small>
        {Array.isArray(detail?.job?.inputJson?.checkpoints) ? <PatrolCheckpointProgress detail={detail} catalog={catalogs} /> : (<ol>{(detail?.steps || []).slice().sort((a, b) => a.executionSequenceNo - b.executionSequenceNo).map(item => <li key={item.jobStepId} className={item.status === 'SUCCEEDED' ? 'is-done' : item.jobStepId === step?.jobStepId ? 'is-current' : ''}><strong>{stepTitle(item.stepTypeSnapshot)}</strong><small>{statusInfo(item.status).label}</small></li>)}</ol>)}
        {detailError && <p className="rm-caption" role="status">Chưa cập nhật được tiến trình mới; đang giữ lần ghi nhận gần nhất.</p>}{!detail && <p className="rm-caption">Đang tải tiến trình chi tiết…</p>}
      </> : <div className="rm-placeholder rm-mission-empty"><span><OperationsIcon name="robot" /></span><strong>Chưa có nhiệm vụ đang thực hiện.</strong><p>Theo dõi công việc mới của robot tại đây.</p></div>}
      </div>
      {current && <div className="rm-current-actions">
        <button className="lo-button lo-primary" onClick={() => onOpen(current)}>Xem tiến trình và thao tác</button>
        {canCancel && <button className="lo-button lo-danger" disabled={!!detailError} onClick={() => onCancel(current)}><OperationsIcon name="cancel" />Hủy job</button>}
        {pendingCancel && <span className="rm-cancel-pending" role="status">Đang chờ máy chủ và robot xác nhận hủy</span>}
      </div>}
    </section>;
});
