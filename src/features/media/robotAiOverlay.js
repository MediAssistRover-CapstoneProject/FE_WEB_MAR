export const AI_OVERLAY_TOPIC = 'mar.ai.overlay.v1';
export const AI_OVERLAY_IDLE_MS = 3000;
const states = new Set(['PERSON', 'OBSERVING', 'SUSPECTED_FALL', 'PERSON_ON_FLOOR']);
const JOINT_COUNT = 17;
// COCO-17 joint ids. A missing endpoint breaks just the affected segments.
const bones = [
  [0, 1], [1, 3], [3, 5], [0, 2], [2, 4], [4, 6], // face
  [5, 7], [7, 9], [6, 8], [8, 10],               // arms
  [5, 6], [5, 11], [6, 12], [11, 12],             // torso
  [11, 13], [13, 15], [12, 14], [14, 16],         // legs
];

function drawSkeleton(context, joints, frame) {
  if (!Array.isArray(joints) || joints.length > JOINT_COUNT) return 0;
  const points = new Map();
  for (const joint of joints) {
    if (!Array.isArray(joint) || joint.length !== 3) continue;
    const [id, x, y] = joint;
    if (!Number.isInteger(id) || id < 0 || id >= JOINT_COUNT ||
        !Number.isFinite(x) || x < 0 || x > 1 || !Number.isFinite(y) || y < 0 || y > 1) continue;
    // The robot normalizes points against the whole frame, not the person's box.
    points.set(id, [frame.left + x * frame.width, frame.top + y * frame.height]);
  }
  if (!points.size) return 0;
  context.strokeStyle = '#28cce6';
  context.beginPath();
  for (const [from, to] of bones) {
    if (points.has(from) && points.has(to)) {
      context.moveTo(...points.get(from));
      context.lineTo(...points.get(to));
    }
  }
  context.stroke();
  context.fillStyle = '#ffd85d';
  for (const [x, y] of points.values()) {
    context.beginPath();
    context.arc(x, y, 3, 0, 2 * Math.PI);
    context.fill();
  }
  return points.size;
}

// Same display contract as media-call.html. Optional AI data cannot affect video
// or authorize any incident action, and must come from this session's robot.
export function decodeRobotAiOverlay(payload, participant, topic, session, sequence = 0, now = performance.now()) {
  if (topic !== AI_OVERLAY_TOPIC || !session?.robotId || !session.sessionId
    || participant?.identity !== `robot-${session.robotId}`
    || !ArrayBuffer.isView(payload) || !payload.byteLength || payload.byteLength > 1200) return null;
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload));
    if (!value || value.v !== 1 || value.media_session_id !== session.sessionId
      || !Number.isSafeInteger(value.seq) || value.seq <= sequence
      || !Number.isInteger(value.width) || value.width < 32 || value.width > 640
      || !Number.isInteger(value.height) || value.height < 32 || value.height > 640
      || !['OK', 'PAUSED', 'DEGRADED'].includes(value.status)
      || !Array.isArray(value.detections) || value.detections.length > 8) return null;
    for (const detection of value.detections) {
      if (!detection || !Array.isArray(detection.bbox) || detection.bbox.length !== 4
        || detection.bbox.some(n => typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1)
        || detection.bbox[2] <= 0 || detection.bbox[3] <= 0
        || detection.bbox[0] + detection.bbox[2] > 1.0002 || detection.bbox[1] + detection.bbox[3] > 1.0002
        || typeof detection.confidence !== 'number' || !Number.isFinite(detection.confidence)
        || detection.confidence < 0 || detection.confidence > 1 || !states.has(detection.state)
        || (detection.track_id !== null && (!Number.isSafeInteger(detection.track_id) || detection.track_id < 0 || detection.track_id > 1e9))
        || (detection.distance_m !== undefined && (typeof detection.distance_m !== 'number'
          || !Number.isFinite(detection.distance_m) || detection.distance_m <= 0))) return null;
    }
    return { ...value, receivedAt: now };
  } catch { return null; }
}

export function drawRobotAiOverlay(canvas, video, overlay, {
  live, enabled = true, jointsEnabled = true, now = performance.now(), pixelRatio = 1,
} = {}) {
  const context = canvas.getContext('2d');
  if (!context) return 'Chưa thể hiển thị khung nhận diện.';
  const w = video.clientWidth, h = video.clientHeight, scale = Math.min(pixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
  }
  context.setTransform(scale, 0, 0, scale, 0, 0); context.clearRect(0, 0, w, h);
  if (!live) return 'Chờ camera và kết quả nhận diện mới.';
  if (!overlay) return 'Đang chờ dữ liệu nhận diện từ robot.';
  // Receipt time avoids clock skew between the robot and the viewer.
  const age = now - overlay.receivedAt;
  if (age < 0 || age > AI_OVERLAY_IDLE_MS) return 'Đang chờ kết quả nhận diện mới; video vẫn hoạt động.';
  if (overlay.status !== 'OK') return overlay.status === 'PAUSED'
    ? 'Nhận diện đang tạm nhường tác vụ ưu tiên.' : 'Chưa nhận được kết quả AI; video vẫn hoạt động.';
  if (!video.videoWidth || !video.videoHeight) return 'Đang chờ kích thước hình camera.';
  if (Math.abs(video.videoWidth / video.videoHeight - overlay.width / overlay.height) > .02)
    return 'Kích thước ảnh nhận diện chưa khớp camera.';
  if (!enabled) return 'Đã tắt khung nhận diện.';
  const fit = Math.min(w / video.videoWidth, h / video.videoHeight);
  const width = video.videoWidth * fit, height = video.videoHeight * fit;
  const frame = { width, height, left: (w - width) / 2, top: (h - height) / 2 };
  let dolls = 0, withJoints = 0;
  context.lineWidth = 2;
  for (const detection of overlay.detections) {
    const [x, y, bw, bh] = detection.bbox;
    const left = frame.left + x * width, top = frame.top + y * height;
    if (jointsEnabled && drawSkeleton(context, detection.joints, frame)) withJoints++;
    const color = detection.state === 'PERSON' ? '#35d98b' : detection.state === 'OBSERVING' ? '#ffda65' : '#ff6060';
    context.strokeStyle = color; context.strokeRect(left, top, bw * width, bh * height);
    if (detection.subject === 'DOLL') dolls++;
  }
  const count = overlay.detections.length, people = count - dolls;
  const status = [];
  if (!count) status.push('Chưa nhận diện người');
  if (people) status.push(`${people} người`);
  if (dolls) status.push(`${dolls} mô hình Ken`);
  if (jointsEnabled && count && !withJoints) status.push('Chưa có dữ liệu khớp');
  status.push(`cập nhật ${(age / 1000).toFixed(1)} giây trước`);
  return status.join(' · ');
}
