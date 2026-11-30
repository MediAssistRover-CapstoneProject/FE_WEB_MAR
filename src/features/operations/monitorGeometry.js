import { mapGeometry } from '../facility/mapCoordinates.js';
import { setupContext, setupLivePose } from '../robotOperations/robotSetup.js';

// Image coordinates refer to cell centres. SVG coordinates refer to cell edges.
function projectToImage(point, metadata) {
  if (!point || !metadata || ![point.xM, point.yM].every(Number.isFinite)) return null;
  const matrix = metadata.pixel_center_to_map;
  if (!Array.isArray(matrix?.[0]) || !Array.isArray(matrix[1])) return null;
  const [[a, b, tx], [c, d, ty]] = matrix;
  const det = a * d - b * c;
  if (![a, b, c, d, tx, ty, det].every(Number.isFinite) || Math.abs(det) < 1e-12) return null;
  const dx = point.xM - tx, dy = point.yM - ty;
  const x = (d * dx - b * dy) / det + .5;
  const y = (-c * dx + a * dy) / det + .5;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

export function imagePoint(point, metadata) {
  const pixel = projectToImage(point, metadata);
  return pixel && pixel.x >= 0 && pixel.y >= 0 && pixel.x <= metadata.width_px && pixel.y <= metadata.height_px ? pixel : null;
}

// A zone can cross the raster boundary even when none of its vertices is inside.
function clipEdge(points, distance) {
  const clipped = [];
  let previous = points.at(-1);
  for (const point of points) {
    const from = distance(previous), to = distance(point);
    if (from * to < 0) {
      const t = from / (from - to);
      clipped.push({ x: previous.x + t * (point.x - previous.x), y: previous.y + t * (point.y - previous.y) });
    }
    if (to >= 0) clipped.push(point);
    previous = point;
  }
  return clipped;
}

export function imagePolygon(vertices, metadata) {
  const pixels = vertices.map(([xM, yM]) => projectToImage({ xM, yM }, metadata));
  if (pixels.length < 3 || pixels.some(point => !point)) return [];
  const edges = [p => p.x, p => metadata.width_px - p.x, p => p.y, p => metadata.height_px - p.y];
  return edges.reduce(clipEdge, pixels);
}

export function freshMonitorPose(snapshot, now = Date.now()) {
  const pose = snapshot?.latestPose;
  const age = now - Date.parse(pose?.capturedAt);
  return snapshot?.mqttConnected && snapshot?.heartbeatFresh && pose?.fresh === true
    && Number.isFinite(pose.yawRad) && pose.frameId === 'map' && pose.mapId === snapshot.robot?.currentMapId
    && Number.isFinite(age) && age >= -1000 && age <= 5000 ? pose : null;
}

export function monitorPoseScope(snapshot, metadata, job) {
  return JSON.stringify([setupContext(snapshot), metadata?.map_id, metadata?.asset_hash, metadata?.frame_id, job?.jobId]);
}

export function monitorPoseView(memory, { snapshot, livePose, metadata, job, fresh, now = Date.now(), serverNow = now }) {
  const scope = monitorPoseScope(snapshot, metadata, job);
  if (memory?.scope !== scope) memory = null;
  const session = snapshot?.navigationSession;
  const closed = ['NONE', 'CLOSED', 'EXPIRED'].includes(session?.state)
    || !!session?.expiresAt && !(Date.parse(session.expiresAt) > serverNow);
  if (closed || !metadata) return { memory: null, pose: null, live: false, ageMs: null };
  let live = null;
  if (fresh && snapshot?.mqttConnected && snapshot.heartbeatFresh && metadata?.map_id === snapshot.robot?.currentMapId
    && (!snapshot.navigationSession?.expiresAt || Date.parse(snapshot.navigationSession.expiresAt) > serverNow)
    && snapshot.robot.mapAssetHash?.toLowerCase() === metadata.asset_hash?.toLowerCase()) {
    try { live = setupLivePose(livePose, snapshot, { mapId: metadata.map_id, metadata, geometry: mapGeometry(metadata) }, now); } catch { /* Await complete metadata. */ }
  }
  const sqlCandidate = fresh && (!session?.state || session.state === 'READY') ? freshMonitorPose(snapshot, serverNow) : null;
  const sql = sqlCandidate && (!sqlCandidate.robotId || sqlCandidate.robotId === snapshot.robot?.robotId)
    && sqlCandidate.mapId === metadata?.map_id && sqlCandidate.frameId === metadata?.frame_id
    && (!snapshot.robot.mapAssetHash || snapshot.robot.mapAssetHash.toLowerCase() === metadata.asset_hash?.toLowerCase()) ? sqlCandidate : null;
  const candidate = live || sql;
  const pose = candidate && (!memory || Date.parse(candidate.capturedAt) >= Date.parse(memory.capturedAt)) ? candidate : null;
  if (pose && imagePoint(pose, metadata) && (!pose.jobId || !job || pose.jobId === job.jobId)) {
    memory = { scope, pose, capturedAt: pose.capturedAt };
    return { memory, pose, live: true, ageMs: Math.max(0, serverNow - Date.parse(pose.capturedAt)) };
  }
  const ageMs = serverNow - Date.parse(memory?.capturedAt);
  if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > 60000) return { memory: null, pose: null, live: false, ageMs: null };
  return { memory, pose: memory.pose, live: false, ageMs };
}

export function matchingPlan(snapshot, metadata, job) {
  const plan = snapshot?.navigationPlan;
  return snapshot?.mqttConnected === true && snapshot?.heartbeatFresh === true && job?.status === 'RUNNING' && plan?.jobId === job.jobId
    && plan.jobId === snapshot.activeJobId && plan.jobStepId === snapshot.selectedJobStepId
    && plan.sessionId === snapshot.navigationSession?.sessionId
    && plan.mapId === metadata?.map_id && plan.mapAssetHash === metadata?.asset_hash
    && plan.frameId === 'map' && Array.isArray(plan.points) ? plan : null;
}
