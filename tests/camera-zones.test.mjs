import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraZoneStatus, defaultCalibration, parseCalibration, projectCameraZones } from '../src/features/media/cameraZones.js';

const origin = { xM: 0, yM: 0, yawRad: 0 };
const front = [[1, .2], [1, -.2], [2, -.2], [2, .2]];
const calibration = { ...defaultCalibration, heightCm: 20, hfovDeg: 90 };
function project(points = front, pose = origin, settings = {}) {
  return projectCameraZones([{ type: 'KEEP_OUT', points }], pose, { ...calibration, ...settings }, 750)[0]?.points ?? [];
}
const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-6, value + ' ≠ ' + expected);

test('level camera projects +Y to the left and a more distant edge closer to the horizon', () => {
  const [a, b, c, d] = project();
  near(a.x, 400); near(a.y, 475);
  near(b.x, 600); near(b.y, 475);
  near(c.x, 550); near(c.y, 425);
  near(d.x, 450); near(d.y, 425);
});

test('the same floor footprint follows the robot in world metres at a quarter turn', () => {
  const pose = { xM: 12, yM: -3, yawRad: Math.PI / 2 };
  const turned = project(front.map(([x, y]) => [12 - y, -3 + x]), pose);
  assert.equal(turned.length, 4);
  project().forEach((p, index) => {
    near(turned[index].x, p.x);
    near(turned[index].y, p.y);
  });
  assert.deepEqual(project(front, { ...origin, yawRad: Math.PI }), []);
  assert.deepEqual(project(front.map(([x, y]) => [x, y + 10])), []);
});

test('a polygon straddling the lens is clipped before perspective division and stays inside the video', () => {
  const crossing = [[-1, -5], [2, -5], [2, 5], [-1, 5]];
  const points = project(crossing);
  assert.equal(points.length, 4);
  near(Math.min(...points.map(p => p.x)), 0);
  near(Math.max(...points.map(p => p.x)), 1000);
  near(Math.min(...points.map(p => p.y)), 425);
  near(Math.max(...points.map(p => p.y)), 750);
  assert.deepEqual(project(crossing, origin, { pitchDeg: -45 }), []);
  assert.deepEqual(project([[1, 0], [1, 0], [1, 0]]), []);
});

test('calibration respects mounting offsets, rightward rotation, height, downward pitch and field of view', () => {
  const [a] = project(front, origin, { rightCm: 10, forwardCm: 50 });
  near(a.x, 200); near(a.y, 575);
  const [b] = project(front.map(([x, y]) => [y, -x]), origin, { yawDeg: 90 });
  near(b.x, 400); near(b.y, 475);
  near(project(front, origin, { pitchDeg: Math.atan(.2) * 180 / Math.PI })[0].y, 375);
  near(project(front, origin, { heightCm: 30 })[0].y, 525);
  assert.ok(project(front, origin, { hfovDeg: 65 })[0].x < 400);
});

test('blank or invalid calibration and missing pose or video dimensions cannot draw a region', () => {
  assert.equal(parseCalibration(null), null);
  assert.equal(parseCalibration({ ...calibration, forwardCm: '' }), null);
  assert.equal(parseCalibration({ ...calibration, heightCm: '18.5' }).heightCm, 18.5);
  for (const value of [Infinity, NaN, false, null, 0, -1, 180, ' ']) {
    assert.deepEqual(project(front, origin, { hfovDeg: value }), []);
  }
  assert.deepEqual(project(front, null), []);
  assert.deepEqual(project(front, { ...origin, yawRad: NaN }), []);
  assert.deepEqual(projectCameraZones([{ points: front }], origin, calibration, 0), []);
});

test('camera requires fresh zone data, matching session and live pose even when the map retains its marker', () => {
  const hash = 'a'.repeat(64);
  const context = {
    auto: true, robotId: 'mar', meta: { map_id: 'm', frame_id: 'map', asset_hash: hash },
    snapshot: { robot: { robotId: 'mar', currentMapId: 'm' }, navigationSession: { mapId: 'm', mapAssetHash: hash } },
    currentZones: { receivedAt: 10000 }, view: { live: true, pose: origin, ageMs: 100 }, now: 12000,
  };
  assert.equal(cameraZoneStatus(context), '');
  for (const patch of [
    { auto: false }, { robotId: 'other' }, { mapError: 'offline' }, { currentZones: null },
    { currentZones: { error: true } }, { now: 101000 }, { meta: null },
    { view: { ...context.view, live: false } }, { view: { ...context.view, ageMs: 5100 } },
    { snapshot: { ...context.snapshot, navigationSession: { mapId: 'other' } } },
    { snapshot: { ...context.snapshot, navigationSession: { mapAssetHash: 'b'.repeat(64) } } },
  ]) assert.ok(cameraZoneStatus({ ...context, ...patch }));
});
