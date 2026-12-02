import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRoomLabel, featureCenter, insideMap, localToWorld, newFeature, pointInRoom, presentationIssues, rectangle, roomLabelPosition, svgPoint, worldToLocal } from '../src/features/facility/mapPresentation.js';

const source = { widthM: 10, heightM: 6, originXM: -3.4, originYM: 5.2, originYawRad: Math.PI / 3 };
test('rotated ROS coordinates and top-left SVG stay aligned', () => {
  const local = { x: 2.5, y: 4.5 };
  const world = localToWorld(local, source), back = worldToLocal(world, source);
  assert.ok(Math.abs(back.x - local.x) < 1e-10);
  assert.ok(Math.abs(back.y - local.y) < 1e-10);
  assert.deepEqual(svgPoint(local, source), { x: 2.5, y: 1.5 });
});
test('drag rectangles work in either direction and reject zero-area or outside geometry', () => {
  const points = rectangle({ x: 4, y: 4 }, { x: 1, y: 1 });
  assert.deepEqual(points, rectangle({ x: 1, y: 1 }, { x: 4, y: 4 }));
  const room = newFeature('ROOM', points, source);
  const doc = { schemaVersion: 1, backgroundColor: '#ffffff', features: [room] };
  assert.deepEqual(presentationIssues(doc, source), []);
  assert.ok(presentationIssues({ ...doc, features: [{ ...room, points: rectangle({ x: 1, y: 1 }, { x: 1, y: 4 }) }] }, source).length);
  assert.equal(insideMap({ x: 11, y: 0 }, source), false);
  assert.equal(insideMap({ x: Number.NaN, y: 0 }, source), false);
});

test('custom room label anchors stay within concave rooms and preserve default labels in older documents', () => {
  const points = [[0,0],[4,0],[4,1],[1,1],[1,4],[0,4],[0,0]].map(([x,y]) => ({ x, y }));
  const room = newFeature('ROOM', points, source);
  const notch = { x: 3, y: 2 }, edge = { x: 3, y: 1 }, custom = { x: .4, y: 2.8 };
  assert.equal(pointInRoom(notch, points), false);
  assert.equal(pointInRoom(edge, points), true);
  assert.equal(pointInRoom(featureCenter(room), points), false);
  assert.equal(pointInRoom(roomLabelPosition(room), points), true);
  assert.deepEqual(roomLabelPosition({ ...room, labelPosition: custom }), custom);
  assert.deepEqual(clampRoomLabel(notch, points), edge);
  assert.deepEqual(clampRoomLabel({ x: -1e-12, y: 2 }, points), { x: 0, y: 2 });
  assert.equal(clampRoomLabel(custom, []), null);
  assert.equal(clampRoomLabel({ x: NaN, y: 1 }, points), null);
  const simpleRoom = { ...room, points: rectangle({ x: 0, y: 0 }, { x: 2, y: 4 }) };
  assert.deepEqual(roomLabelPosition(simpleRoom), { x: 1, y: 2 });
  const document = position => ({ schemaVersion: 1, features: [{ ...room, labelPosition: position }] });
  assert.deepEqual(presentationIssues(document(edge), source), []);
  assert.ok(presentationIssues(document(notch), source).length);
});
