import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { mapImage } from './fixtures/map-image.mjs';

const base = process.env.TEST_BASE_URL || process.env.TEST_URL || 'http://localhost:5173';
const account = { accountId: 'test-patrol-admin', username: 'test', role: 'ADMIN' };
const first = { mapId: 'a', mapName: 'Khu khám', status: 'ACTIVE', versionNo: 2, floorId: 'f1' };
const second = { mapId: 'b', mapName: 'Khu nội trú', status: 'ACTIVE', versionNo: 4, floorId: 'f2' };
const old = { mapId: 'c', mapName: 'Sơ đồ cũ', status: 'ARCHIVED', versionNo: 1, floorId: 'f1' };
const robot = { robotId: 'robot', currentMapId: second.mapId, robotName: 'MAR-02', status: 'IDLE' };
const stops = map => [1, 2, 3].map(number => ({
  mapId: map.mapId, endpointId: map.mapId + number, endpointName: map.mapName + ' ' + number,
  xM: 2 * number, yM: 3, yawRad: 0, active: true, accessible: true,
}));
const routeFor = map => ({
  routeId: 'route-' + map.mapId, workflowId: 'template', name: 'Tuyến ' + map.mapName,
  inputs: { map_id: map.mapId, patrol_repeat_count: 1, max_speed_mps: .25,
    checkpoints: stops(map).map(endpoint => ({ endpoint_id: endpoint.endpointId })) },
});
const endpoints = [first, second, old].flatMap(stops);
endpoints.push({ ...endpoints[0], endpointId: 'disabled', endpointName: 'Điểm đã tắt', active: false });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [], writes = [];
let maps = [old], saved = [];
page.setDefaultTimeout(8000);
page.on('pageerror', error => errors.push(error.message));
try {
  const png = await mapImage(page, 100, 60);
  await page.addInitScript(account => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account, tokens: { accessToken: 'fixture' } })), account);
  await page.route('**/*', route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith('/api/')) return url.origin === new URL(base).origin ? route.continue() : route.abort();
    const reply = json => route.fulfill({ json });
    if (req.method() !== 'GET') { writes.push(path); return route.abort(); }
    if (path === '/api/v1/auth/me') return reply(account);
    if (path.endsWith('/templates')) return reply([]);
    if (path.endsWith('/presentation/published')) return route.fulfill({ status: 404, json: {} });
    if (path.endsWith('/image-metadata')) return reply({
      map_id: path.split('/').at(-2), width_px: 100, height_px: 60, width_m: 10, height_m: 6,
      origin_x_m: 0, origin_y_m: 0, origin_yaw_rad: 0, resolution_m_per_pixel: .1, frame_id: 'map',
    });
    if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/png', body: png });
    const rows = { maps, endpoints, robots: [robot], 'patrol-routes': saved,
      floors: [{ floorId: 'f1', floorName: 'Tầng 1' }, { floorId: 'f2', floorName: 'Tầng 2' }] };
    const content = rows[path.split('/').at(-1)] || [];
    return reply({ content, last: true, totalPages: 1, totalElements: content.length });
  });
  const home = base + '/admin/patrol';
  const region = name => page.getByRole('region', { name, exact: true });
  const button = (parent, name) => parent.getByRole('button', { name, exact: true });
  const strip = region('Bản đồ tuần tra');
  const preview = region('Xem trước bản đồ tuần tra').locator('.pt-map-svg');
  const library = region('Thư viện tuyến tuần tra');
  const detail = region('Chi tiết tuyến đã lưu');
  const filter = page.getByRole('combobox', { name: 'Bản đồ tuần tra', exact: true });
  const form = page.getByRole('dialog', { name: 'Tạo tuyến tuần tra', exact: true });
  const newRoute = () => button(library, 'Tạo tuyến tuần tra').click();
  const formMap = form.getByRole('combobox', { name: 'Bản đồ', exact: true });
  const point = form.getByRole('combobox', { name: 'Điểm đến 1', exact: true });
  const confirm = page.getByRole('dialog', { name: 'Xác nhận thao tác' });
  const card = map => library.getByRole('button', { name: new RegExp(routeFor(map).name) });

  await page.goto(home);
  await expect(strip.getByRole('link', { name: 'Kích hoạt bản đồ' })).toHaveAttribute('href', '/admin/map');
  await expect(filter).toHaveCount(0);
  await expect(page.locator('.pt-map-svg')).toHaveCount(0);

  // The only active map wins even if the robot points elsewhere and no route exists.
  maps = [old, first];
  await page.goto(home);
  await expect(strip).toContainText(first.mapName);
  await expect(strip).toContainText('Tầng 1');
  await expect(strip).toContainText('v2');
  await expect(strip).toContainText('3 điểm đến khả dụng');
  await expect(filter).toHaveCount(0);
  await expect(preview).toHaveAttribute('aria-label', /Khu khám/);
  await newRoute();
  await expect(formMap).toHaveCount(0);
  await expect(form.getByRole('group', { name: 'Bản đồ tuần tra' })).toContainText('3 điểm khả dụng');
  await expect(point.locator('option')).toHaveCount(4);
  await button(form, 'Thêm Khu khám 2 vào tuyến').click();
  await expect(point).toHaveValue('a2');
  await button(form, 'Thêm Khu khám 1 vào tuyến').click();
  await button(form, 'Thêm Khu khám 3 vào tuyến').click();
  await expect(form.locator('[data-patrol-leg]')).toHaveCount(2);
  await button(form, 'Mô phỏng').click();
  await expect(form.locator('[data-patrol-simulation-robot]')).toBeVisible();
  await button(form, 'Để sau').click();
  await expect(form).toHaveCount(0);
  await expect(button(library, 'Tạo tuyến tuần tra')).toBeEnabled();

  // Returning from Map Studio should pick up a new activation without a reload.
  maps = [old, { ...first, status: 'INACTIVE' }, second];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(strip).toContainText(second.mapName);
  await expect(preview).toHaveAttribute('aria-label', /Khu nội trú/);

  // An active robot map takes precedence over the first map. Changing it
  // filters the route list, updates the preview and determines the next draft.
  maps = [old, first, second];
  saved = maps.map(routeFor);
  await page.goto(home);
  await expect(filter).toHaveValue(second.mapId);
  await expect(card(second)).toHaveAttribute('aria-pressed', 'true');
  await expect(card(first)).toHaveCount(0);
  await expect(card(old)).toHaveCount(0);
  await expect(detail).toContainText(routeFor(second).name);
  // Auto-selected route IDs written into the URL must follow activations.
  await expect(page).toHaveURL(/routeId=route-b/);
  maps = [old, first, { ...second, status: 'INACTIVE' }];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(/routeId=route-a/);
  await expect(card(first)).toHaveAttribute('aria-pressed', 'true');
  await expect(detail).toContainText(routeFor(first).name);
  maps = [old, first, second];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(filter).toHaveValue(second.mapId);
  await expect(page).toHaveURL(/routeId=route-b/);
  // A map with no routes should stay empty, even after refreshing the URL.
  saved = [old, second].map(routeFor);
  maps = [old, first, { ...second, status: 'INACTIVE' }];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(home);
  await expect(preview).toHaveAttribute('aria-label', /Khu khám/);
  await page.reload();
  await expect(preview).toHaveAttribute('aria-label', /Khu khám/);
  await expect(detail).toHaveCount(0);
  maps = [old, first, second];
  saved = maps.map(routeFor);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(/routeId=route-b/);
  await button(library, 'Xem tất cả tuyến').click();
  await expect(card(old)).toBeVisible();
  await filter.selectOption(first.mapId);
  await expect(card(first)).toHaveAttribute('aria-pressed', 'true');
  await expect(card(second)).toHaveCount(0);
  await expect(detail.locator('.pt-map-svg')).toHaveAttribute('aria-label', /Khu khám/);
  await newRoute();
  await expect(formMap).toHaveValue(first.mapId);
  await point.selectOption('a1');
  await formMap.selectOption(second.mapId);
  await button(confirm, 'Hủy').click();
  await expect(formMap).toHaveValue(first.mapId);
  await expect(point).toHaveValue('a1');
  await formMap.selectOption(second.mapId);
  await button(confirm, 'Xác nhận').click();
  await expect(formMap).toHaveValue(second.mapId);
  await expect(point).toHaveValue('');
  await expect(point.locator('option[value="a1"]')).toHaveCount(0);
  await expect(point.locator('option[value="b1"]')).toHaveCount(1);

  // A draft with no targets follows a newly active map. A bound draft stays put.
  maps = [old, first, { ...second, status: 'INACTIVE' }];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(formMap).toHaveCount(0);
  await expect(point.locator('option[value="a1"]')).toHaveCount(1);
  await point.selectOption('a1');
  maps = [old, { ...first, status: 'INACTIVE' }, second];
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(form).toContainText('Bản đồ của tuyến không còn hoạt động');
  await expect(point).toHaveValue('a1');
  await expect(button(form, 'Lưu tuyến tuần tra')).toBeDisabled();

  // A deep link to a retired route stays on the original map, in read-only mode.
  maps = [old, first, second];
  await page.goto(home + '?routeId=' + routeFor(old).routeId);
  await expect(detail).toContainText(routeFor(old).name);
  await expect(detail.locator('.pt-map-svg')).toHaveAttribute('aria-label', /Sơ đồ cũ/);
  await expect(button(detail, 'Chạy ngay')).toBeDisabled();
  await expect(button(detail, 'Đặt lịch')).toBeDisabled();
  await expect(page).toHaveURL(/routeId=route-c/);
  assert.deepEqual(errors, []);
  assert.deepEqual(writes, [], 'Previewing maps and changing the draft must not write to the backend');
  console.log('PASS: active map discovery, preview without routes, robot preference, filtered routes, draft confirmation and archived route guard.');
} finally { await browser.close(); }
