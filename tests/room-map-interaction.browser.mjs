import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { localToWorld } from '../src/features/facility/mapPresentation.js';
import { mapImage } from './fixtures/map-image.mjs';

const base = process.env.TEST_URL || 'http://localhost:5173';
const source = {
  mapId: 'm1', assetHash: 'a'.repeat(64), frameId: 'map', widthPx: 120, heightPx: 80,
  widthM: 12, heightM: 8, resolutionMPerPixel: .1, originXM: -3, originYM: 1, originYawRad: .25,
};
const metadata = {
  map_id: source.mapId, asset_hash: source.assetHash, frame_id: source.frameId,
  width_px: source.widthPx, height_px: source.heightPx, width_m: source.widthM, height_m: source.heightM,
  resolution_m_per_pixel: source.resolutionMPerPixel, origin_x_m: source.originXM,
  origin_y_m: source.originYM, origin_yaw_rad: source.originYawRad, navigation_reload_safe: true,
};
const rooms = ['Phòng X-quang', 'Phòng thuốc'].map((roomName, i) => ({
  roomId: 'r' + i, roomCode: 'ROOM_0' + i, floorId: 'f1', roomName, roomType: 'GENERAL', active: true, publicVisible: true,
}));
const endpoint = (endpointId, roomId, endpointName, x) => ({
  endpointId, endpointName, roomId, mapId: source.mapId, endpointCode: endpointId.toUpperCase(),
  endpointType: 'WAYPOINT', active: true, accessible: true, publicVisible: true, yawRad: 0,
  ...localToWorld({ x, y: 3 }, source),
});
const endpoints = [endpoint('inside', 'r0', 'Trong phòng X-quang', 2),
  endpoint('outside', 'r0', 'Trước phòng X-quang', 5.75), endpoint('pharmacy', 'r1', 'Quầy thuốc', 8)];
const features = rooms.map(({ roomId, roomName }, i) => {
  const x = 1 + i * 6;
  return { id: 'room-' + i, type: 'ROOM', roomId, label: roomName, color: '#2563eb', fontSizeM: .23, lineWidthM: .03,
    points: [{ x, y: 2 }, { x: x + 4, y: 2 }, { x: x + 4, y: 6 }, { x, y: 6 }] };
});
const published = { source, revision: 1, document: { schemaVersion: 1, backgroundColor: '#ffffff', rotationDegrees: -15, features } };
const catalog = { rooms, endpoints, floors: [{ floorId: 'f1', floorName: 'Tầng 1', active: true }],
  maps: [{ ...source, mapName: 'Tầng 1', floorId: 'f1', status: 'ACTIVE', versionNo: 1 }] };
const account = { accountId: 'admin', role: 'ADMIN', username: 'admin' };
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [], writes = [];
page.on('pageerror', error => errors.push(error.message));
page.setDefaultTimeout(10000);
try {
  const png = await mapImage(page, source.widthPx, source.heightPx, [[58, 37, 4, 5, '#000']]);
  await page.addInitScript(account => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account, tokens: { accessToken: 'fixture' } })), account);
  await page.route('**/api/v1/**', route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const reply = json => route.fulfill({ json });
    if (req.method() !== 'GET') { writes.push(path); return reply({}); }
    if (path === '/api/v1/auth/me') return reply(account);
    if (path.endsWith('/image-metadata')) return reply(metadata);
    if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/png', body: png });
    if (path.endsWith('/presentation/published')) return reply(published);
    const content = catalog[path.split('/').at(-1)] || [];
    return reply({ content, totalPages: 1, last: true, totalElements: content.length });
  });
  await page.goto(base + '/admin/facility?tab=rooms');
  const map = page.locator('.rmw-canvas[data-map-view="published"]');
  const svg = map.locator('svg.mp-canvas');
  const list = page.getByRole('complementary', { name: 'Danh sách phòng quản trị' });
  const selected = page.locator('.rw-point-card[aria-pressed=true]');
  const marker = id => map.locator('[data-endpoint-id="' + id + '"]');
  const polygon = id => map.locator('[data-room-id="' + id + '"]');
  const button = name => page.getByRole('button', { name, exact: true });
  await expect(svg).toBeVisible();
  await expect(polygon('r0')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.rw-point-card')).toHaveCount(2);
  // Chrome scales native SVG outlines in map metres. Keyboard focus must use
  // a visible, fixed-width stroke on both the room and the pin instead.
  await svg.press('Tab');
  const focusedRoom = polygon('r0');
  await expect(focusedRoom).toBeFocused();
  await expect(focusedRoom).toHaveCSS('outline-style', 'none');
  await expect(focusedRoom).toHaveCSS('vector-effect', 'non-scaling-stroke');
  await expect(focusedRoom).not.toHaveCSS('stroke', 'none');
  await page.keyboard.press('Tab');
  await expect(polygon('r1')).toBeFocused();
  await page.keyboard.press('Tab');
  const focusedPoint = map.locator('[data-endpoint-id]:focus');
  await expect(focusedPoint).toHaveCSS('outline-style', 'none');
  const ring = focusedPoint.locator('circle').first();
  await expect(ring).toHaveCSS('vector-effect', 'non-scaling-stroke');
  await expect(ring).not.toHaveCSS('stroke', 'none');
  await marker('outside').click();
  await expect(selected).toContainText('Trước phòng X-quang');
  await page.locator('.rw-point-card').filter({ hasText: 'Trong phòng X-quang' }).click();
  await expect(marker('inside')).toHaveAttribute('aria-pressed', 'true');
  const search = page.getByLabel('Tìm kiếm phòng');
  await search.fill('X-quang');
  await expect(list.getByRole('button', { name: /Phòng thuốc/ })).toHaveCount(0);
  await polygon('r1').click();
  await expect(search).toHaveValue('');
  await expect(list.getByRole('button', { name: /Phòng thuốc/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(selected).toContainText('Quầy thuốc');
  await list.getByRole('button', { name: /Phòng X-quang/ }).click();
  await expect(polygon('r0')).toHaveAttribute('aria-pressed', 'true');
  await button('Mở rộng bản đồ').click();
  await expect(list).toBeHidden();
  await button('Lớp bản đồ').click();
  const showPins = page.getByRole('checkbox', { name: 'Điểm đích' });
  await showPins.uncheck();
  await expect(marker('pharmacy')).toHaveCount(0);
  await expect(marker('inside')).toBeVisible();
  await showPins.check();
  await expect(marker('pharmacy')).toBeVisible();
  await button('Đóng tùy chọn').click();
  await button('Thu gọn bản đồ').click();
  await expect(list).toBeVisible();

  const fitted = await svg.getAttribute('viewBox');
  await button('Phóng to bản đồ').click();
  await expect(svg).not.toHaveAttribute('viewBox', fitted);
  await button('Vừa khung bản đồ').click();
  await expect(svg).toHaveAttribute('viewBox', fitted);

  // A displayed map rotation and a non-zero ROS origin must both be undone on placement.
  await marker('outside').click();
  await button('Chỉnh sửa điểm').click();
  const form = page.getByRole('form', { name: 'Chỉnh sửa điểm đến' });
  const x = form.getByLabel('X (m)', { exact: true }), y = form.getByLabel('Y (m)', { exact: true });
  const initial = await x.inputValue();
  await button('Đặt lại vị trí / hướng').click();
  const heading = form.getByLabel('Hướng đến (độ)', { exact: true });
  await svg.scrollIntoViewIfNeeded();
  const screen = local => svg.locator('.mp-map-content').evaluate((node, point) => {
    const p = new DOMPoint(point.x, point.y).matrixTransform(node.getScreenCTM());
    return { x: p.x, y: p.y };
  }, { x: local.x, y: source.heightM - local.y });
  const drag = async (from, to) => {
    const a = await screen(from), b = await screen(to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
  };
  const expectPose = async local => {
    const expected = localToWorld(local, source);
    await expect.poll(async () => Math.hypot(Number(await x.inputValue()) - expected.xM, Number(await y.inputValue()) - expected.yM)).toBeLessThan(.001);
    await expect.poll(async () => Math.abs(Number(await heading.inputValue()) - source.originYawRad * 180 / Math.PI)).toBeLessThan(.01);
  };
  const blocked = await screen({ x: 6, y: 4 });
  await page.mouse.click(blocked.x, blocked.y);
  await expect(x).toHaveValue(initial);
  await expect(button('Hủy đặt điểm')).toBeVisible();
  const local = { x: 6.35, y: 4.55 }, moved = { x: 6.85, y: 5.05 };
  await drag(local, { x: 7.35, y: local.y });
  await expectPose(local);
  // Dragging the marker moves the point and keeps its existing heading.
  await drag(local, moved);
  await expectPose(moved);
  await form.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(selected).toContainText('Trước phòng X-quang');
  await button('Chỉnh sửa điểm').click();
  await expect(x).toHaveValue(initial);
  await button('Bỏ thay đổi').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await button('Xem danh sách phòng').click();
  await expect(search).toBeInViewport();
  await list.getByRole('button', { name: /Phòng thuốc/ }).click();
  await expect(map).toBeInViewport({ ratio: .9 });
  await expect(marker('pharmacy')).toHaveAttribute('aria-pressed', 'true');
  // A stale presentation must never overlay the selected floor scan.
  published.source = { ...source, assetHash: 'b'.repeat(64) };
  await button('Tải lại phòng').click();
  const original = page.locator('.rmw-canvas[data-map-view="original"]');
  await expect(original).toBeVisible();
  await expect(original.locator('[data-room-id]')).toHaveCount(0);
  await expect(original.locator('[data-endpoint-id="pharmacy"]')).toBeVisible();
  assert.deepEqual(writes, [], 'Selection, placement and discarding a draft must not mutate backend data');
  assert.deepEqual(errors, []);
  console.log('PASS: published map, two-way selection, search, zoom, blocked floor, rotated placement, heading, drag and discard. All APIs mocked.');
} finally { await browser.close(); }
