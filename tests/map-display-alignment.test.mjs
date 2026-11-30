import test from 'node:test';
import assert from 'node:assert/strict';
import { featureAlignment, geometryDisplay, imageAlignment, nearestAlignment } from '../src/features/facility/mapDisplayAlignment.js';

const near = (a, b, epsilon = 1e-6) => assert.ok(Math.abs(a - b) < epsilon, `${a} != ${b}`);
test('each map gets its own wall angle, preserving the nearest manual quarter turn', () => {
  for (const angle of [-37.6, -19.9, 0, 28.3, 44]) {
    const r = angle * Math.PI / 180;
    const features = [{ type: 'WALL', points: [{ x: 2, y: 2 }, { x: 2 + 3 * Math.cos(r), y: 2 - 3 * Math.sin(r) }] }];
    near(featureAlignment(features), -angle);
    near(featureAlignment(features, 90), 90 - angle);
    assert.equal(featureAlignment([{ type: 'LABEL', points: features[0].points }]), null);
    assert.equal(featureAlignment([{ type: 'CORRIDOR', points: features[0].points }]), null);
  }
  assert.equal(nearestAlignment(null), null);
  near(nearestAlignment(-37.6, -127), -127.6);
});

function scan(angle, noise = false) {
  const width = 256, height = 256, data = new Uint8ClampedArray(width * height * 4);
  const r = angle * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const dx = x - 128, dy = y - 128, a = c * dx + s * dy, b = -s * dx + c * dy;
    const room = Math.abs(a) < 77 && Math.abs(b) < 64;
    const wall = room && (Math.abs(a) > 73 || Math.abs(b) > 60 || Math.abs(a - 20) < 2 && b < 20 || Math.abs(b + 10) < 2 && a < 45);
    const shade = wall || noise && (x * 911 + y * 73) % 431 === 0 ? 0 : room ? 254 : 205;
    const i = (y * width + x) * 4; data[i] = data[i + 1] = data[i + 2] = shade; data[i + 3] = 255;
  }
  return { data, width, height };
}
test('scanned wall detection corrects several angles with unknown background and speckle', () => {
  for (const angle of [-37.6, -19.9, 0, 28.3, 44]) near(imageAlignment(scan(angle, true)), -angle, .7);
  const empty = scan(0); empty.data.fill(255);
  assert.equal(imageAlignment(empty), null);
  assert.equal(imageAlignment({ width: 1, height: 1, data: new Uint8Array(4) }), null);
});

test('display rotation accounts for ROS origin yaw and fits corners without scaling either axis', () => {
  for (const yaw of [0, .4, -1.2]) for (const rotation of [-37.6, 0, 90]) {
    const map = { widthM: 8, heightM: 4, originXM: -3, originYM: 2, originYawRad: yaw };
    const before = structuredClone(map), view = geometryDisplay(map, rotation);
    const r = view.angle * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    const rotated = view.corners.map(([x, y]) => [view.center[0] + c * (x - view.center[0]) - s * (y - view.center[1]), view.center[1] + s * (x - view.center[0]) + c * (y - view.center[1])]);
    near(Math.hypot(rotated[1][0] - rotated[0][0], rotated[1][1] - rotated[0][1]), 8);
    near(Math.hypot(rotated[2][0] - rotated[1][0], rotated[2][1] - rotated[1][1]), 4);
    for (const [x, y] of rotated) {
      assert.ok(x >= view.x - 1e-8 && x <= view.x + view.width + 1e-8);
      assert.ok(y >= view.y - 1e-8 && y <= view.y + view.height + 1e-8);
      // Inverse transform is the one used when placing and dragging endpoints/zones.
      const dx = x - view.center[0], dy = y - view.center[1];
      const world = [view.center[0] + c * dx + s * dy, view.center[1] - s * dx + c * dy];
      assert.ok(view.corners.some(p => Math.hypot(p[0] - world[0], p[1] - world[1]) < 1e-8));
    }
    assert.deepEqual(map, before);
  }
});
