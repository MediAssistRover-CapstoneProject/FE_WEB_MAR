import test from 'node:test';
import assert from 'node:assert/strict';
import { patrolMapPose, patrolPresentationMatrix } from '../src/features/patrol/patrolMapModel.js';
import { planPatrolPaths } from '../src/features/patrol/patrolPath.js';
import { buildPatrolSimulation, samplePatrolSimulation } from '../src/features/patrol/patrolSimulation.js';
import { jobStatus, jobStopPending } from '../src/features/patrol/patrolModel.js';

const now = Date.parse('2026-11-22T03:00:00Z');
const metadata = { map_id: 'map-1', asset_hash: 'hash-1', frame_id: 'map' };
const geometry = { originXM: 5, originYM: -3, originYawRad: Math.PI / 2, widthM: 10, heightM: 6 };
const fixture = () => ({ robot: { robotId: 'robot-1', currentMapId: 'map-1', mapAssetHash: 'hash-1' }, observedAt: new Date(now).toISOString(), mqttConnected: true, heartbeatFresh: true, latestPose: { robotId: 'robot-1', mapId: 'map-1', xM: 2, yM: 2, yawRad: .3, frameId: 'map', fresh: true, capturedAt: new Date(now - 1000).toISOString() } });

test('published floorplan keeps world positions aligned for non-zero and rotated map origins', () => {
  const [a, b, c, d, e, f] = patrolPresentationMatrix(geometry);
  // World (2,2) is local (5,3) on a map based at (5,-3) and rotated 90 degrees.
  assert.ok(Math.abs(a * 2 + c * -2 + e - 5) < 1e-9);
  assert.ok(Math.abs(b * 2 + d * -2 + f - 3) < 1e-9);
});

test('map marker requires a real matching pose inside the rotated saved raster', () => {
  assert.equal(patrolMapPose(fixture(), metadata, geometry, now)?.live, true);
  for (const change of [
    data => { data.robot.currentMapId = 'other'; },
    data => { data.robot.mapAssetHash = 'other'; },
    data => { data.latestPose.mapId = 'other'; },
    data => { data.latestPose.robotId = 'other'; },
    data => { data.latestPose.frameId = 'odom'; },
    data => { data.latestPose.xM = 50; },
    data => { data.latestPose.yawRad = NaN; },
  ]) { const data = fixture(); change(data); assert.equal(patrolMapPose(data, metadata, geometry, now), null); }
  assert.equal(patrolMapPose({}, metadata, geometry, now), null);
});
test('old or disconnected pose is clearly stale and is never animated as live', () => {
  for (const change of [
    data => { data.latestPose.capturedAt = new Date(now - 16000).toISOString(); },
    data => { data.observedAt = new Date(now - 21000).toISOString(); },
    data => { data.latestPose.fresh = false; },
    data => { data.heartbeatFresh = false; },
    data => { data.mqttConnected = false; },
    data => { data.latestPose.capturedAt = new Date(now + 10000).toISOString(); },
  ]) { const data = fixture(); change(data); assert.equal(patrolMapPose(data, metadata, geometry, now)?.live, false); }
});
test('terminal cancellation displays completed stop separately from a pending physical stop', () => {
  const base = { status: 'CANCELLED', cancelRequestedAt: new Date(now).toISOString() };
  for (const stopStatus of ['CONFIRMED', 'NOT_REQUIRED']) {
    assert.equal(jobStopPending({ ...base, stopStatus }), false);
    assert.equal(jobStatus({ ...base, stopStatus }).label, 'Đã kết thúc');
  }
  assert.equal(jobStopPending({ ...base, stopStatus: 'PENDING' }), true);
  assert.equal(jobStatus({ ...base, stopStatus: 'PENDING' }).label, 'Đang chờ kết thúc an toàn');
  assert.equal(jobStatus({ ...base, stopStatus: 'RECOVERY_REQUIRED' }).label, 'Cần xác nhận dừng');
});

function scan(rows, resolution = 1, origin = {}) {
  const width = rows[0].length, height = rows.length;
  const shades = { '.': 254, '#': 0, '?': 205 };
  return {
    image: { width, height, data: new Uint8ClampedArray(rows.flatMap(row => [...row].flatMap(cell => [...Array(3).fill(shades[cell]), 255]))) },
    map: { originXM: 0, originYM: 0, originYawRad: 0, heightM: height * resolution, widthM: width * resolution, resolutionMPerPixel: resolution, ...origin },
  };
}

test('the patrol path detours through a scanned opening and keeps the exact stop coordinates', () => {
  const { image, map } = scan(['...#...', '...#...', '...#...', '.......', '...?...']);
  const stops = [[1.65, 3.35], [5.27, 3.61]];
  const [path] = planPatrolPaths(image, map, {}, stops, []);
  assert.deepEqual([path[0], path.at(-1)], stops);
  for (const wallEdge of [3, 4]) {
    const crossing = path.findIndex(([x]) => x >= wallEdge);
    assert.ok(crossing > 0);
    const [x, y] = path[crossing - 1], [nextX, nextY] = path[crossing];
    const openingY = y + (nextY - y) * (wallEdge - x) / (nextX - x);
    assert.ok(openingY > 1 && openingY < 2);
  }
});

test('open space uses one straight segment instead of stair steps from the search grid', () => {
  const { image, map } = scan(Array(22).fill('.'.repeat(32)), .1);
  const stops = [[.65, .75], [2.25, 1.35]];
  assert.deepEqual(planPatrolPaths(image, map, {}, stops, []), [stops]);
});

test('a narrow diagonal corridor keeps a straight run between the entry and exit turns', () => {
  const rows = Array.from({ length: 32 }, (_, y) =>
    Array.from({ length: 32 }, (_, x) => Math.abs(y - 8 - x / 2) <= 4 ? '.' : '#').join(''));
  const { image, map } = scan(rows, .05);
  const stops = [[.275, 1.025], [1.375, .475]];
  const [path] = planPatrolPaths(image, map, {}, stops, []);
  assert.deepEqual([path[0], path.at(-1)], stops);
  assert.ok(path.length <= 4, 'no extra zigzags along the corridor');
  for (const [x, y] of path) {
    assert.ok(Math.abs(y + x / 2 - 1.1875) <= .05, 'stay within one cell of the centre line');
  }
});

test('straightening cannot graze the corner of an occupied cell', () => {
  const { image, map } = scan(['.....', '..#..', '.....', '.....', '.....']);
  const stops = [[.5, 4.5], [4.5, .5]];
  const [path] = planPatrolPaths(image, map, {}, stops, []);
  assert.deepEqual([path[0], path.at(-1)], stops);
  // The direct diagonal touches the lower-left corner of the obstacle at (2, 3).
  assert.ok(path.slice(1, -1).some(([x, y]) => Math.abs(x + y - 5) > 1e-9));
});

test('an unknown cell, a thin keep-out and a blocked diagonal each disconnect a leg', () => {
  const corridor = scan(['.?....']);
  const keepOut = [[[2.9, -1], [3, -1], [3, 2], [2.9, 2]]];
  const stops = [[.5, .5], [2.5, .5], [4.5, .5], [5.5, .5]];
  assert.deepEqual(planPatrolPaths(corridor.image, corridor.map, { free_thresh: .25 }, stops, keepOut), [null, null, stops.slice(2)]);
  const corner = scan(['.#', '#.']);
  assert.deepEqual(planPatrolPaths(corner.image, corner.map, {}, [[.5, 1.5], [1.5, .5]], []), [null]);
  assert.deepEqual(planPatrolPaths(corridor.image, corridor.map, {}, [stops[0], null, stops[3]], []), [null, null]);
});

test('saved-map yaw is applied to both stops and keep-out cells', () => {
  const { image, map } = scan(['.....', '.....', '.....'], 1, { originXM: 10, originYM: -4, originYawRad: Math.PI / 2 });
  const stops = [[8.5, -3.5], [8.5, .5]];
  const keepOut = [[[8.3, -1.8], [8.7, -1.8], [8.7, -1.2], [8.3, -1.2]]];
  const [path] = planPatrolPaths(image, map, {}, stops, keepOut);
  assert.deepEqual([path[0], path.at(-1)], stops);
  assert.ok(path.some(([x]) => Math.abs(x - 8.5) > .9));
});

test('inflation steers a path away from a wall even when the straight line is open', () => {
  const { image, map } = scan(['############', '............', '............', '............', '............', '............', '............', '............', '............'], .1);
  const [path] = planPatrolPaths(image, map, {}, [[.15, .75], [1.05, .75]], []);
  assert.ok(path.some(([, y]) => y <= .55));
});

test('simulation follows each segment, visits the stop, and starts the next leg in order', () => {
  const plan = buildPatrolSimulation([[[0, 0], [2, 0], [2, 1]], [[2, 1], [1, 1]]]);
  const [first, second] = plan.legs;
  assert.equal(first.travelMs, 3 * second.travelMs);
  assert.deepEqual(samplePatrolSimulation(plan, first.travelMs / 3).pose, { xM: 1, yM: 0, yawRad: 0 });
  assert.deepEqual(samplePatrolSimulation(plan, first.travelMs * 5 / 6).pose, { xM: 2, yM: 0.5, yawRad: Math.PI / 2 });
  assert.deepEqual(samplePatrolSimulation(plan, first.arriveMs + 1), {
    legIndex: 0, progress: 1, visited: 2, arrived: true, pose: { xM: 2, yM: 1, yawRad: Math.PI / 2 },
  });
  assert.equal(samplePatrolSimulation(plan, second.startMs).legIndex, 1);
  assert.deepEqual(samplePatrolSimulation(plan, plan.durationMs), {
    legIndex: 1, progress: 1, visited: 3, arrived: true, pose: { xM: 1, yM: 1, yawRad: Math.PI },
  });
});

test('simulation handles repeated coordinates and reduced motion, and never skips a blocked leg', () => {
  const samePoint = [[1, 2], [1, 2]];
  const move = [[1, 2], [3, 2]];
  assert.equal(buildPatrolSimulation([samePoint, null, move]), null);
  const plan = buildPatrolSimulation([samePoint, move]);
  assert.equal(samplePatrolSimulation(plan, 0).visited, 2);
  const [same, travelling] = plan.legs;
  assert.equal(same.travelMs, 0);
  const held = samplePatrolSimulation(plan, travelling.startMs + travelling.travelMs / 2, true);
  assert.deepEqual(held.pose, { xM: 1, yM: 2, yawRad: 0 });
  assert.equal(held.progress, 0);
  assert.equal(samplePatrolSimulation(plan, plan.durationMs, true).visited, 3);
});
