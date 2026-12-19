import { isFallIncident } from './emergencyCenter.js';
import { toView } from '../facility/mapPresentationView.js';
import { pixelToLocal } from './monitorPresentation.js';

export const centimetrePoint = point => point && [point.xCm, point.yCm].every(Number.isFinite)
  ? { xM: point.xCm / 100, yM: point.yCm / 100 } : null;

export function scopedIncidentLocation(value, incident, metadata) {
  if (!value || value.unit !== 'cm' || value.mapId !== incident.mapId
    || metadata && (metadata.map_id !== value.mapId || !metadata.asset_hash || metadata.asset_hash !== value.mapAssetHash)) return null;
  const patient = centimetrePoint(value.patientLocation);
  const fall = isFallIncident(incident);
  const estimate = fall && !patient ? centimetrePoint(value.estimatedPatientLocation) : null;
  const observation = centimetrePoint(value.robotObservationLocation);
  const person = patient || estimate;
  const routeAllowed = !fall ||
    patient !== null && ['PATIENT_RGBD', 'PATIENT_RGBD_NEARBY_WALKABLE'].includes(value.destinationBasis);
  const points = routeAllowed && value.status === 'FOUND' && Array.isArray(value.points) ? value.points.map(centimetrePoint) : [];
  return { patient, estimate, observation,
    // Planar separation only. Camera depth and the route from the SOS room are different measurements.
    separationM: fall && person && observation ? Math.hypot(person.xM - observation.xM, person.yM - observation.yM) : null,
    destination: routeAllowed ? centimetrePoint(value.destination) : null,
    origin: routeAllowed ? centimetrePoint(value.origin) : null,
    points: points.every(Boolean) ? points : [],
    distanceM: routeAllowed && Number.isFinite(value.distanceCm) ? value.distanceCm / 100 : null };
}

// Match SVG's xMidYMid meet, including the margins on wide or tall screens.
export function incidentPinPosition(point, published, view, size) {
  if (!point || !size.width || !size.height) return null;
  const position = published
    ? toView(pixelToLocal(point, published.source), published.source, published.document.rotationDegrees ?? 0)
    : point;
  const scale = Math.min(size.width / view.width, size.height / view.height);
  return {
    x: size.width / 2 + (position.x - view.x - view.width / 2) * scale,
    y: size.height / 2 + (position.y - view.y - view.height / 2) * scale,
  };
}

export const routeReason = reason => ({
  FALL_VIEWPOINT_UNAVAILABLE: 'Chưa có vị trí người hoặc vị trí robot lúc phát hiện đã được xác minh.',
  PATIENT_LOCATION_UNAVAILABLE: 'Chưa xác định được vị trí người bằng camera chiều sâu.',
  MAP_MISSING: 'Sự cố chưa có bản đồ liên kết.', MAP_DATA_UNAVAILABLE: 'Chưa tải được dữ liệu bản đồ để tìm đường.',
  MONITORING_ROOM_MISSING: 'Chưa cấu hình phòng trực để tính đường hỗ trợ.', MONITORING_ROOM_INVALID: 'Cấu hình phòng trực chưa hợp lệ.',
  MONITORING_ROOM_UNAVAILABLE: 'Phòng trực hiện không khả dụng.', DIFFERENT_FLOOR: 'Phòng trực và sự cố nằm ở hai tầng khác nhau.',
  ORIGIN_ENDPOINT_MISSING_ON_MAP: 'Phòng trực chưa có điểm xuất phát trên bản đồ.', ORIGIN_POSITION_NOT_FREE: 'Điểm xuất phát chưa nằm trong vùng đi được.',
  SOS_POSITION_MISSING: 'Sự cố chưa có vị trí để tìm đường.', SOS_POSITION_OUTSIDE_MAP: 'Vị trí ghi nhận nằm ngoài bản đồ.',
  PATIENT_POSITION_OUTSIDE_MAP: 'Vị trí người nằm ngoài bản đồ.', NO_PATH: 'Chưa tìm được đường hỗ trợ trên bản đồ.',
  SOS_POSITION_NOT_FREE: 'Vị trí đích chưa nằm trong vùng đi được.', PATIENT_POSITION_NOT_FREE: 'Chưa tìm được điểm đi bộ phù hợp gần người cần hỗ trợ.',
})[reason] || 'Chưa có đường hỗ trợ phù hợp. Cần kiểm tra vị trí thực tế.';
