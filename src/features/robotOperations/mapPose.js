const LIVE_AGE_SEC = 2.5;

export function hasMapPose(sample) {
  const pose = sample?.pose;
  return pose?.fresh === true && Number.isFinite(pose.age_sec) && pose.age_sec >= 0
    && Number.isFinite(Date.parse(sample.captured_at))
    && [pose.value?.x_m, pose.value?.y_m, pose.value?.yaw_rad].every(Number.isFinite);
}

export function mappingHeartbeatPose(state) {
  const pose = state?.motionTelemetry?.map_pose;
  if (!state?.mapping_session_id || pose?.value?.mapping_session_id !== state.mapping_session_id) return null;
  const sample = { mapping_session_id: state.mapping_session_id, captured_at: state.motionObservedAt, pose };
  return hasMapPose(sample) ? sample : null;
}

export function mapPose(state, revision, now = Date.now(), lastPreview, lastHeartbeat) {
  const p = state?.preview;
  const waiting = message => ({ message });
  if (state?.state !== 'MAPPING' || !state.potentially_open) return waiting('Chưa có vị trí trực tiếp trong phiên quét.');
  if (!p || p.mapping_session_id !== state.mapping_session_id || String(p.revision) !== String(revision)) return waiting('Đang đồng bộ vị trí với ảnh bản đồ…');
  if (!Array.isArray(p.origin) || p.origin.length !== 3 || ![p.width, p.height, p.resolution, ...p.origin].every(Number.isFinite)
      || p.width <= 0 || p.height <= 0 || p.resolution <= 0) return waiting('Chưa có kích thước bản đồ hợp lệ.');

  const heartbeat = p.frame_id ? mappingHeartbeatPose(state) : null;
  // A mapping heartbeat and the occupancy grid use the same SLAM frame within one session.
  const sources = [p, p.frame_id && lastPreview?.frame_id === p.frame_id ? lastPreview : null,
    heartbeat, p.frame_id ? lastHeartbeat : null]
    .filter(sample => sample?.mapping_session_id === p.mapping_session_id && hasMapPose(sample));
  const observedAt = sample => Date.parse(sample.captured_at) - sample.pose.age_sec * 1000;
  sources.sort((a, b) => observedAt(b) - observedAt(a));
  if (!sources.length) return waiting('Chờ tọa độ TF mới từ robot.');

  const [ox, oy, yaw] = p.origin, c = Math.cos(yaw), s = Math.sin(yaw);
  for (const sample of sources) {
    const value = sample.pose.value, dx = value.x_m - ox, dy = value.y_m - oy;
    const x = (c * dx + s * dy) / p.resolution, y = p.height - (-s * dx + c * dy) / p.resolution;
    if (!(x >= 0 && y >= 0 && x <= p.width && y <= p.height)) continue;
    const clockAge = (now - Date.parse(sample.captured_at)) / 1000;
    const age = Math.max(0, clockAge) + sample.pose.age_sec;
    const live = (sample === p || sample === heartbeat) && clockAge >= -1 && age <= LIVE_AGE_SEC;
    const message = live
      ? 'Robot: X ' + value.x_m.toFixed(2) + ' m · Y ' + value.y_m.toFixed(2) + ' m · Hướng ' + (value.yaw_rad * 180 / Math.PI).toFixed(0) + '°'
      : clockAge < -1 ? 'Vị trí cuối · Đồng hồ thiết bị đang lệch'
      : 'Vị trí cuối ' + Math.ceil(age) + ' giây trước · Chờ tọa độ mới từ robot';
    return { x, y, angle: (yaw - value.yaw_rad) * 180 / Math.PI, width: p.width, height: p.height,
      radius: Math.max(2, Math.min(8, .125 / p.resolution)), live, message };
  }
  return waiting('Robot nằm ngoài ảnh hiện tại; chờ bản đồ mở rộng.');
}
