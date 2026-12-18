import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Map as MapIcon, MapPinOff, Maximize2, X } from 'lucide-react';
import { apiRequest } from '../../../shared/api/client.js';
import { loadSavedMap } from '../../../features/robotOperations/savedMap.js';
import { imagePoint } from '../../../features/operations/monitorGeometry.js';
import { matchingPresentation, pixelToLocal } from '../../../features/operations/monitorPresentation.js';
import { contentBounds } from '../../../features/facility/mapPresentationView.js';
import { INCIDENT_STATUSES, isFallIncident } from '../../../features/operations/emergencyCenter.js';
import { getIncidentLocation, getIncidentResponseRoute, getHistoricalFallLocation, emergencyError } from '../../../features/operations/emergencyApi.js';
import { scopedIncidentLocation, routeReason } from '../../../features/operations/incidentLocation.js';
import MapPresentationCanvas from '../mapStudio/MapPresentationCanvas.jsx';
import './incidentMap.css';

function IncidentMapFrame({ name, canExpand, children }) {
  const dialog = useRef(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (expanded) dialog.current.showModal();
  }, [expanded]);
  const title = <>
    <h4><MapIcon size={18} aria-hidden="true" />Vị trí ghi nhận</h4>
    <span title={name}>{name}</span>
  </>;
  return <section className="ec-map-card">
    <header className="ec-map-heading">
      {title}
      <button type="button" aria-label="Phóng to bản đồ sự cố" title="Phóng to bản đồ sự cố" aria-haspopup="dialog"
        disabled={!canExpand} onClick={() => setExpanded(true)}>
        <Maximize2 size={16} aria-hidden="true" />
      </button>
    </header>
    {children}
    {expanded && <dialog className="ec-map-modal" ref={dialog} aria-label="Bản đồ sự cố" onClose={() => setExpanded(false)}>
      <header className="ec-map-heading">
        {title}
        <button type="button" aria-label="Đóng bản đồ phóng to" title="Đóng bản đồ phóng to" onClick={() => dialog.current.close()}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      {children}
      <p className="ec-map-note">Bản đồ thể hiện vị trí ghi nhận tại thời điểm xảy ra sự cố.</p>
    </dialog>}
  </section>;
}

export function IncidentMap({ incident, info, floorName }) {
  const [saved, setSaved] = useState(null), [published, setPublished] = useState(null), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const [location, setLocation] = useState(null), [locationError, setLocationError] = useState('');
  const fall = isFallIncident(incident);
  const savedFall = fall && ['RESOLVED', 'CLOSED', 'FALSE_ALARM'].includes(incident.status);
  // Depth refinements can advance the version without changing the incident status.
  const locationVersion = fall && !savedFall ? incident.rowVersion : null;
  useEffect(() => {
    const controller = new AbortController(); setLocation(null); setLocationError('');
    const read = incident.status === 'IN_PROGRESS' ? getIncidentResponseRoute
      : savedFall && incident.mapId ? getHistoricalFallLocation
      : fall && ['OPEN', 'ACKNOWLEDGED'].includes(incident.status) ? getIncidentLocation : null;
    if (read) read(incident.incidentId, controller.signal).then(value => {
      if (!controller.signal.aborted) {
        if (!value || !['PREVIEW', 'FOUND', 'UNAVAILABLE'].includes(value.status) || value.unit !== 'cm'
          || value.mapId && value.mapId !== incident.mapId) throw Error('Thông tin vị trí không khớp sự cố.');
        setLocation(value);
      }
    }).catch(cause => {
      if (controller.signal.aborted) return;
      setLocationError(savedFall ? 'Chưa tải được vị trí lúc phát hiện.' : emergencyError(cause));
    });
    return () => controller.abort();
  }, [incident.incidentId, incident.mapId, incident.status, fall, savedFall, locationVersion, retry]);
  useEffect(() => {
    const controller = new AbortController(); let imageUrl;
    setSaved(null); setPublished(null); setError('');
    if (!incident.mapId) return () => controller.abort();
    const path = `/api/v1/maps/${encodeURIComponent(incident.mapId)}`;
    Promise.all([
      loadSavedMap(incident.mapId, apiRequest, controller.signal),
      apiRequest(`${path}/presentation/published`, { signal: controller.signal }).catch(() => null),
    ]).then(([value, presentation]) => {
      if (controller.signal.aborted) return;
      imageUrl = URL.createObjectURL(value.blob);
      setSaved({ ...value, url: imageUrl });
      setPublished(matchingPresentation(presentation, value.metadata));
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message || 'Chưa tải được bản đồ.'); });
    return () => { controller.abort(); if (imageUrl) URL.revokeObjectURL(imageUrl); };
  }, [incident.mapId, retry]);
  const scoped = saved && scopedIncidentLocation(location, incident, saved.metadata);
  const patient = scoped?.patient || (!fall && [incident.xM, incident.yM].every(Number.isFinite) ? incident : null);
  const point = saved && imagePoint(patient, saved.metadata);
  const estimate = scoped?.estimate && imagePoint(scoped.estimate, saved.metadata);
  const observation = scoped?.observation && imagePoint(scoped.observation, saved.metadata);
  const target = !savedFall && scoped?.destination && imagePoint(scoped.destination, saved.metadata);
  const routePoints = savedFall ? [] : scoped?.points.map(value => imagePoint(value, saved.metadata)) || [];
  const routeVisible = routePoints.length > 1 && routePoints.every(Boolean);
  // Fit the published rooms and the entire recorded route together, even on
  // rotated maps whose scan contains large blank margins.
  const rotation = published?.document.rotationDegrees ?? 0;
  const view = published && contentBounds(published.source, published.document.features, [], rotation, {
    localPoints: [point, estimate, observation, target, ...routePoints].filter(Boolean).map(p => pixelToLocal(p, published.source)),
  });
  const spanPx = view ? Math.max(view.width, view.height) / published.source.resolutionMPerPixel
    : saved ? Math.max(saved.metadata.width_px, saved.metadata.height_px) : 0;
  const radius = spanPx / 36;
  const ongoing = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(incident.status);
  const markerColor = ongoing || fall ? '#dc303a' : incident.status === 'RESOLVED' ? '#25836c' : '#687b91';
  const marker = point && <g className={`ec-sos-marker ${ongoing ? 'is-active' : ''}`} data-status={incident.status} transform={`translate(${point.x} ${point.y}) rotate(${-rotation})`}><title>Vị trí ghi nhận trong sự cố</title>
    <circle r={radius * 2} fill={markerColor} fillOpacity=".12" />
    {ongoing && <circle className="ec-sos-pulse" r={radius * 1.5} fill={markerColor} fillOpacity=".2" stroke={markerColor} strokeOpacity=".5" strokeWidth={radius * .15} />}
    <circle className="ec-sos-marker-core" r={radius} fill={markerColor} stroke="white" strokeWidth={radius * .25} />
    {fall ? <g transform={`scale(${radius / 10})`} fill="white">
      <circle cy="-3.1" r="2.7" />
      <path d="M-5.5 5.1a5.5 4.5 0 0 1 11 0Z" />
    </g> : <text textAnchor="middle" dominantBaseline="central" fill="white" fontSize={radius * 1.35} fontWeight="800">{ongoing ? '!' : '✓'}</text>}
  </g>;
  const overlays = <>
    {routeVisible && <polyline className="ec-response-route" points={routePoints.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#2864ed" strokeWidth={3} vectorEffect="non-scaling-stroke" strokeLinecap="round" strokeLinejoin="round"><title>Đường đi bộ hỗ trợ từ phòng trực</title></polyline>}
    {target && !point && !observation && <g transform={`translate(${target.x} ${target.y})`}><circle r={radius} fill="#2864ed" stroke="white" strokeWidth={radius / 4} /><title>Điểm hỗ trợ do máy chủ ghi nhận</title></g>}
    {observation && <g className="ec-observation-marker" transform={`translate(${observation.x} ${observation.y}) rotate(${-rotation}) scale(.8)`}><rect x={-radius} y={-radius} width={radius * 2} height={radius * 2} rx={radius / 3} fill="#2864ed" stroke="white" strokeWidth={radius / 4} /><title>Vị trí robot lúc phát hiện, chưa phải vị trí người</title></g>}
    {estimate && <g className="ec-estimate-marker" transform={`translate(${estimate.x} ${estimate.y}) rotate(${-rotation})`}>
      <title>Vị trí người ước tính, chưa xác minh</title>
      <circle r={radius} fill="#fff7e6" stroke="#a44d04" strokeWidth={radius / 4} strokeDasharray={radius * .55} />
      <text textAnchor="middle" dominantBaseline="central" fill="#8b4104" fontSize={radius * 1.5} fontWeight="800">?</text>
    </g>}
    {marker}
  </>;
  return <IncidentMapFrame name={floorName || info.map} canExpand={!!saved}>
    <div className="ec-map-preview">
      {!saved ? <div className="ec-map-placeholder" role="status">
        <MapPinOff size={28} aria-hidden="true" />
        <strong>{!incident.mapId ? 'Chưa có bản đồ liên kết' : error ? 'Chưa tải được bản đồ' : 'Đang tải bản đồ…'}</strong>
        {error && <button type="button" className="ec-text-button" onClick={() => setRetry(value => value + 1)}>Thử lại bản đồ</button>}
      </div> : published ? <MapPresentationCanvas source={published.source} document={published.document} preview imageUrl={saved.url}
        tabIndex={-1} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} role="img" aria-label="Bản đồ vị trí ghi nhận sự cố">
        <g transform={`scale(${published.source.widthM / saved.metadata.width_px} ${published.source.heightM / saved.metadata.height_px})`}>{overlays}</g>
      </MapPresentationCanvas> : <svg viewBox={`0 0 ${saved.metadata.width_px} ${saved.metadata.height_px}`} role="img" aria-label="Bản đồ vị trí ghi nhận sự cố">
        <image href={saved.url} width={saved.metadata.width_px} height={saved.metadata.height_px} />{overlays}
      </svg>}
    </div>
    <footer className="ec-map-legend">
      {point && <span className="ec-map-location-status" style={{ '--ec-marker-color': markerColor }}>
        <i />{fall ? 'Vị trí người' : ongoing ? 'Điểm SOS' : INCIDENT_STATUSES[incident.status]?.label || 'Vị trí ghi nhận'}
      </span>}
      {estimate && <span className="ec-map-location-status ec-estimate-label"><i />Vị trí người ước tính · Chưa xác minh</span>}
      {observation && <span className="ec-map-location-status ec-observation-label"><i />Robot lúc phát hiện</span>}
      {target && !point && !observation && <span className="ec-map-location-status"><i />Điểm hỗ trợ</span>}
      {fall && saved && !location && !locationError && <p role="status">Đang tải vị trí lúc phát hiện…</p>}
      {fall && scoped && !point && !estimate && (scoped.patient || scoped.estimate
        ? <p className="ec-inline-warning">Chưa thể đánh dấu vị trí người trên bản đồ này.</p>
        : location.status !== 'UNAVAILABLE' && <p>Chưa xác định vị trí người cần hỗ trợ.</p>)}
      {!fall && !point && (saved || error || !incident.mapId) && <p>{info.coordinates
        ? `Tọa độ ghi nhận ${info.coordinates}. Chưa thể đánh dấu trên bản đồ.` : 'Chưa có tọa độ ghi nhận trên bản đồ.'}</p>}
      {routeVisible && <p className="ec-route-summary">Đường đi bộ hỗ trợ từ phòng trực{Number.isFinite(scoped?.distanceM)
        ? ` · ${scoped.distanceM.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} m` : ''}.
        {location.destinationBasis?.startsWith('ROBOT') && ' Đích là vị trí robot lúc phát hiện. Cần tìm người trong khu vực quan sát.'}
      </p>}
      {location?.status === 'UNAVAILABLE' && <p className="ec-inline-warning">{routeReason(location.reason)}</p>}
      {locationError && <p className="ec-inline-warning" role="status">{locationError}</p>}
      {location && saved && !scoped && <p className="ec-inline-warning">Dữ liệu vị trí chưa khớp phiên bản bản đồ.</p>}
      {(locationError || location?.status === 'UNAVAILABLE' || location && saved && !scoped) && <button type="button" className="ec-text-button" onClick={() => setRetry(value => value + 1)}>Thử lại vị trí / đường hỗ trợ</button>}
    </footer>
  </IncidentMapFrame>;
}

const robotStatuses = { IDLE: 'Đang rảnh', BUSY: 'Đang thực hiện công việc', OFFLINE: 'Ngoại tuyến', ERROR: 'Cần kiểm tra', CHARGING: 'Đang sạc', MAINTENANCE: 'Đang bảo trì' };
export function IncidentRobot({ incident, info, tick }) {
  const [snapshot, setSnapshot] = useState(null), [error, setError] = useState('');
  const [session, setSession] = useState(null), [sessionError, setSessionError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('/api/v1/media-sessions', { signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return;
      if (!Array.isArray(value)) throw Error('Chưa kiểm tra được phiên hỗ trợ.');
      setSession(value.find(row => row.incidentId === incident.incidentId && row.mode === (isFallIncident(incident) ? 'MONITOR' : 'ASSIST')) || null); setSessionError('');
    }).catch(() => { if (!controller.signal.aborted) setSessionError('Chưa kiểm tra được'); });
    return () => controller.abort();
  }, [incident.incidentId, tick]);
  useEffect(() => {
    if (!incident.robotId) return;
    const controller = new AbortController();
    apiRequest(`/api/v1/robots/${encodeURIComponent(incident.robotId)}/snapshot`, { signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return;
      if (value?.robot?.robotId !== incident.robotId) throw Error('Chưa có dữ liệu robot hợp lệ.');
      setSnapshot(value); setError('');
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message || 'Không tải được trạng thái robot.'); });
    return () => controller.abort();
  }, [incident.robotId, tick]);
  return <section className="ec-context-card ec-robot-context"><header><div><h4>Robot liên quan</h4><p>{info.robot}</p></div><span className="ec-small-tag">Theo dõi riêng</span></header><dl>
    <div><dt>Trạng thái ghi nhận</dt><dd>{error ? 'Chưa cập nhật được' : robotStatuses[snapshot?.robot?.status] || snapshot?.robot?.status || 'Chưa có dữ liệu'}</dd></div>
    <div><dt>Kết nối lúc ghi nhận</dt><dd>{error || !snapshot ? 'Chưa xác định' : snapshot.mqttConnected && snapshot.heartbeatFresh ? 'Có tín hiệu từ robot' : 'Chưa có tín hiệu kết nối mới'}</dd></div>
    <div><dt>Công việc đang gắn</dt><dd>{error || !snapshot ? 'Chưa xác định' : snapshot.activeJobId ? 'Có công việc đang gắn với robot' : 'Không có công việc đang gắn'}</dd></div>
    <div><dt>{isFallIncident(incident) ? 'Phiên camera xác minh' : 'Phiên hỗ trợ SOS'}</dt><dd>{sessionError || (session ? ({ RINGING: isFallIncident(incident) ? 'Chờ mở camera xác minh' : 'Đang đổ chuông', CONNECTING: 'Đang kết nối', ACTIVE: isFallIncident(incident) ? 'Camera xác minh đang kết nối' : 'Đang hỗ trợ qua cuộc gọi', RECONNECTING: 'Đang kết nối lại', ENDED: 'Đã kết thúc', FAILED: 'Kết nối thất bại', EXPIRED: 'Phiên đã hết hạn' }[session.state] || 'Chưa xác định') : 'Chưa ghi nhận phiên đang mở')}</dd></div>
    {snapshot?.observedAt && <div><dt>Ghi nhận lúc</dt><dd>{new Date(snapshot.observedAt).toLocaleString('vi-VN')}</dd></div>}
  </dl><p>Tiến độ tuần tra chưa được cung cấp tại đây. Đóng hồ sơ sự cố không xác nhận robot đã dừng hay đã tiếp tục tuần tra.</p>{incident.robotId && <Link to={snapshot?.activeJobId ? `/admin/live-operations?jobId=${encodeURIComponent(snapshot.activeJobId)}` : '/admin/live-operations'}>{snapshot?.activeJobId ? 'Xem công việc của robot' : 'Mở vận hành trực tiếp'} <span aria-hidden="true">↗</span></Link>}</section>;
}
