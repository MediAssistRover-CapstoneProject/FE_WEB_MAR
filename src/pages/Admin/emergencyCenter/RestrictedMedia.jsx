import { useEffect, useId, useRef, useState } from 'react';
import { Bot, Maximize2, Video, VideoOff, X } from 'lucide-react';
import { apiRequest } from '../../../shared/api/client.js';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { getSession } from '../../../shared/session/session.js';
import { polygonPoints } from '../../../features/facility/mapZones.js';
import { contentBounds } from '../../../features/facility/mapPresentationView.js';
import { imagePoint, imagePolygon, monitorPoseView } from '../../../features/operations/monitorGeometry.js';
import { pixelToLocal } from '../../../features/operations/monitorPresentation.js';
import { incidentPresentation } from '../../../features/operations/emergencyCenter.js';
import { normalizeRestrictedAlert } from '../../../features/operations/restrictedIncidents.js';
import RobotCamera from '../robotOperations/RobotCamera.jsx';
import { IncidentMapCanvas, IncidentMapFrame, useIncidentMap } from './IncidentContext.jsx';
import './restrictedMedia.css';

function RestrictedCamera({ robotId, name, account }) {
  const dialog = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [paused, setPaused] = useState(false);
  const session = getSession();
  const allowed = !!robotId && account?.role === 'ADMIN' && !!account.accountId
    && session?.account?.accountId === account.accountId && session.mode !== 'demo' && !!session.tokens?.accessToken;
  const enabled = allowed && !paused;
  useEffect(() => {
    if (expanded) dialog.current.showModal();
  }, [expanded]);
  const heading = <>
    <h4><Video size={18} aria-hidden="true"/>Camera robot</h4>
    <span>Chỉ xem</span>
  </>;
  const camera = enabled ? <RobotCamera variant="inline" robotId={robotId} placeholderIcon={<VideoOff size={25}/>}>
    <span className="ec-camera-robot"><i/>Trực tiếp · {name}</span>
  </RobotCamera> : <div className="ec-camera-view ec-camera-placeholder">
    <VideoOff size={25} aria-hidden="true"/>
    {!robotId ? 'Chưa ghi nhận robot' : paused ? 'Đã ngắt camera' : 'Tài khoản chưa có quyền xem camera.'}
  </div>;
  return <section className="ec-map-card ec-zone-camera" aria-label="Camera robot">
    <header className="ec-map-heading">
      {heading}
      <button type="button" disabled={!enabled} aria-label="Phóng to camera" aria-haspopup="dialog" onClick={() => setExpanded(true)}>
        <Maximize2 size={16}/>
      </button>
    </header>
    {expanded ? <dialog ref={dialog} aria-label="Camera robot phóng to" className="ec-map-modal" onClose={() => setExpanded(false)}>
      <header className="ec-map-heading">
        {heading}
        <button type="button" aria-label="Đóng camera phóng to" onClick={() => dialog.current.close()}><X size={20}/></button>
      </header>
      {camera}
    </dialog> : camera}
    <footer>
      <Bot size={16} aria-hidden="true"/><span title={name}>{name}</span>
      {allowed && <button type="button" className="ec-text-button" onClick={() => setPaused(value => !value)}>
        {paused ? <><Video size={16}/>Mở camera</> : <><VideoOff size={16}/>Ngắt camera</>}
      </button>}
    </footer>
  </section>;
}

// Restricted alerts include the person's recorded location, not the observing
// robot's position. Only show a live robot marker on a matching, fresh map.
function useLiveRobotPoint(robotId, metadata) {
  const [point, setPoint] = useState(null);
  useEffect(() => {
    setPoint(null);
    if (!robotId || !metadata) return;
    const controller = new AbortController();
    let refresh, expiry;
    async function read() {
      try {
        // Robot telemetry JSON, never the incident image endpoint.
        const snapshot = await apiRequest(`/api/v1/robots/${encodeURIComponent(robotId)}/snapshot`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const { pose, ageMs } = monitorPoseView(null, { snapshot, metadata, fresh: snapshot?.robot?.robotId === robotId });
        clearTimeout(expiry);
        setPoint(imagePoint(pose, metadata));
        if (pose) expiry = setTimeout(() => setPoint(null), Math.max(0, 5000 - ageMs));
      } catch {
        if (!controller.signal.aborted) setPoint(null);
      }
      if (!controller.signal.aborted) refresh = setTimeout(read, 3000);
    }
    read();
    return () => { controller.abort(); clearTimeout(refresh); clearTimeout(expiry); };
  }, [robotId, metadata]);
  return point;
}

function ZoneBoundary({ points, name, radius }) {
  const hatch = useId();
  return <>
    <defs>
      <pattern id={hatch} patternUnits="userSpaceOnUse" width={radius} height={radius} patternTransform="rotate(45)">
        <rect width={radius} height={radius} fill="#ffb349" opacity=".22"/>
        <path d={`M0 0V${radius}`} stroke="#f7790a" strokeWidth={radius / 6} opacity=".5"/>
      </pattern>
    </defs>
    <polygon className="ec-zone-boundary" points={points.map(p => `${p.x},${p.y}`).join(' ')}
      fill={`url(#${hatch})`} stroke="#f7790a" strokeWidth="2" strokeDasharray="5 3" vectorEffect="non-scaling-stroke">
      <title>{name}</title>
    </polygon>
  </>;
}

function PositionPin({ point, radius, angle, robot = false }) {
  if (!point) return null;
  return <g className={robot ? 'ec-zone-robot' : 'ec-zone-person'}
    transform={`translate(${point.x} ${point.y}) rotate(${-angle}) scale(${radius / 12})`}>
    <title>{robot ? 'Robot hiện tại' : 'Người lúc phát hiện'}</title>
    {robot ? <>
      <rect x="-12" y="-12" width="24" height="24" rx="7" fill="#1266cf" stroke="#fff" strokeWidth="2"/>
      <Bot x="-8" y="-8" size={16} color="#fff"/>
    </> : <>
      <circle r="17" fill="#dc2648" opacity=".15"/>
      <circle r="12" fill="#dc2648" stroke="#fff" strokeWidth="2"/>
      <circle r="3.6" cy="-4" fill="#fff"/>
      <path d="M-6.6 6a6.6 5.6 0 0 1 13.2 0Z" fill="#fff"/>
    </>}
  </g>;
}

function RestrictedLocation({ incident, name, history }) {
  const { zoneId, mapId, robotId, alert } = incident;
  const [opened, setOpened] = useState(!history);
  const [retry, setRetry] = useState(0);
  const [zone, setZone] = useState(null);
  const { saved, published, error } = useIncidentMap(opened ? mapId : null, retry);
  const metadata = saved?.metadata;
  const robot = useLiveRobotPoint(history ? null : robotId, metadata);
  useEffect(() => {
    if (!opened || !mapId || !zoneId) return;
    const controller = new AbortController();
    callBackend('GET /api/v1/zones/{id}', { path: { id: zoneId } }, { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setZone(value); })
      .catch(() => { if (!controller.signal.aborted) setZone(null); });
    return () => controller.abort();
  }, [opened, mapId, zoneId, retry]);

  const data = alert.dataJson;
  const position = data.person_location;
  const matching = metadata && data.location_basis === 'OBJECT' && position?.mapId === mapId
    && !!position.mapAssetHash && position.mapAssetHash === metadata.asset_hash;
  const person = matching ? imagePoint(position, metadata) : null;
  const points = metadata && zone && zone.zoneId === zoneId && zone.mapId === mapId && zone.zoneType === 'KEEP_OUT'
    ? imagePolygon(polygonPoints(zone.polygonJson), metadata) : [];
  const boundary = points.length >= 3;
  const rotation = published?.document.rotationDegrees ?? 0;
  const view = published && contentBounds(published.source, published.document.features, [], rotation, {
    localPoints: [person, robot, ...points].filter(Boolean).map(p => pixelToLocal(p, published.source)),
  });
  const span = view ? Math.max(view.width, view.height) / published.source.resolutionMPerPixel
    : metadata ? Math.max(metadata.width_px, metadata.height_px) : 0;
  const radius = span / 28;
  const newerZone = Date.parse(zone?.updatedAt) > Date.parse(incident.occurredAt);
  return <IncidentMapFrame name={name} canExpand={!!saved} compact={history} onOpen={() => setOpened(true)}
    note={robot && person ? 'Điểm đỏ thể hiện vị trí người lúc phát hiện. Điểm xanh là vị trí hiện tại của robot.' : null}>
    <div className="ec-map-preview ec-zone-map">
      <IncidentMapCanvas saved={saved} published={published} view={view} mapId={mapId} error={error}
        onRetry={() => setRetry(value => value + 1)}>
        {boundary && <ZoneBoundary points={points} name={incident.zoneName} radius={radius}/>}
        <PositionPin point={robot} radius={radius} angle={rotation} robot/>
        <PositionPin point={person} radius={radius} angle={rotation}/>
      </IncidentMapCanvas>
    </div>
    {saved && <footer className="ec-map-legend ec-zone-legend">
      {boundary && <span className="ec-map-location-status ec-zone-key"><i/>{newerZone ? 'Ranh giới hiện tại' : 'Vùng cấm'}</span>}
      {person && <span className="ec-map-location-status" style={{ '--ec-marker-color': '#dc2648' }}><i/>Người</span>}
      {robot && <span className="ec-map-location-status ec-robot-key"><i/>Robot hiện tại</span>}
      {!person && <p>{position && !matching ? 'Vị trí người chưa khớp phiên bản bản đồ.'
        : position ? 'Không thể đánh dấu vị trí người trên bản đồ.' : 'Chưa có tọa độ người lúc phát hiện.'}</p>}
      {!boundary && <p>Chưa có ranh giới vùng cấm trên bản đồ.</p>}
    </footer>}
  </IncidentMapFrame>;
}

export default function RestrictedMedia({ alert, catalogs, account, history }) {
  const incident = normalizeRestrictedAlert(alert);
  if (!incident) return null;
  const info = incidentPresentation(incident, catalogs, account);
  const map = catalogs.maps.find(item => item.mapId === incident.mapId);
  const floor = map?.floorName || catalogs.floors.find(item => item.floorId === map?.floorId)?.floorName;
  const past = history || !['OPEN', 'ACKNOWLEDGED'].includes(alert.status) || !!alert.archivedAt;
  const location = <RestrictedLocation key={incident.incidentId} incident={incident} name={floor || info.map} history={past}/>;
  if (past) return location;
  return <div className="ec-media-grid ec-zone-media">
    <RestrictedCamera key={incident.robotId} robotId={incident.robotId} name={info.robot} account={account}/>
    {location}
  </div>;
}
