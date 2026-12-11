import { applyMapPresentation, selectMapObject } from './fixtures/map-presentation-controls.mjs';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const base = process.env.MAP_TEST_URL || 'http://127.0.0.1:5175';
const mapId = '11111111-1111-4111-8111-111111111111';
const source = { mapId, assetHash: 'd'.repeat(64), widthM: 10, heightM: 6, resolutionMPerPixel: .05, originXM: -2, originYM: 3, originYawRad: .4, frameId: 'map', widthPx: 200, heightPx: 120 };
const savedDoor = { id: 'saved-door', type: 'DOOR', label: 'Cửa đã vẽ', color: '#334155', lineWidthM: .02, fontSizeM: .15, endpointId: null,
  points: [{ x: 3, y: 2 }, { x: 4.2, y: 2 }, { x: 3, y: 3.2 }] };
const oldDoor = { ...savedDoor, id: 'two-point-door', label: 'Cửa hai điểm', points: [{ x: 9, y: 5 }, { x: 9.5, y: 5 }] };
const corridor = { ...savedDoor, id: 'saved-corridor', type: 'CORRIDOR', label: 'Hành lang đã vẽ',
  points: [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 2 }, { x: 1, y: 2 }] };
const wall = { ...savedDoor, id: 'wall', type: 'WALL', label: 'Tường hành lang', points: [{ x: 1, y: 2 }, { x: 7, y: 2 }] };
const lobbyLabel = { ...savedDoor, id: 'lobby', type: 'LABEL', label: 'Cửa tiếp đón', points: [{ x: 4, y: 4 }] };
const savedLandmark = { ...lobbyLabel, id: 'legacy-symbol', type: 'LANDMARK', label: 'Ký hiệu lối vào' };
let entry = { source: structuredClone(source), revision: 1, draft: { schemaVersion: 1, backgroundColor: '#ffffff', rotationDegrees: 0, features: [wall, savedDoor, corridor, lobbyLabel, oldDoor, savedLandmark] }, published: null, publishedRevision: null, publishedAt: null, sourceChanged: false };
const writes = [], errors = [];
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1050 } });
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(() => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { role: 'ADMIN', accountId: 'door-editor', username: 'door-editor' }, tokens: { accessToken: 'mock' } })));
await page.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname;
  if (!path.startsWith('/api/v1/')) return url.origin === new URL(base).origin ? route.continue() : route.abort();
  const respond = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  if (request.method() === 'GET') {
    if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600" viewBox="0 0 1000 600"><rect width="1000" height="600" fill="#e5e7eb"/><path d="M100 400V100H900V400H420M300 400H100" fill="white" stroke="#1f2937" stroke-width="10" stroke-linejoin="round"/><path d="M100 400H300M420 400H900" fill="none" stroke="#1f2937" stroke-width="10"/></svg>' });
    if (path === `/api/v1/maps/${mapId}/presentation`) return respond(entry);
    if (path === '/api/v1/maps') return respond({ content: [{ ...source, mapName: 'Mặt bằng cửa mở', mapCode: 'F1', versionNo: 1, status: 'ACTIVE' }], totalPages: 1, last: true });
    return respond({ content: [], totalPages: 1, last: true });
  }
  assert.ok(path.includes('/presentation'), `Door edits must not mutate navigation data: ${request.method()} ${path}`);
  const body = request.postDataJSON(); writes.push({ method: request.method(), path, body });
  if (body.expectedRevision !== entry.revision) return respond({ message: 'Revision conflict' }, 409);
  entry = structuredClone(entry); entry.revision++;
  if (request.method() === 'PUT') { assert.equal(body.sourceAssetHash, source.assetHash); entry.draft = structuredClone(body.document); }
  else if (path.endsWith('/publish')) { entry.published = structuredClone(entry.draft); entry.publishedRevision = entry.revision; entry.publishedAt = '2026-11-07T00:00:00Z'; }
  else throw Error(`Unexpected mutation: ${request.method()} ${path}`);
  return respond(entry);
});
const svg = page.locator('.mp-canvas'), content = svg.locator('.mp-map-content');
const layers = page.locator('.mp-layers button');
const layerCount = page.locator('.mp-layers-heading span');
async function expectLegacyShapesHidden() {
  await expect(content.locator('[data-feature-id="saved-door"], [data-feature-id="two-point-door"], [data-feature-id="saved-corridor"], [data-feature-id="legacy-symbol"], .mp-door-symbol')).toHaveCount(0);
  await expect(layers.filter({ hasText: savedDoor.label })).toHaveCount(0);
  await expect(layers.filter({ hasText: oldDoor.label })).toHaveCount(0);
  await expect(layers.filter({ hasText: corridor.label })).toHaveCount(0);
  await expect(layers.filter({ hasText: savedLandmark.label })).toHaveCount(0);
  await expect(content.getByText(corridor.label, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Đổi phía mở|Đổi bên bản lề/ })).toHaveCount(0);
}
try {
  await page.goto(`${base}/admin/map?mapId=${mapId}&stage=presentation`);
  const toolbar = page.getByRole('toolbar', { name: 'Công cụ chỉnh bản đồ' });
  await expect(toolbar).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /cửa|nhãn|hành lang/i })).toHaveCount(0);
  await svg.focus(); await page.keyboard.press('d'); await page.keyboard.press('g');
  await expect(toolbar.getByRole('button', { name: 'Chọn (V)', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expectLegacyShapesHidden();
  await expect(layerCount).toHaveText('2');
  await expect(layers).toHaveCount(2);
  await expect(content.locator('[data-feature-id="wall"] > polyline')).toHaveAttribute('points', '1,4 7,4');
  await expect(content.getByText(wall.label, { exact: true })).toBeVisible();
  await expect(content.getByText(lobbyLabel.label, { exact: true })).toBeVisible();
  assert.equal(writes.length, 0);

  // A label can include "Cửa". Saving its edit preserves hidden features.
  await selectMapObject(page, layers.filter({ hasText: lobbyLabel.label }));
  const renamed = 'Cửa tiếp đón chính';
  await page.getByLabel('Tên hiển thị', { exact: true }).fill(renamed);
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Đã lưu bản nháp' })).toBeVisible();
  assert.deepEqual(entry.draft.features.filter(f => f.type === 'DOOR'), [savedDoor, oldDoor]);
  assert.deepEqual(entry.draft.features.find(f => f.id === corridor.id), corridor);
  assert.deepEqual(entry.draft.features.find(f => f.id === savedLandmark.id), savedLandmark);
  assert.equal(entry.draft.features.find(f => f.id === lobbyLabel.id).label, renamed);

  await page.getByRole('checkbox', { name: 'Xem bản đẹp' }).check();
  await expect(content.getByText(renamed, { exact: true })).toBeVisible();
  await expectLegacyShapesHidden();
  await applyMapPresentation(page);
  await expect(page.getByRole('status').filter({ hasText: 'Đã áp dụng' })).toBeVisible();
  assert.deepEqual(entry.published.features, entry.draft.features);
  await page.reload();
  await expect(layerCount).toHaveText('2');
  await expectLegacyShapesHidden();

  const writeCount = writes.length;
  entry = { ...entry, draft: { ...entry.draft, features: [savedDoor, corridor, oldDoor, savedLandmark] }, published: null, publishedRevision: null };
  await page.setViewportSize({ width: 390, height: 950 });
  await page.reload();
  await expect(layerCount).toHaveText('0');
  await expect(layers).toHaveCount(0);
  await expect(svg).toHaveAttribute('viewBox', '0 0 10 6');
  await expect(svg.locator('image')).toHaveCount(1);
  await expectLegacyShapesHidden();
  await svg.focus(); await page.keyboard.press('r'); await page.keyboard.press('g');
  await expect(toolbar.getByRole('button', { name: 'Vẽ phòng (R)', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await svg.scrollIntoViewIfNeeded();
  const [start, end] = await content.evaluate(el => [new DOMPoint(2, 2), new DOMPoint(4, 4)].map(p => {
    const { x, y } = p.matrixTransform(el.getScreenCTM());
    return { x, y };
  }));
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 }); await page.mouse.up();
  await expect(content.locator('[data-feature-id] > polygon')).toHaveCount(1);
  await expect(layerCount).toHaveText('1');
  await expect(page.getByLabel('Màu phòng', { exact: true })).toBeVisible();
  await expectLegacyShapesHidden();
  assert.equal(writes.length, writeCount);
  assert.deepEqual(errors, []);
  console.log('Corridor and door removal passed for editor layers, shortcuts, room drawing, preview, save, publish and reload.');
} finally { await browser.close(); }
