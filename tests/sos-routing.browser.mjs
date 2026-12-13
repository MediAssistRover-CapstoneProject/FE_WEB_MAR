import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { mapImage } from './fixtures/map-image.mjs';

const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE });
const base = process.env.TEST_BASE_URL || 'http://localhost:5173';
async function fixture(role = 'ADMIN') {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const account = { accountId: 'actor', role, fullName: 'Admin test' };
  await context.addInitScript(account => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account, tokens: { accessToken: 'fixture-only' } })), account);
  const page = await context.newPage();
  const png = await mapImage(page, 200, 120);
  const state = { reason: 'NO_ENDPOINT_ON_ACTIVE_MAP', fail: false, failDetail: false, writes: [], reads: [], errors: [],
    row: { incidentId: 'incident', incidentType: 'SOS', status: 'OPEN', severity: 'CRITICAL', rowVersion: 3,
      sosRoutingStatus: 'ROOM_UNAVAILABLE', occurredAt: new Date(Date.now() - 7 * 60000).toISOString(), description: 'SOS test',
      mapId: 'bdf6503a-d38e-4bde-9a67-763e91668593', endpointId: 'hall', xM: 3, yM: 4 } };
  page.on('pageerror', error => state.errors.push(error.message));
  const snapshot = () => ({ incident: state.row, canRetry: !state.row.sosResponderAccountId,
    eligibility: { status: state.reason === 'READY' ? 'ASSIGNED' : 'ROOM_UNAVAILABLE', reason: state.reason, roomName: state.reason === 'READY' ? 'SOS_01' : 'SOS_04' } });
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith('/api/v1/')) return url.origin === new URL(base).origin ? route.continue() : route.abort();
    const reply = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (req.method() !== 'GET') {
      state.writes.push(path);
      assert.equal(path, '/api/v1/emergency-incidents/incident/retry-routing');
      assert.deepEqual(req.postDataJSON(), { rowVersion: state.row.rowVersion });
      if (state.fail) return reply({ message: 'Ca trực đã thay đổi' }, 409);
      if (state.reason === 'READY') { state.row.sosResponderAccountId = 'staff'; state.row.sosRoutingStatus = 'ASSIGNED'; state.row.rowVersion++; }
      return reply(snapshot());
    }
    state.reads.push(path);
    if (path.endsWith('/image-metadata')) return reply({ map_id: state.row.mapId, width_px: 200, height_px: 120,
      width_m: 10, height_m: 6, resolution_m_per_pixel: .05, origin_x_m: 0, origin_y_m: 0, origin_yaw_rad: 0, frame_id: 'map',
      pixel_center_to_map: [[.05, 0, .025], [0, -.05, 5.975], [0, 0, 1]] });
    if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/png', body: png });
    if (path.endsWith('/presentation/published')) return reply({}, 404);
    if (path.endsWith('/routing')) return reply(snapshot());
    if (path === '/api/v1/emergency-incidents/incident') return state.failDetail
      ? reply({ message: 'Chi tiết đang gián đoạn' }, 503) : reply(state.row);
    if (path === '/api/v1/auth/me') return reply(account);
    const paged = rows => ({ content: rows, totalElements: rows.length, totalPages: rows.length ? 1 : 0, last: true });
    if (path === '/api/v1/maps') return reply(paged([{ mapId: state.row.mapId, mapName: 'Khu khám', floorId: 'floor-2' }]));
    if (path === '/api/v1/floors') return reply(paged([{ floorId: 'floor-1', floorName: 'Tầng 1' }, { floorId: 'floor-2', floorName: 'Tầng 2' }]));
    if (path === '/api/v1/endpoints') return reply(paged([{ endpointId: 'hall', endpointName: 'Sảnh chính' }]));
    if (path === '/api/v1/emergency-incidents') return reply(paged(!url.searchParams.get('status') || url.searchParams.get('status') === state.row.status ? [state.row] : []));
    if (path === '/api/v1/admin/staff') return reply(paged([{ account: { accountId: 'staff', fullName: 'Nhân viên trực SOS' } }]));
    return reply(paged([]));
  });
  await page.goto(base + '/admin/emergency-center');
  await page.locator('.ec-detail-header').waitFor();
  return { context, page, state };
}
try {
  const f = await fixture();
  const card = f.page.getByRole('region', { name: 'Kiểm tra điều phối SOS' });
  await expect(card).toContainText('SOS_04');
  await expect(card).toContainText('Phòng SOS chưa có điểm đang bật');
  await expect(card.getByRole('link', { name: /Kiểm tra ca trực/ })).toHaveAttribute('href', '/admin/staff-shifts');
  await expect(card.getByRole('link', { name: /Kiểm tra phòng SOS/ })).toHaveAttribute('href', '/admin/facility?tab=rooms');
  const map = f.page.locator('.ec-map-card');
  await expect(f.page.locator('.ec-detail-header')).toContainText('Sảnh chính · Tầng 2');
  await expect(map.locator('.ec-map-heading')).toContainText('Khu khám');
  await expect(map.locator('.ec-sos-marker')).toBeVisible();
  await expect(map.locator('.ec-map-legend')).toContainText('Điểm SOS');
  await expect(map.locator('.ec-observation-marker')).toHaveCount(0);
  await expect(f.page.locator('.ec-wait-banner.is-overdue')).toContainText('Đã chờ 7 phút');
  await expect(f.page.locator('.ec-camera')).toHaveCount(0);
  await expect(f.page.locator('.ec-timeline')).toBeVisible();
  const mapBox = await map.boundingBox(), routingBox = await card.boundingBox();
  assert.ok(mapBox.x + mapBox.width <= routingBox.x && Math.abs(mapBox.y - routingBox.y) < 5,
    'desktop shows the SOS map and dispatch side by side');
  const retry = card.getByRole('button', { name: 'Điều phối lại', exact: true });
  await expect(retry).toBeEnabled();
  f.state.failDetail = true;
  await f.page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(f.page.locator('.ec-detail').getByRole('alert')).toContainText('Chi tiết đang gián đoạn');
  await expect(retry).toBeDisabled();
  f.state.failDetail = false;
  await f.page.getByRole('button', { name: 'Tải lại chi tiết', exact: true }).click();
  await expect(retry).toBeEnabled();
  assert.equal(f.state.writes.length, 0, 'Preview must not route an incident');
  f.state.fail = true;
  await retry.click();
  await expect(f.page.locator('.mar-toast-error')).toContainText('Ca trực đã thay đổi');
  await expect(retry).toBeDisabled();
  f.state.fail = false; f.state.reason = 'READY';
  await card.getByRole('button', { name: 'Kiểm tra lại', exact: true }).click();
  await expect(card).toContainText('SOS_01');
  await expect(card).toContainText('đúng một nhân viên');
  await f.page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  const compactMap = await map.boundingBox(), compactRouting = await card.boundingBox();
  assert.ok(compactMap.y + compactMap.height <= compactRouting.y, 'mobile stacks dispatch below the SOS map');
  await mkdir('.workstation-build/sos-routing', { recursive: true });
  await f.page.screenshot({ path: '.workstation-build/sos-routing/mobile.png', fullPage: true });
  assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await retry.click();
  await expect(card).toHaveCount(0);
  await expect(f.page.locator('.mar-toast-success')).toContainText('Đã điều phối sự cố');
  await expect(f.page.locator('.ec-info-card').first()).toContainText('Nhân viên trực SOS');
  assert.equal(f.state.writes.length, 2);
  assert.deepEqual(f.state.errors, []);
  await f.context.close();
  const s = await fixture('STAFF');
  await expect(s.page.getByRole('button', { name: 'Điều phối lại', exact: true })).toHaveCount(0);
  assert.equal(s.state.reads.some(path => path.endsWith('/routing')), false);
  assert.equal(s.state.writes.length, 0);
  assert.deepEqual(s.state.errors, []);
  await s.context.close();
  console.log('PASS: read-only diagnosis, inactive-map reason, conflict refresh, correct SOS room, assignment, staff permissions and mobile layout; all APIs mocked.');
} finally { await browser.close(); }
