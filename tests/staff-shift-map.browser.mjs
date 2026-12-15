import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5175';
const output = '.workstation-build/staff-shift-map';
const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const at = (hour, minutes = 0) => new Date(Date.parse('2026-12-15T00:00:00+07:00') + (60 * hour + minutes) * 60000).toISOString();
const account = { accountId: id(50), username: 'schedule', fullName: 'MediAssist Admin', role: 'ADMIN' };
const floor = { floorId: id(10), floorName: 'Tầng 1', floorCode: 'T1', active: true };
const map = { mapId: id(11), floorId: floor.floorId, mapName: 'Khu khám bệnh', assetHash: 'a'.repeat(64), versionNo: 2, status: 'ACTIVE' };
const rooms = ['Tiếp nhận SOS', 'Phòng thuốc', 'Tiêm chủng', 'Chỉnh hình', 'Khám tổng quát', 'Vật lý trị liệu']
  .map((roomName, i) => ({ roomId: id(101 + i), roomCode: `P.${101 + i}`, roomName, roomType: i ? 'NORMAL' : 'SOS',
    floorId: floor.floorId, active: true, operational: true }));
const staff = [
  [18, 'Nguyễn Lan Anh'], [24, 'Trần Minh Tú'], [32, 'Lê Hoài Nam'], [15, 'Phạm Thu Hà'],
  [41, 'Đỗ Quang Minh'], [29, 'Vũ Yến Phương'], [36, 'Bùi Khánh An'], [12, 'Lý Đức Huy'],
  [25, 'Lê Duy Khánh'], [16, 'Hoàng Ngọc Hân'], [28, 'Lê Hồng Vân'], [42, 'Đỗ Đức Minh'], [47, 'Nguyễn Thảo Linh'],
].map(([n, fullName]) => ({ staffProfileId: id(200 + n), staffCode: `NV0${n}`, active: true, account: { fullName, status: 'ACTIVE' } }));

function shift(index, roomNumber, hour, status = 'PLANNED', checkIn, checkOut) {
  const person = staff[index];
  return { shiftId: id(300 + index), shiftCode: `SHIFT-${index}`, shiftName: ['Ca đêm', 'Ca sáng', 'Ca chiều', 'Ca tối'][hour / 6],
    staffProfileId: person.staffProfileId, staffCode: person.staffCode, roomId: id(roomNumber), roomCode: `P.${roomNumber}`,
    startsAt: at(hour), endsAt: at(hour + 6), status, checkedInAt: checkIn, checkedOutAt: checkOut, slots: [], updatedAt: at(8, 20) };
}
const shifts = [
  shift(0, 103, 6), shift(1, 101, 6, 'ACTIVE', at(6)), shift(2, 102, 6, 'ACTIVE', at(6, 1)),
  shift(3, 104, 6, 'COMPLETED', at(6, 3), at(8, 15)),
  ...[101, 102, 103, 104].map((room, i) => shift(4 + i, room, 12)),
  shift(8, 101, 18), shift(9, 102, 18), shift(10, 101, 0, 'COMPLETED', at(0), at(6)),
  shift(11, 102, 0, 'COMPLETED', at(0), at(5, 40)),
];

// A published room drawing in map-local metres, with a central corridor and two non-selectable landmarks.
const source = { mapId: map.mapId, assetHash: map.assetHash, widthM: 15, heightM: 6.8, widthPx: 750, heightPx: 340,
  resolutionMPerPixel: .02, originXM: 0, originYM: 0, originYawRad: 0, frameId: 'map' };
const metadata = { map_id: map.mapId, asset_hash: map.assetHash, width_m: 15, height_m: 6.8, width_px: 750, height_px: 340,
  resolution_m_per_pixel: .02, origin_x_m: 0, origin_y_m: 0, origin_yaw_rad: 0, frame_id: 'map',
  pixel_center_to_map: [[.02, 0, .01], [0, -.02, 6.79], [0, 0, 1]] };
const features = [], endpoints = [];
const feature = (type, label, points) => ({ id: id(400 + features.length), type, label, points, color: '#475b76', lineWidthM: .06, fontSizeM: .25 });
for (const [i, number] of [101, 104, 105, 102, 103, 106].entries()) {
  const { roomId, roomCode, roomName, roomType } = rooms[number - 101];
  const x = (i % 3) * 4.2, y = i < 3 ? 4.2 : 0, top = i < 3 ? 6.8 : 2.6, endpointId = id(500 + number);
  features.push({ ...feature('ROOM', roomName, [{ x, y }, { x: x + 4.2, y }, { x: x + 4.2, y: top }, { x, y: top }]),
    roomId, roomCode, roomName, roomType, endpointId });
  endpoints.push({ endpointId, roomId, mapId: map.mapId, endpointName: roomName, active: true, accessible: true,
    endpointType: 'WAYPOINT', xM: x + 2.1, yM: y + 1.3 });
}
for (const [label, x, y] of [['HÀNH LANG', 7.5, 3.4], ['Trạm sạc', 13.8, 5.5], ['WC', 13.8, 1.3]]) {
  features.push(feature('LABEL', label, [{ x, y }]));
}
for (const top of [true, false]) {
  const wallY = top ? 6.8 : 0, doorY = top ? 4.2 : 2.6;
  features.push(feature('WALL', '', [{ x: 0, y: doorY }, { x: 0, y: wallY }, { x: 15, y: wallY }, { x: 15, y: doorY }]));
  for (const x of [4.2, 8.4, 12.6, 15]) {
    features.push(feature('WALL', '', [{ x: x - (x === 15 ? 1.6 : 3.4), y: doorY }, { x, y: doorY }, { x, y: wallY }]));
  }
}
const presentation = { source, revision: 3, document: { schemaVersion: 1, backgroundColor: '#fff', rotationDegrees: 0, features } };

// A compact floor with narrow rooms, off-centre labels and long internal codes.
// Reuse the same source scan, replacing only its published drawing and catalog.
function useSquareFloor() {
  map.mapName = 'final-map';
  rooms.length = endpoints.length = features.length = 0;
  const point = ([x, y]) => ({ x: 4.75 + x / 10, y: 5.9 - y / 10 });
  const wall = (...points) => features.push(feature('WALL', '', points.map(point)));
  function room(number, roomCode, roomName, x, y, w, h, anchor, cut = 0) {
    const roomId = id(number), endpointId = id(500 + number), roomType = number === 101 ? 'SOS' : 'NORMAL';
    const corners = [[x + cut, y], [x + w, y], [x + w, y + h], [x, y + h]];
    if (cut) corners.push([x, y + cut]);
    rooms.push({ roomId, roomCode, roomName, roomType, floorId: floor.floorId, active: true, operational: true });
    features.push({ ...feature('ROOM', roomName, corners.map(point)), roomId, roomCode, roomName, roomType, endpointId,
      labelPosition: point(anchor || [x + w / 2, y + h / 2]) });
    const center = point([x + w / 2, y + h / 2]);
    endpoints.push({ endpointId, roomId, mapId: map.mapId, endpointName: roomName, active: true, accessible: true,
      endpointType: 'WAYPOINT', xM: center.x, yM: center.y });
  }
  room(101, 'SOS_06', 'SOS', 10, 0, 15, 10, [19, 3]);
  room(104, 'ROOM_CHINHHINH', 'Chỉnh hình', 25, 0, 15, 10, [32, 2]);
  room(105, 'ROOM_WC', 'nhà vệ sinh', 40, 0, 15, 10, [47, 7]);
  room(102, 'ROOM_THUOC', 'Phòng thuốc', 10, 19, 12, 13);
  room(103, 'ROOM_TIEMCHUNG', 'Phòng tiêm chủng', 31, 19, 12, 13);
  room(107, 'ROOM_LETAN', 'lễ tân', 0, 40, 15, 10, [7, 47]);
  room(106, 'ROOM_TRILIEU', 'Vật lý trị liệu', 15, 40, 15, 10, [22, 47]);
  room(108, 'ROOM_SIEUAM', 'siêu âm', 30, 40, 15, 10, [37, 47]);
  room(109, 'ROOM_XQUANG', 'X-quang', 45, 35, 10, 15, [50, 46], 5);
  wall([0, 0], [55, 0], [55, 50], [0, 50], [0, 0]);
  wall([10, 0], [10, 10]);
  for (const x of [25, 40, 55]) wall([x - 5, 10], [x, 10], [x, 0]);
  for (const x of [10, 31]) wall([x + 12, 19], [x, 19], [x, 32], [x + 12, 32], [x + 12, 27]);
  for (const x of [15, 30, 45]) wall([x - 5, 40], [x, 40], [x, 50]);
  wall([50, 35], [55, 35]);
}
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const desktop = { width: 1600, height: 1080 }, mobile = { width: 390, height: 844 };
const page = await browser.newPage({ viewport: desktop, timezoneId: 'Europe/London' });
const writes = [], errors = [];
let mapAvailable = true;
page.on('pageerror', error => errors.push(error.message));
await page.clock.setFixedTime(new Date(at(8, 30)));
await page.addInitScript(account => localStorage.setItem('mediassist-rover.session',
  JSON.stringify({ account, tokens: { accessToken: 'fixture' } })), account);
const png = Buffer.from(await page.evaluate(({ widthPx, heightPx }) => {
  const canvas = document.createElement('canvas');
  canvas.width = widthPx; canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.strokeRect(1, 1, widthPx - 2, heightPx - 2);
  return canvas.toDataURL().split(',')[1];
}, source), 'base64');
await page.route('**/*', route => {
  const request = route.request(), { pathname, origin } = new URL(request.url());
  if (!pathname.startsWith('/api/v1/')) return origin === new URL(base).origin ? route.continue() : route.abort();
  const reply = (json, status = 200) => route.fulfill({ json, status });
  const list = rows => reply({ content: rows, totalElements: rows.length, totalPages: 1, last: true });
  if (request.method() !== 'GET') {
    const body = request.postDataJSON();
    writes.push({ method: request.method(), pathname, body });
    if (request.method() !== 'POST' || pathname !== '/api/v1/admin/shifts') return reply({}, 405);
    const row = { ...body, shiftId: id(900), status: 'PLANNED', updatedAt: at(8, 30) };
    shifts.push(row);
    return reply(row, 201);
  }
  if (pathname === '/api/v1/auth/me') return reply(account);
  if (pathname === '/api/v1/admin/staff') return list(staff);
  if (pathname === '/api/v1/admin/shifts') return list(shifts);
  if (pathname === '/api/v1/rooms') return list(rooms);
  if (pathname === '/api/v1/floors') return list([floor]);
  if (pathname === '/api/v1/maps') return list(mapAvailable ? [map] : []);
  if (pathname === '/api/v1/endpoints') return list(mapAvailable ? endpoints : []);
  if (pathname === `/api/v1/maps/${map.mapId}/image-metadata`) return reply(metadata);
  if (pathname === `/api/v1/maps/${map.mapId}/image.png`) return route.fulfill({ contentType: 'image/png', body: png });
  if (pathname === `/api/v1/maps/${map.mapId}/presentation/published`) return reply(presentation);
  return list([]);
});

const dialog = page.getByRole('dialog', { name: 'Phân ca trực' });
const add = page.getByRole('button', { name: 'Phân ca', exact: true });
const button = name => dialog.getByRole('button', { name, exact: true });
const roomSelect = dialog.getByLabel('Phòng phụ trách *');
const mapRoom = room => dialog.locator(`.ss-pick-map [data-room-id="${id(room)}"]`);
const listRoom = room => dialog.locator(`.ss-pick-list [data-room-id="${id(room)}"]`);
const period = name => dialog.locator('label.ss-period').filter({ hasText: name });
const screenshot = (name, fullPage = false) => page.screenshot({ path: `${output}/${name}.png`, fullPage });
try {
  await mkdir(output, { recursive: true });
  await page.goto(`${base}/admin/staff-shifts`);
  await expect(add).toBeEnabled();
  await expect(page.locator('.ss-shift')).toHaveCount(8);
  await screenshot('desktop', true);
  await page.setViewportSize(mobile);
  await screenshot('mobile', true);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Roster fits mobile width');
  await page.setViewportSize(desktop);
  await page.getByRole('tab', { name: 'Độ phủ phòng' }).click();
  await screenshot('coverage', true);
  await page.getByRole('tab', { name: /Danh sách ca/ }).click();

  await add.click();
  await dialog.getByLabel('Nhân viên trực *').selectOption(id(247));
  await expect(period('Ca đêm').locator('input')).toBeDisabled();
  await expect(period('Ca sáng').locator('input')).toBeChecked();
  await expect(mapRoom(104)).toHaveAttribute('data-coverage', 'partial');
  await expect(mapRoom(102)).toHaveAttribute('data-coverage', 'full');
  await expect(mapRoom(105)).toHaveAttribute('data-coverage', 'empty');
  await mapRoom(105).click();
  await expect(roomSelect).toHaveValue(id(105));
  await expect(mapRoom(105)).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(30, 30);
  await screenshot('morning');
  await button('Phóng to bản đồ').click();
  await expect(dialog.locator('.ss-map-zoom')).toContainText('125%');
  await button('Vừa khung').click();
  await expect(dialog.locator('.ss-map-zoom')).toContainText('100%');
  await expect(roomSelect).toHaveValue(id(105));
  await mapRoom(104).focus();
  await page.keyboard.press('Enter');
  await expect(roomSelect).toHaveValue(id(104));
  await expect(dialog.locator('.ss-pick-info')).toContainText('Còn trống 08:15–12:00');
  await period('Ca chiều').click();
  await expect(mapRoom(104)).toHaveAttribute('data-coverage', 'full');
  await expect(roomSelect).toHaveValue(id(104));
  await period('Ca tối').click();
  await expect(mapRoom(104)).toHaveAttribute('data-coverage', 'empty');
  await button('Danh sách').click();
  await listRoom(102).click();
  await expect(roomSelect).toHaveValue(id(102));
  await screenshot('room-list');
  await button('Bản đồ').click();
  await expect(mapRoom(102)).toHaveAttribute('aria-pressed', 'true');
  await roomSelect.selectOption(id(101));
  await expect(mapRoom(101)).toHaveAttribute('aria-pressed', 'true');
  await mapRoom(103).click();
  await expect(roomSelect).toHaveValue(id(103));
  await expect(mapRoom(103)).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(30, 30);
  await screenshot('evening');
  await mapRoom(102).hover();
  await expect(dialog.getByRole('tooltip')).toContainText('Phòng thuốc');
  await screenshot('hover');

  for (const viewport of [{ width: 1024, height: 820 }, mobile]) {
    await page.setViewportSize(viewport);
    await mapRoom(103).scrollIntoViewIfNeeded();
    await expect(mapRoom(103)).toBeVisible();
    assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `Dialog fits ${viewport.width}px`);
    await screenshot(viewport.width === mobile.width ? 'mobile-map' : 'tablet-map');
  }
  await page.setViewportSize(desktop);
  const note = 'Bàn giao chìa khóa phòng.';
  await dialog.getByLabel(/Ghi chú bàn giao/).fill(`  ${note}  `);
  assert.deepEqual(writes, [], 'Loading the map and changing selection must not mutate any data');
  await button('Lưu ca trực').click();
  await expect(dialog).toBeHidden();
  assert.equal(writes.length, 1);
  const { shiftCode, ...body } = writes[0].body;
  assert.equal(writes[0].method, 'POST');
  assert.equal(writes[0].pathname, '/api/v1/admin/shifts');
  assert.match(shiftCode, /^SHIFT-/);
  assert.deepEqual(body, { staffProfileId: id(247), roomId: id(103), shiftName: 'Ca tối', startsAt: at(18), endsAt: at(24), note, slots: [] });

  // Operational rooms remain assignable even when there is no published map for the floor.
  mapAvailable = false;
  await page.reload();
  await add.click();
  await expect(listRoom(106)).toBeVisible();
  await listRoom(106).click();
  await expect(roomSelect).toHaveValue(id(106));
  await expect(mapRoom(106)).toHaveCount(0);
  await screenshot('no-map');
  await button('Đóng biểu mẫu').click();
  await expect(dialog).toBeHidden();

  useSquareFloor();
  mapAvailable = true;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await add.click();
  await dialog.getByLabel('Nhân viên trực *').selectOption(id(247));
  await expect(period('Ca sáng').locator('input')).toBeChecked();
  await mapRoom(107).click();
  await expect(roomSelect).toHaveValue(id(107));
  await expect(roomSelect.locator('option:checked')).toHaveText('Lễ tân');
  await page.mouse.move(30, 30);
  for (const [name, viewport] of [['final-map', { width: 1440, height: 900 }], ['final-map-small', { width: 1280, height: 720 }], ['final-map-mobile', mobile]]) {
    await page.setViewportSize(viewport);
    await dialog.locator('.ss-pick-map').evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await expect(mapRoom(107)).toBeVisible();
    await expect(mapRoom(107)).toContainText(/lễ\s*tân/iu);
    await expect(mapRoom(104)).toContainText(/chỉnh\s*hình/iu);
    await expect(dialog.locator('.ss-plan-window')).not.toContainText('ROOM_');
    await screenshot(name);
  }
  assert.equal(writes.length, 1);
  assert.deepEqual(errors, []);
  console.log('PASS: staff shifts map/list selection, room coverage, mobile layout, existing shift POST and map fallback. All APIs mocked.');
} catch (error) {
  console.error('Shift map browser errors:', errors);
  await screenshot('failed').catch(() => {});
  throw error;
} finally {
  await browser.close();
}
