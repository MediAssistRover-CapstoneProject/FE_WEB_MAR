import { clipMapPolygon, clipPolygonEdge } from '../facility/mapZones.js';
import { sameHash } from '../robotOperations/robotSetup.js';

// The map also displays a remembered pose. Only its live reading is usable on video.
export function cameraZoneStatus({ auto, robotId, snapshot, meta, view, mapError, currentZones, now }) {
  if (!auto) return 'Bật tự cập nhật để hiển thị vùng trên camera.';
  if (mapError || currentZones?.error) return 'Chưa cập nhật được bản đồ hoặc vùng. Hãy bấm Làm mới.';
  if (!meta || !currentZones) return 'Đang chờ dữ liệu vùng trên bản đồ.';
  const zoneAge = now - currentZones.receivedAt;
  if (!Number.isFinite(zoneAge) || zoneAge < 0 || zoneAge > 90000) return 'Dữ liệu vùng đã cũ. Hãy bấm Làm mới.';
  const session = snapshot?.navigationSession;
  if ((snapshot?.robot?.currentMapId && snapshot.robot.currentMapId !== meta.map_id)
    || (session?.mapId && session.mapId !== meta.map_id)
    || (session?.mapAssetHash && !sameHash(session.mapAssetHash, meta.asset_hash))
    || meta.frame_id !== 'map') return 'Bản đồ đang xem chưa khớp với bản đồ của robot.';
  if (!view.live || !view.pose || !Number.isFinite(view.ageMs) || view.ageMs > 5000
    || snapshot?.robot?.robotId !== robotId || (session?.robotId && session.robotId !== robotId)) {
    return 'Đang chờ vị trí và hướng mới của robot.';
  }
  return '';
}

export const cameraFields = [
  { key: 'heightCm', label: 'Độ cao (cm)', min: 1, max: 300, initial: 18 },
  { key: 'hfovDeg', label: 'Góc nhìn ngang (°)', min: 20, max: 150, initial: 70 },
  { key: 'pitchDeg', label: 'Góc chúi xuống (°)', min: -45, max: 85, initial: 0 },
  { key: 'yawDeg', label: 'Góc xoay phải (°)', min: -180, max: 180, initial: 0 },
  { key: 'forwardCm', label: 'Lệch trước (cm)', min: -100, max: 100, initial: 0 },
  { key: 'rightCm', label: 'Lệch phải (cm)', min: -100, max: 100, initial: 0 },
];
export const defaultCalibration = Object.fromEntries(cameraFields.map(field => [field.key, field.initial]));

export function parseCalibration(values) {
  const calibration = {};
  for (const { key, min, max } of cameraFields) {
    const raw = values?.[key];
    const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
    if (!Number.isFinite(value) || value < min || value > max) return null;
    calibration[key] = value;
  }
  return calibration;
}

export const frameWidth = 1000;
const radians = degrees => degrees * Math.PI / 180;

// The map uses metres, with positive yaw turning left. Camera axes on the
// floor are x to the right, y forward. Positive camera yaw turns right.
export function projectCameraZones(zones, pose, calibration, frameHeight) {
  if (!pose || ![pose.xM, pose.yM, pose.yawRad, frameHeight].every(Number.isFinite) || frameHeight <= 0) return [];
  const settings = parseCalibration(calibration);
  if (!settings) return [];
  const { heightCm, hfovDeg, pitchDeg, yawDeg, forwardCm, rightCm } = settings;
  const height = heightCm / 100;
  const cos = Math.cos(pose.yawRad), sin = Math.sin(pose.yawRad);
  const cx = pose.xM + (forwardCm * cos + rightCm * sin) / 100;
  const cy = pose.yM + (forwardCm * sin - rightCm * cos) / 100;
  const heading = pose.yawRad - radians(yawDeg);
  const c = Math.cos(heading), s = Math.sin(heading);
  const cp = Math.cos(radians(pitchDeg)), sp = Math.sin(radians(pitchDeg));
  const focal = frameWidth / (2 * Math.tan(radians(hfovDeg) / 2));
  const depth = p => p.y * cp + height * sp;
  const visible = [];
  for (const zone of zones) {
    const floor = zone.points.map(([x, y]) => ({
      x: (x - cx) * s - (y - cy) * c,
      y: (x - cx) * c + (y - cy) * s,
    }));
    // Clip before dividing by depth. A zone can straddle the camera or
    // cover the entire frame even when none of its vertices are visible.
    const front = clipPolygonEdge(floor, p => depth(p) - 0.02);
    const points = clipMapPolygon(front.map(p => ({
      x: frameWidth / 2 + focal * p.x / depth(p),
      y: frameHeight / 2 + focal * (height * cp - p.y * sp) / depth(p),
    })), frameWidth, frameHeight);
    const area2 = points.reduce((sum, a, index) => {
      const b = points[(index + 1) % points.length];
      return sum + a.x * b.y - a.y * b.x;
    }, 0);
    if (points.length >= 3 && Math.abs(area2) > 1) visible.push({ ...zone, points });
  }
  return visible;
}
