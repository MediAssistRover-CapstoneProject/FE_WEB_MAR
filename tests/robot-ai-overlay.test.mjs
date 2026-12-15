import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_OVERLAY_TOPIC, decodeRobotAiOverlay, drawRobotAiOverlay } from '../src/features/media/robotAiOverlay.js';

const session = { robotId: 'robot-1', sessionId: 'session-1' };
const participant = { identity: 'robot-robot-1' };
const detection = () => ({ bbox: [.1, .2, .3, .5], confidence: .92, state: 'PERSON', track_id: 7, distance_m: 1.8 });
const packet = (patch = {}) => ({ v: 1, media_session_id: session.sessionId, seq: 1, width: 320, height: 240, status: 'OK', detections: [detection()], ...patch });
const encode = value => new TextEncoder().encode(JSON.stringify(value));
const decode = (value, sequence = 0) => decodeRobotAiOverlay(encode(value), participant, AI_OVERLAY_TOPIC, session, sequence, 1000);

test('overlay accepts authenticated session data and uses viewer receipt time', () => {
  const value = decode(packet());
  assert.equal(value.receivedAt, 1000);
  assert.deepEqual(value.detections, [detection()]);
  assert.equal(decode(packet(), 1), null, 'a replay cannot refresh the overlay lifetime');
  assert.equal(decode(packet({ seq: 0 })), null);
  assert.equal(decode(packet({ seq: 2 }), 1).seq, 2);
});

test('another robot, participant, session or topic cannot draw on this video', () => {
  const bytes = encode(packet());
  assert.equal(decodeRobotAiOverlay(bytes, { identity: 'staff-robot-1' }, AI_OVERLAY_TOPIC, session), null);
  assert.equal(decodeRobotAiOverlay(bytes, { identity: 'robot-other' }, AI_OVERLAY_TOPIC, session), null);
  assert.equal(decodeRobotAiOverlay(bytes, participant, 'another-topic', session), null);
  assert.equal(decode(packet({ media_session_id: 'another-session' })), null);
  assert.equal(decodeRobotAiOverlay(bytes, participant, AI_OVERLAY_TOPIC, null), null);
});

test('malformed and oversized packets and invalid detections are ignored', () => {
  for (const value of [null, {}, packet({ width: 0 }), packet({ height: 641 }), packet({ seq: 1.2 }),
    packet({ status: 'OTHER' }), packet({ detections: Array(9).fill(detection()) }),
    ...[{ bbox: [.9, 0, .3, .2] }, { bbox: [0, 0, 0, .2] }, { confidence: '0.9' }, { confidence: 2 },
      { state: '<script>' }, { track_id: -1 }, { distance_m: 0 }].map(patch => packet({ detections: [{ ...detection(), ...patch }] }))]) {
    assert.equal(decode(value), null);
  }
  for (const bytes of [new Uint8Array(1201), new Uint8Array([0xff]), new TextEncoder().encode('{bad'), 'not bytes'])
    assert.equal(decodeRobotAiOverlay(bytes, participant, AI_OVERLAY_TOPIC, session), null);
});

function drawing() {
  const boxes = [], joints = [], bones = [];
  const context = { setTransform() {}, clearRect() { boxes.length = joints.length = bones.length = 0; },
    beginPath() {}, stroke() {}, fill() {},
    moveTo(x, y) { this.origin = [x, y]; },
    lineTo(x, y) { bones.push([this.origin, [x, y]]); },
    arc(x, y) { joints.push([x, y]); },
    strokeRect(...box) { boxes.push({ box, color: this.strokeStyle }); },
    fillRect() { assert.fail('Detection labels must not obscure the camera with a background'); },
    fillText() { assert.fail('Detection labels must not be drawn on the camera'); } };
  return { canvas: { width: 0, height: 0, getContext: () => context }, boxes, joints, bones };
}
const video = { clientWidth: 640, clientHeight: 480, videoWidth: 1280, videoHeight: 720 };
const wideOverlay = () => decode(packet({ width: 320, height: 180 }));

test('boxes align with object-fit contain and high DPI', () => {
  const f = drawing();
  drawRobotAiOverlay(f.canvas, video, wideOverlay(), { live: true, now: 1000, pixelRatio: 3 });
  assert.deepEqual(f.boxes[0], { box: [64, 132, 192, 180], color: '#35d98b' });
  assert.equal(f.canvas.width, 1280); assert.equal(f.canvas.height, 960);
});

const poseOverlay = (...poses) => decode(packet({
  width: 320, height: 180,
  detections: poses.map((joints, i) => ({ ...detection(), track_id: i, joints })),
}));

test('COCO-17 points use the fitted frame, not the box, and never link across people', () => {
  const f = drawing();
  const overlay = poseOverlay([[5, .25, .25], [7, .25, .5], [9, .375, .5]], [[6, .75, .25], [10, .75, .5]]);
  drawRobotAiOverlay(f.canvas, video, overlay, { live: true, now: 1000, pixelRatio: 2 });
  assert.deepEqual(f.joints, [[160, 150], [160, 240], [240, 240], [480, 150], [480, 240]]);
  assert.deepEqual(f.bones, [[[160, 150], [160, 240]], [[160, 240], [240, 240]]]);
  assert.equal(f.boxes.length, 2);
  drawRobotAiOverlay(f.canvas, video, overlay, { live: true, now: 1100, jointsEnabled: false });
  assert.equal(f.boxes.length, 2);
  assert.equal(f.joints.length + f.bones.length, 0);
});

test('a complete pose has 18 segments and is removed by a box-only frame or stale data', () => {
  const f = drawing();
  const pose = poseOverlay(Array.from({ length: 17 }, (_, id) => [id, id / 16, .5]));
  for (const [overlay, now] of [[wideOverlay(), 1100], [pose, 4001]]) {
    drawRobotAiOverlay(f.canvas, video, pose, { live: true, now: 1000 });
    assert.equal(f.joints.length, 17);
    assert.equal(f.bones.length, 18);
    drawRobotAiOverlay(f.canvas, video, overlay, { live: true, now });
    assert.equal(f.joints.length + f.bones.length, 0);
  }
});

test('invalid optional coordinates and oversized sets do not remove valid detection boxes', () => {
  const f = drawing();
  const invalid = [null, {}, [1, 0], [3, 0, 1, 2], [-1, 0, 0], [17, 0, 0], [1.5, 0, 0],
    [0, null, .5], [0, .2, '1'], [0, -.1, .5], [1, .1, 1.01]];
  for (const joints of [undefined, null, {}, invalid, Array(18).fill([1, .2, .3])]) {
    const status = drawRobotAiOverlay(f.canvas, video, poseOverlay(joints), { live: true, now: 1000 });
    assert.equal(f.boxes.length, 1);
    assert.equal(f.joints.length + f.bones.length, 0);
    assert.match(status, /Chưa có dữ liệu khớp/);
  }
  drawRobotAiOverlay(f.canvas, video, poseOverlay([...invalid, [5, 0, 0], [5, 1, 1]]), { live: true, now: 1000 });
  assert.deepEqual(f.joints, [[640, 420]], 'each id is drawn once');
});

test('Ken is counted in the status below the video without a label on the skeleton', () => {
  const f = drawing();
  const overlay = decode(packet({ width: 320, height: 180, detections: [
    { ...detection(), subject: 'DOLL', state: 'PERSON_ON_FLOOR', joints: [[11, .2, .5], [13, .3, .5]] },
    detection(),
  ] }));
  const status = drawRobotAiOverlay(f.canvas, video, overlay, { live: true, now: 1000 });
  assert.match(status, /1 người · 1 mô hình Ken/);
  assert.equal(f.boxes.length, 2);
  assert.equal(f.joints.length, 2);
  assert.equal(f.bones.length, 1);
});

test('stale, paused, degraded, mismatched or stopped video clears boxes independently of video', () => {
  for (const [overlay, options, expected] of [
    [wideOverlay(), { live: true, now: 4001 }, /chờ kết quả nhận diện mới/],
    [wideOverlay(), { live: false, now: 1000 }, /Chờ camera/],
    [wideOverlay(), { live: true, enabled: false, now: 1000 }, /Đã tắt/],
    [{ ...wideOverlay(), status: 'PAUSED' }, { live: true, now: 1000 }, /tạm nhường/],
    [{ ...wideOverlay(), status: 'DEGRADED' }, { live: true, now: 1000 }, /Chưa nhận được/],
    [decode(packet()), { live: true, now: 1000 }, /chưa khớp/],
  ]) {
    const f = drawing();
    drawRobotAiOverlay(f.canvas, video, wideOverlay(), { live: true, now: 1000 });
    assert.equal(f.boxes.length, 1);
    assert.match(drawRobotAiOverlay(f.canvas, video, overlay, options), expected);
    assert.equal(f.boxes.length, 0);
  }
});

test('suspected falls keep their red outline without text on the video', () => {
  for (const state of ['SUSPECTED_FALL', 'PERSON_ON_FLOOR']) {
    const f = drawing();
    const overlay = decode(packet({ width: 320, height: 180, detections: [{ ...detection(), state }] }));
    drawRobotAiOverlay(f.canvas, video, overlay, { live: true, now: 1000 });
    assert.equal(f.boxes[0].color, '#ff6060');
  }
});
