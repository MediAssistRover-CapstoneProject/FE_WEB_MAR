import { applyMapPresentation, openMapPanel, selectMapObject } from './fixtures/map-presentation-controls.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { localToWorld } from '../src/features/facility/mapPresentation.js';

const base = process.env.MAP_TEST_URL || 'http://127.0.0.1:5175';
const mapId = '11111111-1111-4111-8111-111111111111', endpointId = '22222222-2222-4222-8222-222222222222';
const floorId = '33333333-3333-4333-8333-333333333333', legacyRoomId = '44444444-4444-4444-8444-444444444444';
const source = { mapId, assetHash: 'a'.repeat(64), widthM: 10, heightM: 6, resolutionMPerPixel: .05, originXM: -2, originYM: 3, originYawRad: .4, frameId: 'map', widthPx: 200, heightPx: 120 };
const wall = { id: 'reference-wall', type: 'WALL', label: 'Tường mẫu', color: '#334155', points: [{ x: 2, y: 4.5 }, { x: 8, y: 2.5 }], lineWidthM: .03, fontSizeM: .15, endpointId: null };
const marker = { id: 'reference-marker', type: 'LABEL', label: 'Mốc kiểm tra', color: '#334155', points: [{ x: 7, y: 2 }], lineWidthM: .03, fontSizeM: .15, endpointId: null };
const endpoint = { endpointId, mapId, endpointName: 'Điểm đích đã đo', endpointCode: 'FIXED', xM: source.originXM + Math.cos(.4) * 2 - Math.sin(.4), yM: source.originYM + Math.sin(.4) * 2 + Math.cos(.4), active: true, accessible: true };
const backup = { ...endpoint, endpointId: 'fallback-endpoint', endpointName: 'Điểm dự phòng', endpointCode: 'OUTSIDE',
  endpointType: 'WAYPOINT', ...localToWorld({ x: 2.4, y: 1 }, source) };
const roomGroup = { endpointGroupId: 'exam-group', groupName: 'Nhóm điểm phòng khám', groupCode: 'EXAM_GROUP', mapId, active: true, selectionPolicy: 'PRIORITY' };
let includeGroups = false;
const worldVertices = vertices => vertices.map(([x, y]) => {
  const { xM, yM } = localToWorld({ x, y }, source);
  return [xM, yM];
});
const zoneVertices = worldVertices([[3.05, 3.25], [4.65, 2.72], [4.55, 2.42], [2.95, 2.95]]);
const speedZone = { zoneId: 'speed', mapId, active: true, zoneName: 'Lối đi chậm', zoneType: 'SPEED', polygonJson: JSON.stringify({ points: zoneVertices }) };
const keepOut = { ...speedZone, zoneId: 'closed', zoneName: 'Khu sửa chữa', zoneType: 'KEEP_OUT',
  polygonJson: worldVertices([[5.75, 2.30], [6.9, 1.92], [6.78, 1.53], [5.63, 1.91]]) };
let zonesUnavailable = false;
// No rotationDegrees field deliberately exercises legacy saved documents.
let entry = { source: structuredClone(source), revision: 1, draft: { schemaVersion: 1, backgroundColor: '#f8fafc', features: [structuredClone(wall), structuredClone(marker)] }, published: null, publishedRevision: null, publishedAt: null, sourceChanged: false };
const writes = [], roomWrites = [], bindingWrites = [], errors = [];
let ignoreRotation = false;
let ignoreRoomLabel = false;
let ignoreRoomGroup = false;
let legacyRoom, legacyRoomCreations = 0, rejectRoomUpdate = false;
let fallbackRoomId = null, otherRoom, rejectGroupBinding = false;
await mkdir('.workstation-build/map-rotation', { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1050 } });
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(() => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { role: 'ADMIN', accountId: 'rotation-editor', username: 'rotation-editor' }, tokens: { accessToken: 'mock' } })));
await page.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname;
  if (!path.startsWith('/api/v1/')) return url.origin === new URL(base).origin ? route.continue() : route.abort();
  const respond = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (request.method() === 'GET') {
    if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600" viewBox="0 0 1000 600"><rect width="1000" height="600" fill="#cdcdcd"/><path d="M200 150 800 350 730 560 130 360Z" fill="white" stroke="#111" stroke-width="7" stroke-linejoin="round"/><path d="m300 184-23 69 86 29 23-69m180 60-23 69 86 29 23-69M200 384l95 32 23-69-95-32m318 199 23-69 95 32-23 69" fill="none" stroke="#111" stroke-width="7"/></svg>' });
    if (path === `/api/v1/maps/${mapId}/presentation`) return respond(entry);
    if (path === '/api/v1/maps') return respond({ content: [{ ...source, floorId, mapName: 'Map quét nghiêng', mapCode: 'F1', versionNo: 1, status: 'ACTIVE' }], totalPages: 1, last: true });
    if (path === '/api/v1/endpoints') {
      const primary = legacyRoom ? { ...endpoint, roomId: legacyRoom.roomId } : endpoint;
      return respond({ content: includeGroups ? [primary, { ...backup, roomId: fallbackRoomId }] : [primary], totalPages: 1, last: true });
    }
    if (path === '/api/v1/rooms') return respond({ content: [legacyRoom, otherRoom].filter(Boolean), totalPages: 1, last: true });
    if (path === '/api/v1/endpoint-groups' && includeGroups) return respond({ content: [roomGroup,
      { ...roomGroup, endpointGroupId: 'other-map', groupName: 'Nhóm khác bản đồ', mapId: 'other' },
      { ...roomGroup, endpointGroupId: 'empty-group', groupName: 'Nhóm chưa có điểm' },
    ], totalPages: 1, last: true });
    if (path === '/api/v1/endpoint-group-members' && includeGroups) return respond({ content: [endpoint, backup].map((point, index) => ({
      endpointGroupId: roomGroup.endpointGroupId, endpointId: point.endpointId, mapId, active: true, sequenceNo: index + 1,
    })), totalPages: 1, last: true });
    if (path === '/api/v1/zones') {
      if (zonesUnavailable) return respond({ message: 'Zone catalog unavailable' }, 503);
      assert.equal(url.searchParams.get('size'), '100');
      if (url.searchParams.get('page') === '0') return respond({ totalPages: 2, last: false,
        content: Array.from({ length: 100 }, (_, i) => ({ ...speedZone, mapId: 'other', zoneId: 'other-' + i })) });
      return respond({ totalPages: 2, last: true, content: [speedZone, keepOut,
        { ...speedZone, zoneId: 'inactive', active: false }, { ...speedZone, zoneId: 'malformed', polygonJson: 'invalid' }] });
    }
    return respond({ content: [], totalPages: 1, last: true });
  }
  const body = request.postDataJSON();
  if (path === `/api/v1/endpoints/${backup.endpointId}` && request.method() === 'PUT') {
    assert.equal(body.roomId, legacyRoom.roomId);
    assert.equal(body.mapId, mapId);
    assert.equal(body.xM, backup.xM);
    assert.equal(body.yM, backup.yM);
    assert.equal(body.yawRad, backup.yawRad);
    bindingWrites.push('endpoint');
    fallbackRoomId = body.roomId;
    return respond({ ...backup, ...body });
  }
  if (path === `/api/v1/endpoint-groups/${roomGroup.endpointGroupId}` && request.method() === 'PUT') {
    assert.equal(body.roomId, legacyRoom.roomId);
    assert.equal(body.mapId, mapId);
    assert.equal(body.groupCode, roomGroup.groupCode);
    assert.equal(body.selectionPolicy, 'PRIORITY');
    assert.equal(body.allowFallback, true);
    assert.equal(body.pathSearchBudgetSec, 15);
    assert.equal(fallbackRoomId, legacyRoom.roomId, 'Both endpoints must be linked before assigning the group');
    bindingWrites.push('group');
    if (rejectGroupBinding) {
      rejectGroupBinding = false;
      return respond({ message: 'Group binding unavailable' }, 503);
    }
    Object.assign(roomGroup, body);
    return respond(roomGroup);
  }
  if (path === `/api/v1/rooms/${legacyRoomId}` && request.method() === 'PUT') {
    roomWrites.push(body);
    assert.equal(body.floorId, floorId);
    assert.equal(body.roomCode, legacyRoom.roomCode);
    assert.equal(body.roomName, legacyRoom.roomName);
    if (rejectRoomUpdate) {
      rejectRoomUpdate = false;
      return respond({ message: 'Room update unavailable' }, 503);
    }
    if (roomGroup.allowFallback) {
      assert.equal(roomGroup.roomId, legacyRoomId, 'The scoped group must be saved before assigning it as the room default');
      bindingWrites.push('default');
    }
    legacyRoom = { ...body, roomId: legacyRoomId };
    return respond(legacyRoom);
  }
  assert.ok(path.includes('/presentation'), `Rotation must not mutate navigation data: ${request.method()} ${path}`);
  writes.push({ method: request.method(), path, body });
  if (body.expectedRevision !== entry.revision) return respond({ message: 'Revision conflict' }, 409);
  entry = structuredClone(entry);
  entry.revision++;
  if (request.method() === 'PUT') {
    assert.equal(body.sourceAssetHash, source.assetHash);
    assert.ok(!('zones' in body.document) && body.document.features.every(f => f.id !== speedZone.zoneId && f.id !== keepOut.zoneId));
    assert.ok(body.document.features.every(feature => !Object.hasOwn(feature, 'bindRoomFallback')));
    entry.draft = structuredClone(body.document);
    if (ignoreRotation) delete entry.draft.rotationDegrees;
    if (ignoreRoomLabel) entry.draft.features.forEach(feature => { delete feature.labelPosition; });
    if (ignoreRoomGroup) entry.draft.features.forEach(feature => { delete feature.endpointGroupId; });
  } else if (path.endsWith('/publish')) {
    if (ignoreRoomGroup) {
      const roomFeature = entry.draft.features.find(feature => feature.type === 'ROOM');
      assert.equal(roomFeature.endpointId, endpointId);
      if (!legacyRoom) {
        legacyRoomCreations++;
        legacyRoom = { roomId: legacyRoomId, floorId, roomCode: roomFeature.roomCode, roomName: roomFeature.roomName,
          roomType: roomFeature.roomType, active: true, publicVisible: true, defaultEndpointGroupId: null };
      }
      roomFeature.roomId = legacyRoom.roomId;
    }
    entry.published = structuredClone(entry.draft);
    entry.publishedRevision = entry.revision;
    entry.publishedAt = '2026-11-07T00:00:00Z';
  } else throw Error(`Unexpected mutation: ${request.method()} ${path}`);
  return respond(entry);
});
const svg = page.locator('.mp-canvas'), content = svg.locator('.mp-map-content');
const zoneToggle = page.getByRole('checkbox', { name: 'Vùng', exact: true });
const zonePolygons = content.locator('.mp-zone-layer polygon');
const speedPolygon = zonePolygons.filter({ hasText: speedZone.zoneName });
const angle = page.getByLabel('Góc xoay bản đồ', { exact: true });
const near = (actual, expected, tolerance = .03) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
async function point(x, y) {
  return content.evaluate((element, p) => {
    const value = new DOMPoint(p.x, 6 - p.y).matrixTransform(element.getScreenCTM());
    return { x: value.x, y: value.y };
  }, { x, y });
}
async function setAngle(value) {
  await openMapPanel(page, 'Căn chỉnh');
  await angle.fill(String(value));
  await angle.press('Enter');
  await expect.poll(async () => content.evaluate(element => {
    const matrix = element.transform.baseVal.consolidate()?.matrix;
    return matrix ? Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI * 1e4) / 1e4 : 0;
  })).toBe(value);
}
async function assertZoneAlignment() {
  const vertex = await speedPolygon.evaluate(el => {
    const p = el.points.getItem(0).matrixTransform(el.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  const position = await point(3.05, 3.25);
  near(vertex.x, position.x); near(vertex.y, position.y);
}
async function assertFits() {
  const read = () => content.evaluate(element => {
    const root = element.ownerSVGElement, matrix = element.transform.baseVal.consolidate().matrix;
    const view = root.viewBox.baseVal;
    const wallCorners = [[2, 1.5], [8, 3.5], [7.3, 5.6], [1.3, 3.6]];
    return { bounds: { x: view.x, y: view.y, width: view.width, height: view.height }, corners: wallCorners.map(([x, y]) => { const p = new DOMPoint(x, y).matrixTransform(matrix); return { x: p.x, y: p.y }; }) };
  });
  await expect.poll(async () => {
    const { bounds, corners } = await read();
    return corners.every(corner => corner.x >= bounds.x - 1e-5 && corner.x <= bounds.x + bounds.width + 1e-5 && corner.y >= bounds.y - 1e-5 && corner.y <= bounds.y + bounds.height + 1e-5);
  }).toBe(true);
  const { bounds, corners } = await read();
  for (const corner of corners) {
    assert.ok(corner.x >= bounds.x - 1e-5 && corner.x <= bounds.x + bounds.width + 1e-5, 'Rotated map horizontal corners remain inside fitted view');
    assert.ok(corner.y >= bounds.y - 1e-5 && corner.y <= bounds.y + bounds.height + 1e-5, 'Rotated map vertical corners remain inside fitted view');
  }
}
try {
  await page.goto(`${base}/admin/map?mapId=${mapId}&stage=presentation`);
  await expect(angle).toHaveValue('0');
  await openMapPanel(page, 'Căn chỉnh');
  await angle.fill('360');
  await angle.press('Enter');
  await expect(angle).toHaveValue('0');
  await expect(content).toHaveAttribute('transform', 'rotate(0 5 3)');
  await expect(content.locator('image')).toHaveCount(1);
  await openMapPanel(page, 'Hiển thị');
  await expect(zoneToggle).toBeChecked();
  await expect(zonePolygons).toHaveCount(2);
  await expect(speedPolygon.locator('title')).toHaveText('Lối đi chậm · Khu vực giới hạn tốc độ');
  await expect(speedPolygon).toHaveAttribute('stroke', '#2563eb');
  await expect(zonePolygons.filter({ hasText: keepOut.zoneName })).toHaveAttribute('stroke', '#e11d48');
  await zoneToggle.uncheck(); await expect(zonePolygons).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lưu nháp', exact: true })).toBeDisabled();
  await zoneToggle.check(); await expect(zonePolygons).toHaveCount(2);
  await expect(content.locator('polyline')).toHaveCount(1);
  await expect(content.locator('g').filter({ has: page.locator('title').filter({ hasText: endpoint.endpointName }) })).toHaveCount(1);
  await setAngle(-23.5);
  await assertZoneAlignment();
  await assertFits();
  await expect(page.getByText('Có thay đổi chưa lưu', { exact: true })).toBeVisible();
  assert.equal(writes.length, 0, 'Changing view angle does not write before saving');
  assert.deepEqual(entry.draft.features, [wall, marker], 'Rotation does not change stored local feature coordinates');
  assert.deepEqual(entry.source, source, 'Rotation does not change source origin/yaw/hash/dimensions');
  const endpointCircle = content.locator('g').filter({ has: page.locator('title').filter({ hasText: endpoint.endpointName }) }).locator('circle').first();
  near(Number(await endpointCircle.getAttribute('cx')), 2, 1e-10);
  near(Number(await endpointCircle.getAttribute('cy')), 5, 1e-10);
  const textMatrices = await content.locator('text').evaluateAll(elements => elements.map(element => {
    const matrix = element.getScreenCTM();
    return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d };
  }));
  for (const matrix of textMatrices) {
    near(matrix.b, 0, 1e-8);
    near(matrix.c, 0, 1e-8);
    assert.ok(matrix.a > 0 && matrix.d > 0, 'Labels remain horizontal and readable after rotating the map');
  }

  // A rectangle dragged after rotation follows displayed horizontal/vertical axes.
  await page.getByRole('button', { name: 'Vẽ phòng (R)', exact: true }).click();
  const roomA = await point(3.45, 2.95), roomB = await point(4.9, 1.8);
  await page.mouse.move(roomA.x, roomA.y); await page.mouse.down(); await page.mouse.move(roomB.x, roomB.y, { steps: 6 }); await page.mouse.up();
  const polygon = content.locator('[data-feature-id] > polygon');
  await expect(polygon).toHaveCount(1);
  const displayed = await polygon.evaluate(element => Array.from(element.points, p => {
    const v = new DOMPoint(p.x, p.y).matrixTransform(element.getScreenCTM());
    return { x: v.x, y: v.y };
  }));
  for (let i = 0; i < displayed.length; i++) {
    const a = displayed[i], b = displayed[(i + 1) % displayed.length];
    assert.ok(Math.abs(a.x - b.x) < .02 || Math.abs(a.y - b.y) < .02, 'Drawn room edges align with display axes');
  }
  await page.getByLabel('Tên phòng *', { exact: true }).fill('Phòng X quang');
  await page.getByLabel(/Điểm đến của phòng/).selectOption(endpointId);

  const roomLabel = content.getByText('Phòng X quang', { exact: true });
  const roomId = await polygon.locator('..').getAttribute('data-feature-id');
  const labelHandle = content.locator(`[data-room-label-id="${roomId}"]`);
  await expect(labelHandle).toBeVisible();
  const roomPoints = await polygon.getAttribute('points');
  const roomVertices = await polygon.evaluate(el => Array.from(el.points, p => ({ x: p.x, y: 6 - p.y })));
  const readAnchor = () => roomLabel.evaluate(el => ({ x: Number(el.getAttribute('x')), y: 6 - Number(el.getAttribute('y')) }));
  const labelOrigin = await readAnchor();
  await svg.screenshot({ path: '.workstation-build/map-rotation/room-label-before.png' });
  const dragLabel = async (to, steps = 5) => {
    await svg.scrollIntoViewIfNeeded();
    const from = await readAnchor(), start = await point(from.x, from.y), end = await point(to.x, to.y);
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps }); await page.mouse.up();
  };
  const towardCorner = (origin, corner, fraction) => ({
    x: origin.x + (corner.x - origin.x) * fraction, y: origin.y + (corner.y - origin.y) * fraction,
  });
  // Try a point outside the rotated room but still on the map.
  const edgeMid = towardCorner(roomVertices[0], roomVertices[1], .5);
  await dragLabel(towardCorner(labelOrigin, edgeMid, 1.55), 1);
  const constrained = await readAnchor(), constrainedPixel = await point(constrained.x, constrained.y);
  const currentBox = await polygon.boundingBox();
  assert.ok(constrainedPixel.x >= currentBox.x - .5 && constrainedPixel.x <= currentBox.x + currentBox.width + .5
    && constrainedPixel.y >= currentBox.y - .5 && constrainedPixel.y <= currentBox.y + currentBox.height + .5,
  'Label remains inside this screen-aligned room even when dragged outside');
  const textBox = await roomLabel.boundingBox();
  if (textBox.width < currentBox.width && textBox.height < currentBox.height) {
    assert.ok(textBox.x >= currentBox.x - 1 && textBox.y >= currentBox.y - 1
      && textBox.x + textBox.width <= currentBox.x + currentBox.width + 1
      && textBox.y + textBox.height <= currentBox.y + currentBox.height + 1, 'All letters fit inside the room');
  }
  await expect(polygon).toHaveAttribute('points', roomPoints);
  const beforeDrag = await readAnchor(), target = towardCorner(labelOrigin, roomVertices[2], .22);
  const writesBeforeDrag = writes.length;
  await dragLabel(target);
  const positioned = await readAnchor();
  near(positioned.x, target.x); near(positioned.y, target.y);
  await expect(polygon).toHaveAttribute('points', roomPoints);
  await expect(page.getByLabel(/Điểm đến của phòng/)).toHaveValue(endpointId);
  assert.equal(writes.length, writesBeforeDrag, 'Dragging changes only the local draft');
  const focusOutlinePx = await labelHandle.evaluate(el => {
    const style = getComputedStyle(el), matrix = el.getScreenCTM();
    return style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth) * Math.hypot(matrix.a, matrix.b);
  });
  assert.ok(focusOutlinePx <= 4, 'The SVG focus indicator must not expand to several metres on the map');
  await svg.screenshot({ path: '.workstation-build/map-rotation/room-label-after.png' });
  await page.getByRole('button', { name: '↶ Hoàn tác', exact: true }).click();
  assert.deepEqual(await readAnchor(), beforeDrag, 'A multi-event drag is one undo step');
  await page.getByRole('button', { name: '↷ Làm lại', exact: true }).click();
  assert.deepEqual(await readAnchor(), positioned);
  await labelHandle.focus();
  await page.keyboard.press('ArrowRight');
  const nudged = await readAnchor();
  const fromPixel = await point(positioned.x, positioned.y), toPixel = await point(nudged.x, nudged.y);
  assert.ok(toPixel.x > fromPixel.x + .5);
  near(toPixel.y, fromPixel.y, .5);
  await page.getByRole('button', { name: '↶ Hoàn tác', exact: true }).click();
  assert.deepEqual(await readAnchor(), positioned);
  const preview = page.getByRole('checkbox', { name: 'Xem bản đẹp', exact: true });
  await preview.check();
  await dragLabel(labelOrigin);
  assert.deepEqual(await readAnchor(), positioned, 'Preview displays the saved anchor and cannot drag it');
  await preview.uncheck();

  // Vertex drag uses the inverse content transform while retaining source units.
  await selectMapObject(page, page.locator('.mp-layers button').filter({ hasText: 'Mốc kiểm tra' }));
  const markerGroup = content.locator(`[data-feature-id="${marker.id}"]`);
  const markerVertex = markerGroup.locator('circle').first();
  const markerStart = await point(7, 2), markerEnd = await point(7.4, 2.25);
  await expect(markerVertex).toBeVisible();
  await page.mouse.move(markerStart.x, markerStart.y); await page.mouse.down(); await page.mouse.move(markerEnd.x, markerEnd.y, { steps: 6 }); await page.mouse.up();
  near(Number(await markerVertex.getAttribute('cx')), 7.4);
  near(Number(await markerVertex.getAttribute('cy')), 6 - 2.25);
  // An older server may acknowledge a save while silently dropping rotation.
  ignoreRotation = true;
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Máy chủ chưa lưu được góc xoay' })).toBeVisible();
  await expect(angle).toHaveValue('-23.5');
  await expect(page.getByText('Có thay đổi chưa lưu', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Lưu nháp', exact: true })).toBeEnabled();
  assert.equal(entry.draft.rotationDegrees, undefined);
  const ignoredRevision = entry.revision;
  ignoreRotation = false;
  ignoreRoomLabel = true;
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Máy chủ chưa lưu được vị trí tên phòng' })).toBeVisible();
  assert.equal(writes.at(-1).body.expectedRevision, ignoredRevision);
  assert.deepEqual(await readAnchor(), positioned, 'A server that drops the label position leaves the draft available');
  const retryRevision = entry.revision;
  ignoreRoomLabel = false;
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp' })).toBeVisible();
  assert.equal(writes.at(-1).body.expectedRevision, retryRevision, 'Retry uses the acknowledged revision without losing local edits');
  near(entry.draft.rotationDegrees, -23.5, 1e-8);
  assert.deepEqual(entry.draft.features.find(f => f.id === wall.id).points, wall.points);
  near(entry.draft.features.find(f => f.id === marker.id).points[0].x, 7.4);
  near(entry.draft.features.find(f => f.id === marker.id).points[0].y, 2.25);
  const savedRoom = entry.draft.features.find(f => f.id === roomId);
  near(savedRoom.labelPosition.x, positioned.x);
  near(savedRoom.labelPosition.y, positioned.y);
  assert.equal(savedRoom.endpointId, endpointId);
  assert.equal(savedRoom.points.length, roomVertices.length);
  savedRoom.points.forEach((p, i) => {
    near(p.x, roomVertices[i].x, 1e-5); near(p.y, roomVertices[i].y, 1e-5);
  });
  assert.deepEqual(entry.source, source);
  await page.reload();
  await expect(angle).toHaveValue('-23.5');
  await assertFits();
  await expect(polygon).toHaveCount(1);
  assert.deepEqual(await readAnchor(), positioned, 'Reload keeps the label at the chosen position');

  // Published orientation remains a snapshot when later draft angle changes.
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  const operationMapUrl = `/admin/live-operations?mapId=${mapId}#live-map`;
  await page.locator('.mp-document-actions summary').click();
  await expect(page.getByRole('link', { name: 'Xem bản đã áp dụng ↗' })).toHaveAttribute('href', operationMapUrl);
  await page.locator('.mp-document-actions summary').click();
  assert.deepEqual(entry.published.features.find(f => f.id === roomId).labelPosition, savedRoom.labelPosition);
  await setAngle(-10);
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp' })).toBeVisible();
  await expect(page.getByText('Bản nháp chưa áp dụng', { exact: true })).toBeVisible();
  await page.locator('.mp-document-actions summary').click();
  await expect(page.getByRole('link', { name: 'Xem bản đã áp dụng ↗' })).toHaveAttribute('href', operationMapUrl);
  await page.locator('.mp-document-actions summary').click();
  assert.equal(entry.published.rotationDegrees, -23.5);
  assert.equal(entry.draft.rotationDegrees, -10);
  // Ctrl+S must commit a pending numeric angle before saving the document.
  await openMapPanel(page, 'Căn chỉnh');
  await angle.fill('-24.7');
  await angle.press('Control+s');
  await expect.poll(() => entry.draft.rotationDegrees).toBe(-24.7);
  await expect(angle).toHaveValue('-24.7');
  assert.equal(entry.published.rotationDegrees, -23.5);

  // Coarse/fine turns, undo/redo and fit after 90-degree turns.
  await openMapPanel(page, 'Căn chỉnh');
  await page.getByRole('button', { name: 'Về 0°', exact: true }).click();
  await expect(angle).toHaveValue('0');
  const slider = page.getByRole('slider', { name: 'Thanh trượt xoay bản đồ', exact: true });
  const sliderBox = await slider.boundingBox();
  await page.mouse.move(sliderBox.x + sliderBox.width / 2, sliderBox.y + sliderBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(sliderBox.x + sliderBox.width * .67, sliderBox.y + sliderBox.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Number(await angle.inputValue())).toBeGreaterThan(20);
  const gestureAngle = Number(await angle.inputValue());
  await page.getByRole('button', { name: '↶ Hoàn tác', exact: true }).click();
  await expect(angle).toHaveValue('0');
  await page.getByRole('button', { name: '↷ Làm lại', exact: true }).click();
  await expect.poll(async () => Number(await angle.inputValue())).toBe(gestureAngle);
  await openMapPanel(page, 'Căn chỉnh');
  await page.getByRole('button', { name: 'Về 0°', exact: true }).click();
  await expect(angle).toHaveValue('0');
  await page.getByRole('button', { name: 'Xoay phải 90 độ', exact: true }).click();
  await expect(angle).toHaveValue('90');
  await assertFits();
  await page.getByRole('button', { name: 'Xoay trái 90 độ', exact: true }).click();
  await expect(angle).toHaveValue('0');
  await page.getByRole('button', { name: 'Xoay trái 1 độ', exact: true }).click();
  await expect(angle).toHaveValue('-1');
  await page.getByRole('button', { name: '↶ Hoàn tác', exact: true }).click();
  await expect(angle).toHaveValue('0');
  await page.getByRole('button', { name: '↷ Làm lại', exact: true }).click();
  await expect(angle).toHaveValue('-1');
  await page.getByRole('button', { name: 'Xoay phải 1 độ', exact: true }).click();
  await expect(angle).toHaveValue('0');

  // Two points on a wall bring the closest axis into alignment.
  await openMapPanel(page, 'Căn chỉnh');
  await page.getByRole('button', { name: 'Căn theo tường', exact: true }).click();
  const wallA = await point(2, 4.5), wallB = await point(8, 2.5);
  await page.mouse.click(wallA.x, wallA.y); await page.mouse.click(wallB.x, wallB.y);
  await expect.poll(async () => Number(await angle.inputValue())).toBeLessThan(-18.4);
  near(Number(await angle.inputValue()), -Math.atan2(2, 6) * 180 / Math.PI, .02);
  const alignedA = await point(2, 4.5), alignedB = await point(8, 2.5);
  near(alignedA.y, alignedB.y, .02);
  const preciseAlignedTransform = await content.getAttribute('transform');
  await angle.focus();
  await angle.press('Tab');
  await expect(content).toHaveAttribute('transform', preciseAlignedTransform);
  await assertFits();
  await page.getByRole('checkbox', { name: 'Lưới căn', exact: true }).check();
  await page.screenshot({ path: '.workstation-build/map-rotation/aligned-desktop.png', fullPage: true });

  // Zoom/pan use fitted rotated bounds, then fit restores all four corners.
  const fitView = await svg.getAttribute('viewBox');
  await page.getByRole('button', { name: 'Phóng to bản đồ', exact: true }).click();
  await expect(svg).not.toHaveAttribute('viewBox', fitView);
  await assertZoneAlignment();
  const oldView = await svg.getAttribute('viewBox'), box = await svg.boundingBox();
  await svg.focus(); await page.keyboard.down('Space');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2 + 20, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('Space');
  await expect(svg).not.toHaveAttribute('viewBox', oldView);
  await page.getByRole('button', { name: 'Vừa khung', exact: true }).click();
  await expect(svg).toHaveAttribute('viewBox', fitView);
  await assertFits();
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 950 });
    await expect(angle).toBeVisible();
    await expect(page.getByRole('button', { name: 'Căn theo tường', exact: true })).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Rotation controls fit ' + width);
    await page.screenshot({ path: `.workstation-build/map-rotation/aligned-${width}.png`, fullPage: true });
  }

  // A scanned map can publish its orientation before any room/label is drawn.
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp' })).toBeVisible();
  entry = { source: structuredClone(source), revision: 1, draft: { schemaVersion: 1, backgroundColor: '#f8fafc', features: [] }, published: null, publishedRevision: null, publishedAt: null, sourceChanged: false };
  await page.reload();
  await expect(angle).toHaveValue('0');
  await setAngle(-18.5);
  await page.getByRole('checkbox', { name: 'Xem bản đẹp', exact: true }).check();
  await expect(zonePolygons).toHaveCount(2);
  await expect(content.locator('image')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Áp dụng bản đồ', exact: true })).toBeEnabled();
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  assert.equal(entry.published.rotationDegrees, -18.5);
  assert.deepEqual(entry.published.features, []);
  await page.reload();
  await expect(angle).toHaveValue('-18.5');
  await expect(content.locator('image')).toHaveCount(1);
  await assertFits();
  await openMapPanel(page, 'Căn chỉnh');
  await page.getByRole('button', { name: 'Về 0°', exact: true }).click();
  await expect(angle).toHaveValue('0');
  await expect(page.getByRole('button', { name: 'Áp dụng bản đồ', exact: true })).toBeEnabled();
  await applyMapPresentation(page);
  await expect.poll(() => entry.published.rotationDegrees).toBe(0);
  assert.deepEqual(entry.published.features, []);
  zonesUnavailable = true;
  await page.reload();
  await expect(angle).toHaveValue('0');
  await expect(content.locator('image')).toHaveCount(1);
  await expect(page.getByRole('alert').filter({ hasText: 'Không tải được các vùng' })).toBeVisible();
  await setAngle(12);
  zonesUnavailable = false;
  await page.getByRole('button', { name: 'Tải lại vùng', exact: true }).click();
  await expect(zonePolygons).toHaveCount(2);
  await expect(angle).toHaveValue('12');
  await expect(page.getByText('Có thay đổi chưa lưu', { exact: true })).toBeVisible();
  includeGroups = true;
  entry = { ...entry, draft: { ...entry.draft, features: [savedRoom] }, published: null, publishedRevision: null };
  await page.reload();
  const roomRow = page.locator('.mp-layers button').filter({ hasText: savedRoom.label });
  await selectMapObject(page, roomRow);
  const roomDestination = page.getByLabel(/Điểm đến của phòng/);
  const groupValue = `group:${roomGroup.endpointGroupId}`;
  await expect(roomDestination.locator(`option[value="${groupValue}"]`)).toHaveText('Nhóm điểm phòng khám · 2 điểm');
  await expect(roomDestination.locator('option[value="group:other-map"], option[value="group:empty-group"]')).toHaveCount(0);
  await roomDestination.selectOption(groupValue);
  await expect(page.getByText(/Điểm trong nhóm: Điểm đích đã đo, Điểm dự phòng/)).toBeVisible();
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp' })).toBeVisible();
  assert.equal(entry.draft.features[0].endpointId, null);
  assert.equal(entry.draft.features[0].endpointGroupId, roomGroup.endpointGroupId);
  await page.reload();
  await selectMapObject(page, roomRow);
  await expect(roomDestination).toHaveValue(groupValue);
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  assert.equal(entry.published.features[0].endpointGroupId, roomGroup.endpointGroupId);
  await roomDestination.selectOption(endpointId);
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  assert.equal(entry.published.features[0].endpointId, endpointId);
  assert.equal(entry.published.features[0].endpointGroupId, null);

  // The deployed presentation contract drops endpointGroupId and creates rooms from an endpoint link.
  ignoreRoomGroup = true;
  entry = { ...entry, draft: { ...entry.draft, features: [structuredClone(savedRoom)] }, published: null, publishedRevision: null };
  await page.reload();
  await selectMapObject(page, roomRow);
  await roomDestination.selectOption(groupValue);
  assert.equal(roomWrites.length, 0);
  rejectRoomUpdate = true;
  await applyMapPresentation(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Đã áp dụng bản đồ. Chưa lưu được nhóm điểm của phòng.' })).toBeVisible();
  assert.equal(entry.published.features[0].roomId, legacyRoomId);
  assert.equal(entry.published.features[0].endpointId, endpointId);
  assert.equal(entry.published.features[0].endpointGroupId, undefined);
  assert.equal(legacyRoom.defaultEndpointGroupId, null);
  await page.reload();
  await selectMapObject(page, roomRow);
  await expect(roomDestination).toHaveValue(groupValue);
  await expect(page.getByText('Có thay đổi chưa lưu', { exact: true })).toBeVisible();
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  assert.equal(legacyRoomCreations, 1);
  assert.equal(legacyRoom.defaultEndpointGroupId, roomGroup.endpointGroupId);
  assert.deepEqual(roomWrites.map(body => body.defaultEndpointGroupId), [roomGroup.endpointGroupId, roomGroup.endpointGroupId]);
  await page.reload();
  await selectMapObject(page, roomRow);
  await expect(roomDestination).toHaveValue(groupValue);
  await roomDestination.selectOption(endpointId);
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  assert.equal(legacyRoom.defaultEndpointGroupId, null);
  await roomDestination.selectOption(groupValue);
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Lựa chọn nhóm được giữ trong tab này' })).toBeVisible();
  assert.equal(legacyRoom.defaultEndpointGroupId, null);
  await page.reload();
  await selectMapObject(page, roomRow);
  await expect(roomDestination).toHaveValue(groupValue);

  // Select an existing unscoped pair before the room exists. A conflict must be caught before publishing.
  Object.assign(roomGroup, { allowFallback: true, pathSearchBudgetSec: 15 });
  legacyRoom = null;
  legacyRoomCreations = 0;
  entry = { ...entry, revision: entry.revision + 1, draft: { ...entry.draft, features: [structuredClone(savedRoom)] }, published: null, publishedRevision: null };
  otherRoom = { roomId: 'other-room', roomName: 'Phòng khác', roomCode: 'OTHER_ROOM', floorId, active: true, defaultEndpointGroupId: roomGroup.endpointGroupId };
  await page.reload();
  await selectMapObject(page, roomRow);
  await roomDestination.selectOption(groupValue);
  const bindPair = page.getByRole('checkbox', { name: 'Gắn nhóm và hai điểm vào phòng khi áp dụng' });
    await expect(bindPair).toBeChecked();
  const beforeConflict = writes.length;
  await applyMapPresentation(page);
  await expect(page.getByRole('alert').filter({ hasText: 'đang là nhóm mặc định của phòng khác' })).toBeVisible();
  assert.equal(writes.length, beforeConflict);
  assert.deepEqual(bindingWrites, []);

  otherRoom = null;
  await page.reload();
  await selectMapObject(page, roomRow);
  await roomDestination.selectOption(groupValue);
  await expect(page.locator('.mp-room-pair')).toContainText('Điểm chính');
  await expect(page.locator('.mp-room-pair')).toContainText('Điểm dự phòng');
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Lựa chọn nhóm được giữ trong tab này' })).toBeVisible();
  assert.equal(legacyRoom, null);
  assert.deepEqual(bindingWrites, []);
  await page.reload();
  await selectMapObject(page, roomRow);
  await expect(roomDestination).toHaveValue(groupValue);
  await expect(bindPair).toBeChecked();

  rejectGroupBinding = true;
  await applyMapPresentation(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Group binding unavailable' })).toBeVisible();
  assert.equal(legacyRoomCreations, 1);
  assert.equal(legacyRoom.defaultEndpointGroupId, null);
  assert.deepEqual(bindingWrites, ['endpoint', 'group']);
  const beforeRetry = writes.length;
  await page.reload();
  await selectMapObject(page, roomRow);
  await expect(bindPair).toBeChecked();
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  assert.equal(writes.length, beforeRetry, 'Retry completes the binding using the published room');
  assert.equal(legacyRoomCreations, 1);
  assert.deepEqual(bindingWrites, ['endpoint', 'group', 'group', 'default']);
  assert.equal(legacyRoom.defaultEndpointGroupId, roomGroup.endpointGroupId);
  assert.equal(roomGroup.roomId, legacyRoomId);
  assert.equal(fallbackRoomId, legacyRoomId);
  await page.reload();
  await selectMapObject(page, roomRow);
  await expect(roomDestination).toHaveValue(groupValue);
  await expect(bindPair).toHaveCount(0);

  assert.deepEqual(entry.source, source);
  assert.deepEqual(endpoint, { endpointId, mapId, endpointName: 'Điểm đích đã đo', endpointCode: 'FIXED', xM: source.originXM + Math.cos(.4) * 2 - Math.sin(.4), yM: source.originYM + Math.sin(.4) * 2 + Math.cos(.4), active: true, accessible: true });
  assert.ok(writes.every(item => item.path.includes('/presentation')));
  assert.deepEqual(errors, []);
  console.log('PASS: map presentation, room destinations, and binding an existing fallback group to a new room with safe retry. All APIs mocked.');
} finally { await browser.close(); }
