import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutMapLabels } from '../src/features/operations/mapLabelLayout.js';

const label = (id, kind, text, x, y, width = 86) => ({ id, kind, text, x, y, width, height: 20 });

test('a room takes precedence over its nearby destination alias, while distant rooms of the same name remain labelled', () => {
  const labels = [
    { ...label('point', 'endpoint', 'CẤP CỨU', 82, 62), radius: 9 },
    label('room-1', 'room', 'Phòng cấp cứu', 80, 60),
    label('room-2', 'room', 'Phòng cấp cứu', 260, 60),
  ];
  const positions = layoutMapLabels(labels, 350, 130);
  assert.deepEqual([...positions.keys()], ['room-1', 'room-2']);
  assert.ok(positions.get('room-1').top + 20 <= 62 - 9);
});

test('moving a room name away from its linked pin keeps one caption, while a distinct destination keeps its own name', () => {
  const room = { ...label('room', 'room', 'Phòng X quang', 90, 30), endpointId: 'x-ray' };
  const pin = { ...label('pin', 'endpoint', 'X quang', 220, 110), endpointId: 'x-ray' };
  const positions = layoutMapLabels([pin, room], 350, 160);
  assert.deepEqual([...positions.keys()], ['room']);
  assert.ok(layoutMapLabels([room, { ...pin, text: 'Cửa nhận kết quả' }], 350, 160).has('pin'));
  assert.ok(layoutMapLabels([pin, { ...room, x: -100 }], 350, 160).has('pin'));
});

test('tightly packed labels keep a gap or yield space, with the dedicated label placed first', () => {
  const labels = Array.from({ length: 12 }, (_, i) => label('point-' + i, 'endpoint', 'Điểm ' + i, 77 + i % 3, 40));
  labels.push(label('landmark', 'label', 'Lối ra', 77, 40));
  const positions = layoutMapLabels(labels, 160, 80);
  assert.ok(positions.has('landmark'));
  assert.ok(positions.size < labels.length);
  const placed = [...positions.values()];
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
    const a = placed[i], b = placed[j];
    assert.ok(a.left + 86 + 4 <= b.left || b.left + 86 + 4 <= a.left || a.top + 20 + 4 <= b.top || b.top + 20 + 4 <= a.top);
  }
});

test('mobile edge labels stay inside the viewport, and panned or oversized labels are omitted', () => {
  const labels = [
    label('corner', 'room', 'Kho', 318, 2), label('outside', 'room', 'Kho B', 321, 2),
    label('large', 'room', 'Phòng quá dài', 100, 60, 700), label('nan', 'room', 'A', NaN, 30),
  ];
  const positions = layoutMapLabels(labels, 320, 100);
  assert.deepEqual([...positions.keys()], ['corner']);
  const { left, top } = positions.get('corner');
  assert.ok(left >= 4 && left + 86 <= 316 && top >= 4 && top + 20 <= 96);
  assert.equal(layoutMapLabels(labels, 0, 0).size, 0);
});

test('reserved robot and goal markers stay clear of labels without receiving labels of their own', () => {
  const labels = [label('room', 'room', 'Cấp cứu', 80, 60)];
  const roomOnly = layoutMapLabels(labels, 180, 120);
  assert.deepEqual(roomOnly.get('room'), { left: 37, top: 50 });
  const withRobot = layoutMapLabels(labels, 180, 120, [{ x: 80, y: 60, radius: 13 }]);
  assert.equal(withRobot.size, 1);
  assert.ok(withRobot.get('room').top + 20 <= 60 - 13);
  assert.equal(layoutMapLabels(labels, 180, 120, [{ x: 80, y: 60, radius: 70 }]).size, 0);
});

test('a label tangent to a fractional pin keeps its first valid placement', () => {
  const point = { ...label('point', 'endpoint', 'Quầy thuốc', 90.1, 90.1, 84.31), height: 19, radius: 5.1 };
  const box = layoutMapLabels([point], 280, 250).get(point.id);
  assert.ok(box);
  assert.ok(Math.abs(point.y - (box.top + point.height) - (point.radius + 4)) < 1e-7);
});

test('zoomed markers extend placement distance only for room anchors inside the marker', () => {
  const room = label('room', 'room', 'Khu nội trú', 145.2, 90.1);
  const pin = { x: room.x, y: room.y, radius: 35.3 };
  const box = layoutMapLabels([room], 320, 200, [pin]).get(room.id);
  assert.ok(box);
  assert.ok(Math.abs(room.y - (box.top + room.height) - (pin.radius + 4)) < 1e-7);

  const nearEdge = { ...room, y: 6 };
  assert.equal(layoutMapLabels([nearEdge], 320, 155, [{ x: nearEdge.x, y: 38, radius: 30 }]).size, 0);
});
