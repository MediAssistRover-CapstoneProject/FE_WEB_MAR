import { useEffect, useId, useRef, useState } from 'react';
import { request } from '../../../features/robotOperations/api.js';
import { loadSavedMap } from '../../../features/robotOperations/savedMap.js';
import { mapGeometry } from '../../../features/facility/mapCoordinates.js';
import { endpointRadius } from '../../../features/facility/mapMarkerSize.js';
import { polygonPoints } from '../../../features/facility/mapZones.js';
import { patrolMapPose, patrolPresentationMatrix } from '../../../features/patrol/patrolMapModel.js';
import { usePatrolSimulation } from '../../../features/patrol/usePatrolSimulation.js';
import { Button } from '../../../shared/ui/WorkspaceControls.jsx';
import MapRobotMarker from '../../../features/maps/components/MapRobotMarker.jsx';
import MapPresentationCanvas from '../mapStudio/MapPresentationCanvas.jsx';
import { matchingPresentation, presentationViewport } from '../../../features/operations/monitorPresentation.js';
import './patrolMapPreview.css';

const validPoint = point => Number.isFinite(point?.xM) && Number.isFinite(point?.yM);
const label = point => point.endpointName || point.endpointCode || 'Điểm tuần tra';
const simulationButtons = { ready: 'Mô phỏng', running: 'Tạm dừng', paused: 'Tiếp tục', complete: 'Chạy lại' };

export default function PatrolMapPreview({ map, points = [], zones = [], onEndpoint, availableEndpoints = [], snapshot, robotName, targetEndpointId, simulationId, onSimulationProgress }) {
  const mapId = map?.mapId;
  const [asset, setAsset] = useState(null);
  const [pathResult, setPathResult] = useState(null);
  const [error, setError] = useState('');
  const [presentation, setPresentation] = useState(null), [presentationNotice, setPresentationNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 }), [now, setNow] = useState(Date.now());
  const drag = useRef(null);
  const [viewport, setViewport] = useState({ width: 800, height: 450 });
  const svgRef = useRef(null);
  const gridId = `patrol-grid-${useId().replaceAll(':', '')}`;
  const helpId = `${gridId}-help`;

  useEffect(() => {
    setAsset(null); setError(''); setZoom(1); setPan({ x: 0, y: 0 });
    if (!mapId) return undefined;
    const controller = new AbortController();
    let url;
    loadSavedMap(mapId, request, controller.signal).then(({ metadata, blob }) => {
      const geometry = mapGeometry(metadata);
      if (controller.signal.aborted) return;
      if (map.assetHash && metadata.asset_hash !== map.assetHash) throw new Error('Phiên bản ảnh bản đồ chưa khớp dữ liệu mới nhất. Hãy tải lại trang.');
      url = URL.createObjectURL(blob);
      setAsset({ mapId, url, geometry, metadata, loaded: false });
      const decoded = new Image();
      decoded.onload = () => { if (!controller.signal.aborted) setAsset(value => value?.url === url ? { ...value, loaded: true } : value); };
      decoded.onerror = () => { if (!controller.signal.aborted) setError('Không đọc được ảnh bản đồ đã lưu. Hãy thử tải lại.'); };
      decoded.src = url;
    }).catch(cause => {
      if (!controller.signal.aborted) setError(`Không tải được bản đồ đã lưu. ${cause.message}`);
    });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [mapId, map?.assetHash, map?.versionNo, revision]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    const controller = new AbortController();
    let timer, running = false;
    setPresentation(null); setPresentationNotice('Đang tải giao diện bản đồ đã áp dụng…');
    if (!mapId) return () => controller.abort();
    const load = async () => {
      clearTimeout(timer);
      if (running || controller.signal.aborted || document.hidden) return;
      running = true;
      try {
        const value = await request(`/api/v1/maps/${encodeURIComponent(mapId)}/presentation/published`, { signal: controller.signal });
        if (!controller.signal.aborted) { setPresentation(value); setPresentationNotice(''); }
      } catch (cause) {
        if (!controller.signal.aborted) { setPresentation(null); setPresentationNotice(cause.status === 404 ? 'Chưa có giao diện đã áp dụng. Đang dùng map gốc.' : cause.status === 409 ? 'Giao diện chưa khớp phiên bản bản đồ. Đang dùng map gốc.' : 'Chưa tải được giao diện đã áp dụng. Đang dùng map gốc.'); }
      } finally { running = false; if (!controller.signal.aborted) timer = setTimeout(load, 60000); }
    };
    load(); window.addEventListener('focus', load); document.addEventListener('visibilitychange', load);
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener('focus', load); document.removeEventListener('visibilitychange', load); };
  }, [mapId, map?.assetHash, map?.versionNo, revision]);

  const current = asset?.mapId === mapId ? asset : null;
  const published = matchingPresentation(presentation, current?.metadata);
  const visible = point => validPoint(point) && (!point.mapId || point.mapId === mapId);
  const activeZones = zones.filter(zone => zone.mapId === mapId && zone.active === true)
    .map(zone => ({ zone, polygon: polygonPoints(zone.polygonJson) }))
    .filter(({ polygon }) => polygon.length >= 3);
  const pathInput = points.some((point, index) => index > 0 && visible(point) && visible(points[index - 1])) ? JSON.stringify({
    stops: points.map(point => visible(point) ? [point.xM, point.yM] : null),
    keepOut: activeZones.filter(({ zone }) => zone.zoneType === 'KEEP_OUT').map(({ polygon }) => polygon),
  }) : null;
  const imageUrl = current?.loaded ? current.url : null;
  const geometry = current?.geometry, metadata = current?.metadata;
  const currentPath = pathResult?.imageUrl === imageUrl && pathResult?.pathInput === pathInput ? pathResult : null;
  const paths = currentPath?.paths ?? [];
  const simulation = usePatrolSimulation(simulationId, error ? null : currentPath?.paths);
  const { phase, frame: simulationFrame } = simulation;
  const visited = simulationFrame?.visited ?? 0;
  const destination = phase === 'complete' || !simulationFrame ? null : simulationFrame.legIndex + 2;

  useEffect(() => {
    onSimulationProgress?.(visited ? { routeId: simulationId, visited, destination } : null);
  }, [simulationId, onSimulationProgress, visited, destination]);

  useEffect(() => {
    if (!imageUrl || !pathInput) return undefined;
    const worker = new Worker(new URL('../../../features/patrol/patrolPath.worker.js', import.meta.url), { type: 'module' });
    const finish = result => {
      worker.terminate();
      setPathResult({ imageUrl, pathInput, ...result });
    };
    worker.onmessage = ({ data }) => finish(data);
    worker.onerror = () => finish({ error: true });
    worker.postMessage({ imageUrl, geometry, metadata, ...JSON.parse(pathInput) });
    return () => worker.terminate();
  }, [imageUrl, geometry, metadata, pathInput]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setViewport({ width, height });
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [asset?.url, Boolean(published)]);

  if (!mapId) return <div className="pt-map pt-map-empty"><MapIcon /><strong>Chọn tuyến để xem bản đồ</strong><span>Các điểm tuần tra sẽ xuất hiện theo thứ tự trên bản đồ đã lưu.</span></div>;

  const corners = geometry ? [[0, 0], [geometry.widthM, 0], [geometry.widthM, geometry.heightM], [0, geometry.heightM]].map(([a, b]) => [geometry.originXM + a * Math.cos(geometry.originYawRad) - b * Math.sin(geometry.originYawRad), geometry.originYM + a * Math.sin(geometry.originYawRad) + b * Math.cos(geometry.originYawRad)]) : null;
  const minX = corners ? Math.min(...corners.map(point => point[0])) : 0;
  const maxX = corners ? Math.max(...corners.map(point => point[0])) : 1;
  const minY = corners ? Math.min(...corners.map(point => point[1])) : 0;
  const maxY = corners ? Math.max(...corners.map(point => point[1])) : 1;
  const size = Math.max(maxX - minX, maxY - minY);
  const pad = size * .08;
  const publishedView = published && presentationViewport(published, zoom, null);
  const presentationTransform = geometry && published ? `matrix(${patrolPresentationMatrix(geometry).join(' ')})` : undefined;
  const viewWidth = publishedView?.width ?? (maxX - minX + pad * 2) / zoom;
  const viewHeight = publishedView?.height ?? (maxY - minY + pad * 2) / zoom;
  const unit = Math.max(viewWidth / viewport.width, viewHeight / viewport.height);
  const pointRadius = geometry ? endpointRadius(Math.max(geometry.widthM, geometry.heightM)) : 0;
  const stopRadius = unit * 13;
  const pose = current?.loaded && !error ? patrolMapPose(snapshot, current.metadata, geometry, now) : null;
  const fit = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const changeZoom = value => { setZoom(value); if (value === 1) setPan({ x: 0, y: 0 }); };
  const boundedPan = (x, y) => ({ x: Math.max(-size, Math.min(size, x)), y: Math.max(-size, Math.min(size, y)) });
  const startPan = event => {
    if (zoom <= 1 || event.button !== 0 || event.target.closest('[role="button"]')) return;
    drag.current = { x: event.clientX, y: event.clientY, pan };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const movePan = event => { if (drag.current) setPan(boundedPan(drag.current.pan.x - (event.clientX - drag.current.x) * unit, drag.current.pan.y - (event.clientY - drag.current.y) * unit)); };
  const endPan = event => { drag.current = null; if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); };
  const keyboardPan = event => {
    if (event.target !== event.currentTarget) return;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', '+', '-', '='].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Home') fit();
    else if (['+', '='].includes(event.key)) changeZoom(Math.min(6, zoom * 1.4));
    else if (event.key === '-') changeZoom(Math.max(1, zoom / 1.4));
    else if (zoom > 1) setPan(boundedPan(pan.x + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0) * viewWidth / 10, pan.y + (event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0) * viewHeight / 10));
  };
  const route = points.map((point, index) => ({ ...point, routeNumber: index + 1 }));
  const missingCount = points.filter(point => point && !visible(point)).length;
  const unreachable = paths.flatMap((path, index) => !path && visible(points[index]) && visible(points[index + 1])
    ? [`${index + 1} → ${index + 2}`] : []);
  const routeIds = new Set(route.map(point => point.endpointId));
  const otherEndpoints = availableEndpoints.filter(point => point.active === true && visible(point) && !routeIds.has(point.endpointId));
  const select = (event, point) => {
    if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
    if (event.type === 'keydown') event.preventDefault();
    onEndpoint?.(point);
  };
  const simulationStatus = phase === 'complete' ? 'Hoàn thành mô phỏng'
    : phase === 'paused' ? 'Đã tạm dừng'
    : simulationFrame ? `${simulationFrame.arrived ? 'Đã đến' : 'Đang đến'} điểm ${destination} · ${label(route[destination - 1])}`
    : imageUrl && pathInput && !currentPath ? 'Đang tính lộ trình…' : 'Chưa có lộ trình đầy đủ để mô phỏng';

  const overlay = current?.loaded ? <>
          {activeZones.map(({ zone, polygon }) => <polygon key={zone.zoneId} points={polygon.map(([x, y]) => `${x},${-y}`).join(' ')} fill={zone.zoneType === 'KEEP_OUT' ? '#f43f5e18' : '#2f7df612'} stroke={zone.zoneType === 'KEEP_OUT' ? '#e998a5' : '#93b6e5'} strokeWidth={unit} strokeDasharray={`${unit * 4} ${unit * 4}`}><title>{zone.zoneName}</title></polygon>)}
          {paths.map((path, index) => {
            if (!path) return null;
            const coordinates = path.map(([x, y]) => `${x},${-y}`).join(' ');
            const progress = !simulationFrame || index > simulationFrame.legIndex ? 0 : index < simulationFrame.legIndex ? 1 : simulationFrame.progress;
            return <g key={`leg-${index}`} pointerEvents="none">
              <polyline data-patrol-leg={index + 1} points={coordinates} fill="none" stroke="#2f7df6" strokeWidth={unit * 2.5}
                strokeDasharray={`${unit * 5} ${unit * 5}`} strokeLinecap="round" strokeLinejoin="round" opacity=".8" />
              {progress > 0 && <polyline data-patrol-travelled={index + 1} points={coordinates} pathLength={100}
                fill="none" stroke="#09877b" strokeWidth={unit * 2.5} strokeDasharray={progress < 1 ? `${progress * 100} 100` : undefined}
                strokeLinecap="round" strokeLinejoin="round" />}
            </g>;
          })}
          {otherEndpoints.map(point => <g key={point.endpointId} transform={`translate(${point.xM} ${-point.yM})`} role={onEndpoint ? 'button' : 'img'} tabIndex={onEndpoint ? 0 : undefined} aria-label={onEndpoint ? `Thêm ${label(point)} vào tuyến` : label(point)} onClick={event => select(event, point)} onKeyDown={event => select(event, point)} className={onEndpoint ? 'pt-map-point-button' : undefined}>
            <circle className="pt-map-point-disc" r={Math.max(pointRadius, unit * 10)} fill="transparent" vectorEffect="non-scaling-stroke" />
            {!published && <circle r={pointRadius} fill="#2563eb" stroke="#fff" strokeWidth={1.8} vectorEffect="non-scaling-stroke" />}
            <title>{label(point)}</title>
          </g>)}
  </> : null;
  const routeMarkers = current?.loaded ? <>
          {route.filter(visible).map(point => {
            const highlighted = point.endpointId === targetEndpointId || point.routeNumber <= visited;
            return <g key={`stop-${point.routeNumber}`} transform={`translate(${point.xM} ${-point.yM})`}
              role={onEndpoint ? 'button' : undefined} tabIndex={onEndpoint ? 0 : undefined} aria-label={`Điểm ${point.routeNumber}: ${label(point)}`}
              onClick={event => select(event, point)} onKeyDown={event => select(event, point)} className={onEndpoint ? 'pt-map-point-button' : undefined}>
              <circle r={stopRadius * 1.6} fill={highlighted ? '#10b981' : '#2f7df6'} opacity=".14" />
              <circle className="pt-map-point-disc" r={stopRadius} fill={highlighted ? '#159577' : '#2f7df6'} stroke="#fff" strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
              <text y={unit * .5} transform={published ? `rotate(${-geometry.originYawRad * 180 / Math.PI - (published.document.rotationDegrees || 0)})` : undefined}
                textAnchor="middle" dominantBaseline="central" fontFamily="inherit" fontWeight="700" fontSize={unit * 12} fill="#fff" pointerEvents="none">{point.routeNumber}</text>
              <title>{point.routeNumber}. {label(point)}</title>
            </g>;
          })}
          {pose && <g data-patrol-robot="" transform={`translate(${pose.xM} ${-pose.yM}) rotate(${-pose.yawRad * 180 / Math.PI})`}><MapRobotMarker length={unit * 32} live={pose.live}/><title>{robotName || 'Robot'} · {pose.live ? 'Vị trí trực tiếp' : 'Vị trí gần nhất, chưa cập nhật'}</title></g>}
          {simulationFrame && <g data-patrol-simulation-robot="" role="img" aria-label="Robot mô phỏng" pointerEvents="none"
            transform={`translate(${simulationFrame.pose.xM} ${-simulationFrame.pose.yM}) rotate(${-simulationFrame.pose.yawRad * 180 / Math.PI})`}>
            <MapRobotMarker length={unit * 30} live={false} color="#0ea5e9" frontColor="#10b981" />
          </g>}

  </> : null;

  return <div className="pt-map">
    <div className={`pt-map-toolbar${simulationId ? ' pt-map-toolbar-simulation' : ''}`}>
      {simulationId ? <div className="pt-map-simulation" role="group" aria-label="Xem trước một lượt tuần tra">
        <div className="pt-map-simulation-actions">
          <Button className="pt-map-simulation-toggle" icon={phase === 'running' ? 'pause' : 'play'} disabled={!simulation.ready} onClick={simulation.toggle}>{simulationButtons[phase]}</Button>
          {phase !== 'ready' && <Button icon="refresh" onClick={simulation.reset}>Về đầu</Button>}
        </div>
        <div className="pt-map-simulation-status" role="status">
          {simulation.ready && phase === 'ready' ? <span>Xem trước một lượt</span> : <strong>{simulationStatus}</strong>}
          {simulationFrame && <span>{visited}/{route.length} điểm đã ghé</span>}
        </div>
      </div> : <span className="pt-map-saved"><MapIcon/>{published ? 'Bản đồ đã áp dụng' : 'Bản đồ đã lưu'}{map.versionNo ? ` · v${map.versionNo}` : ''}</span>}
      <div className="pt-map-zoom" role="group" aria-label="Điều chỉnh bản đồ">
        <button type="button" aria-label="Thu nhỏ bản đồ" onClick={() => changeZoom(Math.max(1, zoom / 1.4))} disabled={!current?.loaded || zoom <= 1}>−</button>
        <button type="button" onClick={fit} disabled={!current?.loaded} aria-label="Vừa khung bản đồ">Vừa khung</button>
        <span aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" aria-label="Phóng to bản đồ" onClick={() => changeZoom(Math.min(6, zoom * 1.4))} disabled={!current?.loaded || zoom >= 6}>+</button>
      </div>
    </div>
    <div className="pt-map-canvas" data-map-view={published ? 'published' : 'original'}>
      {geometry && published && <MapPresentationCanvas source={published.source} document={published.document} preview labelsAboveOverlays
        endpoints={current.loaded ? otherEndpoints : []}
        afterLabels={<g transform={presentationTransform}>{routeMarkers}</g>}
        imageUrl={current.url} svgRef={svgRef}
        className={`pt-map-svg ${zoom > 1 ? 'pt-map-can-pan' : ''}`} role="group" tabIndex={0}
        aria-label={`Bản đồ ${map.mapName || ''}, thứ tự ${points.length} điểm tuần tra`}
        aria-describedby={current?.loaded ? helpId : undefined}
        viewBox={`${publishedView.x + pan.x} ${publishedView.y + pan.y} ${viewWidth} ${viewHeight}`}
        onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan} onKeyDown={keyboardPan}>
        <g transform={presentationTransform}>{overlay}</g>
      </MapPresentationCanvas>}
      {geometry && !published && <svg ref={svgRef} className={`pt-map-svg ${zoom > 1 ? 'pt-map-can-pan' : ''}`} role="group" tabIndex={0} aria-label={`Bản đồ ${map.mapName || ''}, thứ tự ${points.length} điểm tuần tra`} aria-describedby={current?.loaded ? helpId : undefined} onPointerDown={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan} onKeyDown={keyboardPan} viewBox={`${(minX + maxX - viewWidth) / 2 + pan.x} ${(-minY -maxY - viewHeight) / 2 + pan.y} ${viewWidth} ${viewHeight}`}>
        <defs><pattern id={gridId} width={size / 20} height={size / 20} patternUnits="userSpaceOnUse"><path d={`M ${size / 20} 0 H 0 V ${size / 20}`} fill="none" stroke="#dce5ee" strokeWidth={unit * .7} /></pattern></defs>
        <rect x={minX - size * 2} y={-maxY - size * 2} width={size * 5} height={size * 5} fill={`url(#${gridId})`} />
        <image href={current.url} x="0" y={-geometry.heightM} width={geometry.widthM} height={geometry.heightM} preserveAspectRatio="none" transform={`translate(${geometry.originXM} ${-geometry.originYM}) rotate(${-geometry.originYawRad * 180 / Math.PI})`} style={{ imageRendering: 'pixelated' }} onLoad={() => setAsset(value => value?.url === current.url ? { ...value, loaded: true } : value)} onError={() => { setError('Không đọc được ảnh bản đồ đã lưu. Hãy thử tải lại.'); setAsset(value => value?.url === current.url ? { ...value, loaded: false } : value); }} />
        {overlay}
        {routeMarkers}
      </svg>}
      {!current?.loaded && !error && <div className="pt-map-overlay" role="status"><span className="pt-map-spinner" /><strong>Đang tải bản đồ…</strong></div>}
      {error && <div className="pt-map-overlay pt-map-error" role="alert"><MapIcon /><strong>Chưa xem được bản đồ</strong><p>{error}</p><button type="button" onClick={() => setRevision(value => value + 1)}>Tải lại bản đồ</button></div>}
    </div>
    <div className="pt-map-footer">
      <div className="pt-map-legends">
        <span className="pt-map-legend">{paths.some(Boolean) ? <><i />{simulationId ? 'Tuyến dự kiến' : 'Lộ trình mô phỏng'}</> : !points.length && !onEndpoint ? 'Điểm đến khả dụng' : 'Điểm tuần tra'}</span>
        {simulationFrame && <span className="pt-map-legend pt-map-legend-travelled"><i />Đoạn đã đi</span>}
      </div>
      {!simulationId && imageUrl && pathInput && !currentPath && <span role="status">Đang tính lộ trình…</span>}
      {simulationId && current?.loaded && (published
        ? <span>Giao diện đã áp dụng{map.versionNo ? ` · v${map.versionNo}` : ''}</span>
        : <span role="status">{presentationNotice || 'Giao diện chưa khớp phiên bản. Đang dùng bản đồ gốc.'}</span>)}
      {(snapshot || robotName) && <span>{pose ? `${robotName || 'Robot'} · ${pose.live ? 'Vị trí trực tiếp' : 'Vị trí gần nhất, chưa cập nhật'}` : snapshot ? 'Chưa có vị trí robot hợp lệ trên bản đồ này' : 'Chọn robot để xem vị trí thực tế'}</span>}
    </div>
    {currentPath?.error && <p className="pt-map-warning" role="status">Chưa tính được lộ trình từ ảnh bản đồ gốc.</p>}
    {unreachable.length > 0 && <p className="pt-map-warning" role="status">Không tìm thấy đường qua vùng trống cho chặng {unreachable.join(', ')}.</p>}
    {current?.loaded && <div id={helpId} className="pt-map-help" hidden={Boolean(simulationId)}>{zoom > 1 ? 'Kéo bản đồ để di chuyển · Phím mũi tên để dịch chuyển · Home để vừa khung' : 'Phóng to để xem chi tiết và kéo bản đồ'}</div>}
    {!simulationId && current?.loaded && <p className="pt-map-presentation-status" role="status">{published ? 'Đang dùng cùng giao diện bản đồ đã áp dụng với trang Vận hành trực tiếp.' : presentationNotice || 'Giao diện bản đồ chưa khớp phiên bản map. Đang dùng map gốc.'}</p>}
    {missingCount > 0 && <p className="pt-map-warning" role="status">{missingCount} điểm chưa có tọa độ hợp lệ trên bản đồ này. Hãy kiểm tra lại tuyến.</p>}
  </div>;
}

function MapIcon() {
  return <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" strokeLinejoin="round" /><path d="M9 3v15M15 6v15" /></svg>;
}
