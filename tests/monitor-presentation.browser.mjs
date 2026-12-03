import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { localToWorld } from '../src/features/facility/mapPresentation.js';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5175';
const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const source = { mapId: id(1), assetHash: 'a'.repeat(64), widthM: 10, heightM: 6, widthPx: 200, heightPx: 120,
  resolutionMPerPixel: .05, originXM: -2, originYM: 3, originYawRad: .4, frameId: 'map' };
const r = .05, c = Math.cos(.4), s = Math.sin(.4), h = 120;
const metadata = { map_id: id(1), asset_hash: source.assetHash, width_m: 10, height_m: 6, width_px: 200, height_px: 120,
  resolution_m_per_pixel: r, origin_x_m: -2, origin_y_m: 3, origin_yaw_rad: .4, frame_id: 'map',
  pixel_center_to_map: [[r*c, r*s, -2+r*c*.5-r*s*(h-.5)], [r*s, -r*c, 3+r*s*.5+r*c*(h-.5)], [0, 0, 1]] };
const feature = (name, x) => ({ id: name, type: 'LABEL', label: name === 'robot-marker' ? 'Vị trí trên bản đã sửa' : 'Điểm đích đã sửa',
  color: '#334155', points: [{ x, y: 2 }], fontSizeM: .15, lineWidthM: .03, endpointId: null });
const room = { id: 'exam-room', type: 'ROOM', label: 'Phòng khám Nội tổng quát', color: '#334155',
  points: [{ x: 1, y: 2 }, { x: 3, y: 2 }, { x: 3, y: 4 }, { x: 1, y: 4 }], fontSizeM: .22, lineWidthM: .03, endpointId: id(8) };
const savedDoor = { ...room, id: 'saved-door', type: 'DOOR', label: 'Ký hiệu cửa cũ', points: [{ x: 1, y: 1 }, { x: 2, y: 1 }] };
const savedCorridor = { ...room, id: 'saved-corridor', type: 'CORRIDOR', label: 'Lối đi đã vẽ' };
const savedLandmark = { ...feature('old-sign', 9), type: 'LANDMARK', label: 'Ký hiệu cũ' };
const station = { ...feature(`charger-${id(16)}`, 8), type: 'LANDMARK', label: 'Điểm sạc tầng 1', color: '#047857', endpointId: id(17) };
let published = { source: structuredClone(source), revision: 3, document: { schemaVersion: 1, backgroundColor: '#ffffff',
  rotationDegrees: -20, features: [room, savedDoor, savedCorridor, savedLandmark, station, feature('robot-marker', 4), feature('destination-marker', 7)] } }, presentationStatus = 200;
const robot = { robotId: id(2), currentMapId: id(1), robotName: 'MAR-01', status: 'BUSY' };
const job = { jobId: id(3), robotId: id(2), status: 'RUNNING', jobCode: 'MAP-TEST', schemaVersion: 3, beOrchestrated: true, inputJson: { endpointId: id(5) } };
const endpoint = { endpointId: id(5), mapId: id(1), endpointName: 'Quầy tiếp đón', active: true, ...localToWorld({ x: 7, y: 2 }, source) };
const endpoints = [endpoint, { ...endpoint, endpointId: id(8), endpointName: 'Cửa phụ', ...localToWorld({ x: 2, y: 3 }, source) },
  { ...endpoint, endpointId: id(9), active: false }, { ...endpoint, endpointId: id(10), mapId: id(20) },
  { ...endpoint, endpointId: station.endpointId, endpointName: station.label, endpointType: 'CHARGER', ...localToWorld({ x: 8, y: 2 }, source) }];
const zonePoints = [[7, 2], [8, 3], [6, 3]].map(([x, y]) => {
  const { xM, yM } = localToWorld({ x, y }, source);
  return [xM, yM];
});
const zone = { zoneId: id(11), mapId: source.mapId, zoneType: 'SPEED', zoneName: 'Hành lang chậm', active: true, polygonJson: { points: zonePoints } };
const zones = [zone, { ...zone, zoneId: id(12), zoneType: 'KEEP_OUT', polygonJson: JSON.stringify(zonePoints.map(([x,y]) => [x-2, y-.7])) },
  { ...zone, zoneId: id(13), active: false }, { ...zone, zoneId: id(14), mapId: id(20) },
  { ...zone, zoneId: id(15), polygonJson: { points: [...zonePoints, [null, 2]] } }];
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
const [png, paddedPng] = (await page.evaluate(({ widthPx, heightPx }) => {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx; canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f1f5f9'; ctx.fillRect(0, 0, widthPx, heightPx);
  const original = canvas.toDataURL('image/png');
  ctx.fillStyle = '#cdcdcd'; ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = '#111'; ctx.fillRect(114, 54, 53, 38);
  ctx.fillStyle = 'white'; ctx.fillRect(115, 55, 51, 36);
  return [original, canvas.toDataURL('image/png')];
}, source)).map(url => Buffer.from(url.split(',')[1], 'base64'));
let publishSecondMap = false;
const writes = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(() => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { username: 'admin', role: 'ADMIN' }, tokens: { accessToken: 'test-only' } })));
await page.route('**/api/v1/**', async route => {
  const req = route.request(), path = new URL(req.url()).pathname;
  const reply = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
  const list = rows => reply({ content: rows, totalPages: 1, last: true, totalElements: rows.length });
  if (req.method() !== 'GET') { writes.push(path); return reply({}); }
  if (path === '/api/v1/auth/me') return reply({ username: 'admin', role: 'ADMIN' });
  if (path === '/api/v1/maps') return list([{ mapId: id(1), mapName: 'Map đã sửa', status: 'ACTIVE', versionNo: 1 },
    { mapId: id(20), mapName: 'Tầng khác', status: 'ACTIVE', versionNo: 1 }]);
  if (path === `/api/v1/maps/${id(20)}/image-metadata`) return reply({ ...metadata, map_id: id(20), asset_hash: 'c'.repeat(64) });
  if (path === `/api/v1/maps/${id(20)}/presentation/published`) return publishSecondMap
    ? reply({ source: { ...source, mapId: id(20), assetHash: 'c'.repeat(64) }, document: { schemaVersion: 1, rotationDegrees: 0, features: [], backgroundColor: '#fff' } })
    : reply({}, 404);
  if (path.endsWith('/presentation/published')) return reply(presentationStatus === 200 ? published : { message: 'Không có giao diện' }, presentationStatus);
  if (path.endsWith('/image-metadata')) return reply(metadata);
  if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/png', body: path.includes(id(20)) ? paddedPng : png });
  if (path === '/api/v1/robots') return list([robot]);
  if (path.endsWith('/snapshot')) return reply({ observedAt: new Date().toISOString(), robot, mqttConnected: true, heartbeatFresh: true, activeJobId: job.jobId,
    selectedJobStepId: id(4), navigationSession: { sessionId: id(6) },
    latestPose: { ...localToWorld({ x: 4, y: 2 }, source), mapId: id(1), jobId: job.jobId, yawRad: .4,
      frameId: 'map', fresh: true, capturedAt: new Date().toISOString(), locationId: id(7) },
    navigationPlan: { mapId: id(1), mapAssetHash: source.assetHash, frameId: 'map', jobId: job.jobId,
      jobStepId: id(4), sessionId: id(6), endpointId: id(5), points: [localToWorld({ x: 4, y: 2 }, source), endpoint] } });
  if (path === '/api/v1/jobs') return list([job]);
  if (path === `/api/v1/jobs/${job.jobId}`) return reply({ job, steps: [] });
  if (path === '/api/v1/endpoints') return list(endpoints);
  if (path === '/api/v1/zones') return list(zones);
  if (path === '/api/v1/workflows/published') return reply([]);
  return list([]);
});

try {
  await page.goto(`${base}/admin/live-operations`);
  const canvas = page.locator('.rm-map-canvas'), svg = canvas.locator('svg');
  await expect(canvas).toHaveAttribute('data-map-view', 'published');
  await expect(canvas.getByText('Vị trí trên bản đã sửa', { exact: true }).last()).toBeVisible();
  await expect(canvas.locator('.rm-position')).toHaveCount(1);
  await expect(canvas.locator('.rm-plan')).toHaveCount(1);
  await expect(canvas.locator('image')).toHaveCount(0);
  await expect(canvas.locator('[data-feature-id="saved-door"], [data-feature-id="saved-corridor"], [data-feature-id="old-sign"]')).toHaveCount(0);
  const zoneLayer = canvas.locator('polygon[data-zone-id]'), pointLayer = canvas.locator('circle[data-endpoint-id]');
  await expect(zoneLayer).toHaveCount(2);
  await expect(zoneLayer.first()).toHaveAttribute('stroke-dasharray', '6 3');
  await expect(zoneLayer.first()).toHaveAttribute('fill', '#2563eb');
  await expect(zoneLayer.last()).toHaveAttribute('fill', '#e11d48');
  await expect(pointLayer).toHaveCount(2);
  await expect(pointLayer.first()).toHaveAttribute('fill', '#2563eb');
  const stationGlyph = canvas.locator('[data-charging-station]');
  await expect(stationGlyph).toHaveCount(1);
  await expect(canvas.locator(`[data-feature-id="${station.id}"] [data-charging-station]`)).toBeVisible();
  await expect(stationGlyph.locator('path').first()).toHaveAttribute('fill', '#047857');
  await expect(zoneLayer.first().locator('title')).toContainText('Hành lang chậm');
  await expect(pointLayer.first().locator('title')).toHaveText('Quầy tiếp đón');
  const roomLabel = canvas.getByText(room.label, { exact: true });
  await expect(roomLabel).toBeVisible();
  const roomOverlap = await roomLabel.evaluate((label, endpointId) => {
    const dot = label.ownerSVGElement.querySelector(`circle[data-endpoint-id="${endpointId}"]`);
    const center = new DOMPoint(dot.cx.baseVal.value, dot.cy.baseVal.value).matrixTransform(dot.getScreenCTM());
    const bounds = label.getBoundingClientRect();
    return {
      overlaps: center.x >= bounds.left && center.x <= bounds.right && center.y >= bounds.top && center.y <= bounds.bottom,
      labelOnTop: Boolean(dot.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  }, room.endpointId);
  assert.deepEqual(roomOverlap, { overlaps: true, labelOnTop: true }, 'The room name must paint over the endpoint at its center');
  await canvas.locator(`circle[data-endpoint-id="${room.endpointId}"]`).hover();
  const alignment = await canvas.evaluate(node => {
    const at = (selector, x, y) => {
      const el = node.querySelector(selector), p = node.querySelector('svg').createSVGPoint();
      p.x = x; p.y = y; const result = p.matrixTransform(el.getScreenCTM()); return { x: result.x, y: result.y };
    };
    const dot = node.querySelector('circle[data-endpoint-id]'), vertex = node.querySelector('polygon[data-zone-id]').points.getItem(0);
    return { robot: at('.rm-position', 0, 0), marker: at('[data-feature-id="robot-marker"]', 4, 4),
      endpoint: at('circle[data-endpoint-id]', dot.cx.baseVal.value, dot.cy.baseVal.value),
      zone: at('polygon[data-zone-id]', vertex.x, vertex.y),
      destination: at('.rm-destination', 0, 0), endMarker: at('[data-feature-id="destination-marker"]', 7, 4) };
  });
  for (const [a, b] of [[alignment.robot, alignment.marker], [alignment.destination, alignment.endMarker],
    [alignment.endpoint, alignment.endMarker], [alignment.zone, alignment.endMarker]]) {
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .01, 'live coordinates must align with edited map features');
  }
  const originalView = await svg.getAttribute('viewBox');
  const layers = page.getByRole('group', { name: 'Lớp bản đồ', exact: true });
  await layers.getByRole('button', { name: 'Vùng' }).click();
  await expect(zoneLayer).toHaveCount(0);
  await expect(pointLayer).toHaveCount(2);
  await layers.getByRole('button', { name: 'Điểm đích' }).click();
  await expect(pointLayer).toHaveCount(0);
  await expect(roomLabel).toBeVisible();
  await expect(canvas.locator('.rm-destination')).toHaveCount(1);
  await layers.getByRole('button', { name: 'Vùng' }).click();
  await layers.getByRole('button', { name: 'Điểm đích' }).click();
  await page.getByRole('button', { name: 'Phóng to bản đồ', exact: true }).click();
  await expect(svg).not.toHaveAttribute('viewBox', originalView);
  await page.getByRole('button', { name: 'Vừa khung', exact: true }).click();
  await expect(svg).toHaveAttribute('viewBox', originalView);
  await page.getByRole('button', { name: 'Theo robot', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Theo robot', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Vừa khung', exact: true }).click();
  await expect(svg).toHaveAttribute('viewBox', originalView);
  await expect(page.getByRole('button', { name: 'Theo robot', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await mkdir('.workstation-build/monitor-presentation', { recursive: true });
  await canvas.screenshot({ path: '.workstation-build/monitor-presentation/edited-live-map.png' });
  await page.getByRole('button', { name: 'Theo robot', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 850 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await canvas.screenshot({ path: '.workstation-build/monitor-presentation/mobile-map.png' });
  const refresh = async () => { await page.getByRole('button', { name: 'Làm mới', exact: true }).click(); };
  presentationStatus = 404; await refresh();
  await expect(canvas).toHaveAttribute('data-map-view', 'original');
  await expect(page.locator('.rm-presentation-status')).toContainText('Chưa có giao diện đã áp dụng');
  await expect(canvas.locator('image')).toHaveCount(1);
  await expect(zoneLayer).toHaveCount(2);
  await expect(zoneLayer.first()).toHaveAttribute('stroke-dasharray', '6 3');
  await expect(pointLayer).toHaveCount(2);
  await expect(canvas.locator(`[data-endpoint-id="${station.endpointId}"] [data-charging-station]`)).toBeVisible();
  await expect(canvas.locator('.rm-position')).toHaveCount(1);
  presentationStatus = 200; published.source.assetHash = 'b'.repeat(64); await refresh();
  await expect(page.locator('.rm-presentation-status')).toContainText('không khớp');
  await expect(canvas).toHaveAttribute('data-map-view', 'original');
  published.source.assetHash = source.assetHash; published.document.features = []; await refresh();
  await expect(canvas).toHaveAttribute('data-map-view', 'published');
  await expect(canvas.locator('image')).toHaveCount(1);
  await expect(canvas.locator('.mp-map-content')).toHaveAttribute('transform', 'rotate(-20 5 3)');
  published.document.features = [savedDoor, savedCorridor, savedLandmark]; published.document.rotationDegrees = -25; await refresh();
  await expect(canvas.locator('.mp-map-content')).toHaveAttribute('transform', 'rotate(-25 5 3)');
  await expect(canvas.locator('image')).toHaveCount(1);
  await expect(canvas.locator('[data-feature-id]')).toHaveCount(0);
  await expect(pointLayer).toHaveCount(2);
  published.document.features = [feature('robot-marker', 4)]; published.document.rotationDegrees = 90; await refresh();
  await expect(canvas.locator('.mp-map-content')).toHaveAttribute('transform', 'rotate(90 5 3)');
  await expect(svg).toHaveAttribute('viewBox', '2.5 -0.5 3 5');
  presentationStatus = 503; await refresh();
  await expect(canvas).toHaveAttribute('data-map-view', 'published');
  await expect(svg).toHaveAttribute('viewBox', '2.5 -0.5 3 5');
  await page.getByLabel('Bản đồ đang hoạt động').selectOption(id(20));
  await expect(canvas.locator(`[data-zone-id="${id(14)}"]`)).toBeVisible();
  await expect(zoneLayer).toHaveCount(1);
  await expect(pointLayer).toHaveCount(1);
  await expect(pointLayer).toHaveAttribute('data-endpoint-id', id(10));
  await expect.poll(() => svg.evaluate(el => el.viewBox.baseVal.x > 100 && el.viewBox.baseVal.width < 90)).toBe(true);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(canvas.locator('.rm-map-3d-scene canvas')).toBeVisible();
  await layers.getByRole('button', { name: 'Vùng' }).click();
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(zoneLayer).toHaveCount(0);
  await expect(pointLayer).toHaveCount(1);
  publishSecondMap = true; await refresh();
  await expect(canvas).toHaveAttribute('data-map-view', 'published');
  await expect.poll(() => svg.evaluate(el => el.viewBox.baseVal.x > 5 && el.viewBox.baseVal.width < 4.5)).toBe(true);
  assert.deepEqual(writes, [], 'map monitoring must not modify navigation data');
  assert.deepEqual(errors, []);
  console.log('Live edited map passed: room labels over endpoints, rotation, coordinate alignment, follow, zoom, fallback, refresh, mobile and read-only API calls.');
} catch (error) {
  console.error('Monitor page errors:', errors, 'URL:', page.url(), 'Page:', await page.locator('body').innerText().catch(() => 'unavailable'));
  throw error;
} finally { await browser.close(); }
