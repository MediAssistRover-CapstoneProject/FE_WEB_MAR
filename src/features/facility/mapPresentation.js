import { apiRequest } from '../../shared/api/client.js';
import { doorFitsMap, doorGeometry } from './doorGeometry.js';
import { DEFAULT_ROOM_DEPARTMENT_CODE, isSosRoom } from './roomDefaults.js';

const path = id => `/api/v1/maps/${encodeURIComponent(id)}/presentation`;
export const mapPresentationApi = {
  get: (id, signal) => apiRequest(path(id), { signal }),
  save: (id, body) => apiRequest(path(id), { method: 'PUT', body, retry: false }),
  publish: (id, expectedRevision) => apiRequest(`${path(id)}/publish`, { method: 'POST', body: { expectedRevision }, retry: false }),
  unpublish: (id, expectedRevision) => apiRequest(`${path(id)}/unpublish`, { method: 'POST', body: { expectedRevision }, retry: false }),
};

export const featureNames = { ROOM: 'Phòng', CORRIDOR: 'Hành lang', WALL: 'Tường', DOOR: 'Cửa', LABEL: 'Nhãn', LANDMARK: 'Ký hiệu', CHARGER: 'Trạm sạc' };
// The v1 presentation API stores single-point symbols as LANDMARKs and preserves their IDs.
const chargerLandmarkId = /^charger-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function presentationFeatureKind(feature) {
  return feature.type === 'LANDMARK' && chargerLandmarkId.test(feature.id) ? 'CHARGER' : feature.type;
}
export function newFeatureId(kind) {
  const id = crypto.randomUUID();
  return kind === 'CHARGER' ? 'charger-' + id : id;
}
export function worldToLocal(point, source) {
  const dx = point.xM - source.originXM, dy = point.yM - source.originYM;
  const c = Math.cos(source.originYawRad), s = Math.sin(source.originYawRad);
  return { x: c * dx + s * dy, y: -s * dx + c * dy };
}
export function localToWorld(point, source) {
  const c = Math.cos(source.originYawRad), s = Math.sin(source.originYawRad);
  return { xM: source.originXM + c * point.x - s * point.y, yM: source.originYM + s * point.x + c * point.y };
}
export const insideMap = (point, source) => Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.y >= 0 && point.x <= source.widthM && point.y <= source.heightM;
export const svgPoint = (point, source) => ({ x: point.x, y: source.heightM - point.y });
export const featureCenter = feature => ({ x: feature.points.reduce((n, p) => n + p.x, 0) / feature.points.length, y: feature.points.reduce((n, p) => n + p.y, 0) / feature.points.length });

function closestOnEdge(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return a;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

const finitePoint = point => Number.isFinite(point?.x) && Number.isFinite(point?.y);

function locateInRoom(point, points) {
  if (!finitePoint(point) || !Array.isArray(points) || points.length < 3 || !points.every(finitePoint)) return null;
  let inside = false, nearest = null, distance = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[j], b = points[i];
    const edge = closestOnEdge(point, a, b);
    const d = Math.hypot(point.x - edge.x, point.y - edge.y);
    if (d < distance) { nearest = edge; distance = d; }
    if ((a.y > point.y) !== (b.y > point.y) && point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) {
      inside = !inside;
    }
  }
  return { inside, nearest, distance };
}

export function pointInRoom(point, points) {
  const location = locateInRoom(point, points);
  return !!location && (location.inside || location.distance <= 1e-9);
}

export function clampRoomLabel(point, points) {
  const location = locateInRoom(point, points);
  return location?.inside ? point : location?.nearest ?? null;
}

export function roomLabelPosition(feature) {
  const { points, labelPosition } = feature;
  if (feature.type === 'ROOM' && pointInRoom(labelPosition, points)) return labelPosition;
  const center = featureCenter(feature);
  if (feature.type !== 'ROOM' || pointInRoom(center, points)) return center;
  // The vertex average can land in the notch of a concave room. At its height,
  // use the midpoint of the widest interior span.
  const cuts = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    if ((a.y > center.y) !== (b.y > center.y)) cuts.push(a.x + (b.x - a.x) * (center.y - a.y) / (b.y - a.y));
  }
  cuts.sort((a, b) => a - b);
  let width = 0, x = center.x;
  for (let i = 1; i < cuts.length; i += 2) {
    const span = cuts[i] - cuts[i - 1];
    if (span > width) { width = span; x = (cuts[i] + cuts[i - 1]) / 2; }
  }
  return { x, y: center.y };
}
export function rectangle(a, b) {
  return [{ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, { x: Math.max(a.x, b.x), y: Math.min(a.y, b.y) }, { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }, { x: Math.min(a.x, b.x), y: Math.max(a.y, b.y) }];
}
export function newFeature(kind, points, source, id = newFeatureId(kind)) {
  const type = kind === 'CHARGER' ? 'LANDMARK' : kind;
  const scale = Math.max(.05, Math.min(source.widthM, source.heightM) / 35);
  return { id, type, label: type === 'DOOR' ? '' : featureNames[kind], color: ({ ROOM: '#dbeafe', CORRIDOR: '#e2e8f0', WALL: '#334155', DOOR: '#334155', LABEL: '#334155', LANDMARK: '#7c3aed', CHARGER: '#047857' })[kind], points, lineWidthM: type === 'DOOR' ? .02 : Math.min(2, Math.max(.01, Math.round(scale / 3 * 100) / 100)), fontSizeM: Math.min(5, Math.max(.05, Math.round(scale * 100) / 100)), endpointId: null,
    roomId: null, roomCode: null, roomName: null, roomType: null, departmentCode: type === 'ROOM' ? DEFAULT_ROOM_DEPARTMENT_CODE : null, roomDescription: null, roomPublicVisible: null };
}
export function presentationIssues(document, source) {
  const errors = [];
  if (!document || document.schemaVersion !== 1 || !Array.isArray(document.features)) return ['Bản vẽ không đúng định dạng.'];
  if (document.features.filter(feature => feature.type === 'ROOM' && isSosRoom(feature.roomType)).length > 1) {
    errors.push('Mỗi bản vẽ chỉ được có một phòng SOS. Đổi phòng SOS cũ về loại thường trước khi chọn phòng mới.');
  }
  const rotation = document.rotationDegrees ?? 0;
  if (!Number.isFinite(rotation) || rotation < -180 || rotation > 180) errors.push('Góc xoay bản đồ phải từ -180° đến 180°.');
  if (document.features.length > 500) errors.push('Tối đa 500 đối tượng.');
  for (const feature of document.features) {
    if (feature.points.some(p => !insideMap(p, source))) errors.push(`${feature.label || 'Đối tượng'} nằm ngoài map.`);
    if (feature.endpointGroupId && (feature.type !== 'ROOM' || feature.endpointId)) errors.push('Chọn một nhóm điểm hoặc một điểm đích cho phòng.');
    if (feature.labelPosition != null && (feature.type !== 'ROOM' || !insideMap(feature.labelPosition, source)
      || !pointInRoom(feature.labelPosition, feature.points))) errors.push('Vị trí tên phòng phải nằm trong phạm vi phòng.');
    if (feature.type === 'DOOR') {
      const door = doorGeometry(feature, source);
      if (!door) errors.push('Cửa cần hai mép cách nhau để xác định chiều rộng.');
      else if (!doorFitsMap(door, source)) errors.push('Cánh cửa mở nằm ngoài map. Đổi phía mở hoặc giảm chiều rộng cửa.');
    }
    if (['ROOM', 'CORRIDOR'].includes(feature.type)) {
      let area = 0;
      feature.points.forEach((a, i) => { const b = feature.points[(i + 1) % feature.points.length]; area += a.x * b.y - b.x * a.y; });
      if (feature.points.length < 3 || Math.abs(area) < .000001) errors.push(`${featureNames[feature.type]} phải có diện tích.`);
    }
  }
  return errors;
}
