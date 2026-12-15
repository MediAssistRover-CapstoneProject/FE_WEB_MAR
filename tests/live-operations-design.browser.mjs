import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { cameraSdk } from './fixtures/robot-camera.mjs';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5198';
const output = '.workstation-build/live-operations-design';
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1536, height: 1120 } });
const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const robotId = id(1), mapId = id(2), jobId = id(3), stepId = id(4), workflowId = id(5), hash = 'a'.repeat(64);
const robot = { robotId, robotName: 'MAR-01', robotCode: 'MAR-01', status: 'BUSY', currentMapId: mapId, mapAssetHash: hash, batteryPercent: 82 };
const endpoint = { endpointId: id(6), endpointName: 'Phòng 305', mapId, xM: 7.6, yM: 1.2, active: true, accessible: true };
const charger = { ...endpoint, endpointId: id(46), endpointName: 'Trạm sạc A', endpointType: 'CHARGER', xM: 2.1 };
const otherCharger = { ...charger, endpointId: id(47), mapId: id(41), endpointName: 'Trạm sạc tầng khác' };
const job = { jobId, robotId, workflowId, jobCode: 'JOB-20261110-032', status: 'RUNNING', rowVersion: 1, schemaVersion: 3, beOrchestrated: true, selectedJobStepId: stepId, queuedAt: new Date().toISOString(), inputJson: { endpointId: endpoint.endpointId } };
const steps = [
  { jobStepId: id(7), executionSequenceNo: 1, stepCodeSnapshot: 'PICKUP', stepTypeSnapshot: 'HANDLE_PAYLOAD', status: 'SUCCEEDED' },
  { jobStepId: stepId, executionSequenceNo: 2, stepCodeSnapshot: 'MOVE_RECEIVER', stepTypeSnapshot: 'MOVE', status: 'RUNNING', startedAt: new Date().toISOString(), timeoutSecSnapshot: 600, resolvedInputsJson: { endpoint_id: endpoint.endpointId } },
  { jobStepId: id(8), executionSequenceNo: 3, stepCodeSnapshot: 'HANDOVER', stepTypeSnapshot: 'INTERACT', status: 'PENDING' },
];
let connected = true;
let battery = { robotId, batteryPercent: 76, fresh: true, ageSec: 1, estimateStatus: 'ESTIMATED' }, batteryStatus = 200;
let policy = { robotId, state: 'NORMAL', lowThreshold: 10, criticalThreshold: 5, eligibleChargers: [charger] }, policyStatus = 200;
const jobs = [job, ...[9, 10].map(n => ({ ...job, jobId: id(n), jobCode: `JOB-QUEUE-${n}`, robotId: null, status: 'QUEUED', priority: n, selectedJobStepId: null })),
  { ...job, jobId: id(11), status: 'RECOVERY_REQUIRED', robotId: id(50) }, { ...job, jobId: id(12), status: 'SUCCEEDED' }];
const writes = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(() => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { username: 'design-test', fullName: 'Quản trị viên', role: 'ADMIN' }, tokens: { accessToken: 'fixture' } })));
const png = Buffer.from(await page.evaluate(() => {
  const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 600;
  const c = canvas.getContext('2d'); c.fillStyle = '#f8fafc'; c.fillRect(0, 0, 1000, 600);
  c.fillStyle = '#fff'; c.fillRect(80, 75, 840, 450);
  c.lineWidth = 5; c.strokeStyle = '#64748b'; c.strokeRect(80, 75, 840, 450);
  const labels = ['Tiếp đón', 'Phòng 301', 'Phòng 302', 'Phòng thuốc', 'Phòng 304', 'Phòng 305'];
  for (let i = 0; i < 6; i++) {
    const x = 80 + i % 3 * 280, y = i < 3 ? 75 : 365;
    c.fillStyle = ['#f0f7ff', '#f4f2fb', '#edf8f5'][i % 3]; c.fillRect(x + 4, y + 4, 272, 152);
    c.strokeRect(x, y, 280, 160); c.fillStyle = '#56708b'; c.textAlign = 'center'; c.font = '19px Arial'; c.fillText(labels[i], x + 140, y + 87);
  }
  c.fillStyle = '#fff'; c.fillRect(84, 237, 832, 124);
  c.fillStyle = '#9aacc1'; c.font = '15px Arial'; c.fillText('HÀNH LANG · TẦNG 3', 500, 308);
  return canvas.toDataURL().split(',')[1];
}), 'base64');
async function monitorRoute(route, pose = {}) {
  const req = route.request(), url = new URL(req.url()), path = url.pathname;
  if (!path.startsWith('/api/v1/')) return url.origin === base ? route.continue() : route.abort();
  const reply = (json, status = 200) => route.fulfill({ status, json });
  const list = content => reply({ content, totalElements: content.length, totalPages: 1, last: true });
  if (req.method() !== 'GET') { writes.push(path); return reply({}); }
  if (path.endsWith('/stream')) return reply({ message: 'Use mocked REST' }, 503);
  if (path === '/api/v1/auth/me') return reply({ username: 'design-test', role: 'ADMIN' });
  if (path === '/api/v1/robots') return list([robot]);
  if (path === `/api/v1/robots/${robotId}/battery`) {
    assert.equal(req.headers().authorization, 'Bearer fixture');
    return reply(battery, batteryStatus);
  }
  if (path === `/api/v1/robots/${robotId}/battery-policy`) return reply(policy, policyStatus);
  if (path.endsWith('/snapshot')) return reply({ observedAt: new Date().toISOString(), robot, mqttConnected: connected, heartbeatFresh: connected, dispatchReady: connected, activeJobId: jobId, selectedJobStepId: stepId,
    navigationSession: { sessionId: id(13), state: 'READY', mapId, initialization: { revision: 1 } },
    latestPose: { robotId, jobId, mapId, frameId: 'map', fresh: true, xM: 3.1, yM: 3.0, yawRad: 0, capturedAt: new Date().toISOString(), ...pose },
    navigationPlan: { mapId, mapAssetHash: hash, frameId: 'map', jobId, jobStepId: stepId, sessionId: id(13), initializationRevision: 1, endpointId: endpoint.endpointId, points: [{ xM: 3.1, yM: 3 }, { xM: 7.6, yM: 3 }, endpoint] } });
  if (path === '/api/v1/maps') return list([{ mapId, mapName: 'Khu khám bệnh · Tầng 3', status: 'ACTIVE', versionNo: 2 }]);
  if (path.endsWith('/image-metadata')) return reply({ map_id: mapId, asset_hash: hash, width_m: 10, height_m: 6, width_px: 1000, height_px: 600, resolution_m_per_pixel: .01, origin_x_m: 0, origin_y_m: 0, origin_yaw_rad: 0, frame_id: 'map', pixel_center_to_map: [[.01, 0, .005], [0, -.01, 5.995], [0, 0, 1]] });
  if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/png', body: png });
  if (path.endsWith('/presentation/published')) return reply({ message: 'Chưa có giao diện đã áp dụng' }, 404);
  if (path === '/api/v1/jobs') return list(jobs);
  const selected = jobs.find(item => path === `/api/v1/jobs/${item.jobId}`);
  if (selected) return reply({ job: selected, steps: selected.jobId === jobId ? steps : [] });
  if (path === '/api/v1/workflows/published') return reply([{ workflowId, workflowName: 'Giao thuốc đến phòng bệnh' }]);
  if (path === '/api/v1/endpoints') return list([endpoint, charger, otherCharger]);
  return list([]);
}

async function checkCameraZones() {
  const cameraPage = await browser.newPage({ viewport: { width: 1560, height: 1080 } });
  cameraPage.on('pageerror', error => errors.push(error.message));
  const account = { accountId: id(401), username: 'design-test', fullName: 'Quản trị viên', role: 'ADMIN' };
  const session = { sessionId: id(402), robotId, staffAccountId: account.accountId, mode: 'MONITOR',
    state: 'ACTIVE', expiresAt: new Date(Date.now() + 120000).toISOString() };
  const zone = (n, zoneType, x, y, w, h) => ({ zoneId: id(n), zoneName: zoneType, mapId, zoneType, active: true,
    polygonJson: JSON.stringify([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) });
  // Robot at (3.1, 3.0), looking along +X. Only the first two zones should reach the camera.
  const zones = [zone(403, 'KEEP_OUT', 3.6, 2.8, .7, .4), zone(404, 'SPEED', 4.4, 3.3, .8, .45),
    zone(405, 'NO_STOP', 1.8, 2.8, .7, .4), { ...zone(406, 'KEEP_OUT', 3.6, 2.8, .7, .4), mapId: id(41) }];
  let pose = {};
  await cameraPage.addInitScript(account => {
    window.fakeRooms = [];
    localStorage.setItem('mediassist-rover.session', JSON.stringify({ account, tokens: { accessToken: 'fixture' } }));
  }, account);
  await cameraPage.route('**/*', route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path.includes('/node_modules/.vite/deps/livekit-client.js')) return route.fulfill({ contentType: 'application/javascript', body: cameraSdk });
    if (path === `/api/v1/media-sessions/${session.sessionId}/observer-token`) return route.fulfill({ json: {
      url: 'wss://camera.example.test', token: 'fixture-' + robotId, room: 'mar-' + session.sessionId,
      identity: 'observer-' + account.accountId + '-' + req.postDataJSON().viewerId, session, expiresAt: session.expiresAt,
    } });
    if (req.method() === 'GET') {
      if (path === '/api/v1/auth/me') return route.fulfill({ json: account });
      if (path === '/api/v1/media/configuration') return route.fulfill({ json: { enabled: true } });
      if (path === '/api/v1/media-sessions') return route.fulfill({ json: [session] });
      if (path === `/api/v1/media-sessions/${session.sessionId}`) return route.fulfill({ json: session });
      if (path === '/api/v1/zones') return route.fulfill({ json: { content: zones, totalElements: zones.length, totalPages: 1, last: true } });
    }
    return monitorRoute(route, pose);
  });
  const card = cameraPage.locator('.rc-camera-card');
  const projected = type => card.locator(`.rc-zone-overlay polygon[data-zone-type="${type}"]`);
  const keepOut = projected('KEEP_OUT'), speed = projected('SPEED');
  const checkbox = name => card.getByRole('checkbox', { name, exact: true });
  const button = name => card.getByRole('button', { name, exact: true });
  const height = card.getByLabel('Độ cao (cm)', { exact: true });
  const saved = () => cameraPage.evaluate(key => JSON.parse(localStorage.getItem(key)), 'mar.cameraZones.v1.' + robotId);
  const refresh = () => cameraPage.getByRole('button', { name: 'Làm mới', exact: true }).click();
  // The far edge is 1.2 m ahead. Measure it against the contained 4:3 picture, excluding black bars.
  const checkProjection = async heightM => {
    const expectedY = .5 + heightM / (1.2 * 2 * Math.tan(35 * Math.PI / 180) * .75);
    await expect.poll(() => keepOut.evaluate(polygon => {
      const video = polygon.closest('.rc-camera-card').querySelector('video').getBoundingClientRect();
      const pictureHeight = Math.min(video.height, video.width * .75);
      return .5 + (polygon.getBoundingClientRect().top - video.y - video.height / 2) / pictureHeight;
    })).toBeCloseTo(expectedY, 2);
  };
  try {
    await cameraPage.goto(`${base}/admin/live-operations`);
    await expect(card.locator('.rc-live')).toBeVisible();
    await expect(keepOut).toHaveCount(1);
    await expect(keepOut).toBeVisible();
    await checkProjection(.18);
    await expect(speed).toBeVisible();
    await expect(projected('NO_STOP')).toHaveCount(0);
    for (const name of ['Vùng cấm', 'Giới hạn tốc độ', 'Không dừng']) await expect(checkbox(name)).toBeChecked();
    await cameraPage.screenshot({ path: `${output}/zones-desktop.png`, fullPage: true });
    await card.screenshot({ path: `${output}/zones-camera.png` });

    const mapZones = cameraPage.getByRole('group', { name: 'Lớp bản đồ' }).getByRole('button', { name: 'Vùng' });
    await mapZones.click();
    await expect(keepOut).toBeVisible();
    await mapZones.click();
    const auto = cameraPage.getByRole('checkbox', { name: 'Tự cập nhật' });
    await auto.uncheck();
    await expect(keepOut).toHaveCount(0);
    await auto.check();
    await expect(keepOut).toBeVisible();
    pose = { yawRad: Math.PI };
    await refresh();
    await expect(projected('NO_STOP')).toBeVisible();
    await expect(keepOut).toHaveCount(0);
    await expect(speed).toHaveCount(0);
    pose = {};
    await refresh();
    await checkProjection(.18);

    const ai = checkbox('Khung nhận diện người');
    await checkbox('Vùng cấm').uncheck();
    await expect(keepOut).toHaveCount(0);
    await expect(speed).toBeVisible();
    await expect(ai).toBeChecked();
    await ai.uncheck();
    await checkbox('Vùng cấm').check();
    await expect(keepOut).toBeVisible();
    await expect(card.locator('.rc-ai-overlay')).toBeHidden();
    await ai.check();

    await button('Hiệu chỉnh').click();
    await expect(height).toHaveValue('18');
    const initial = await saved();
    await height.fill('30');
    await checkProjection(.30);
    assert.deepEqual(await saved(), initial, 'preview does not persist calibration');
    await card.screenshot({ path: `${output}/zones-calibration.png` });
    await button('Hủy').click();
    await checkProjection(.18);
    await button('Hiệu chỉnh').click();
    await height.fill('30');
    await button('Lưu hiệu chỉnh').click();
    await expect.poll(async () => (await saved())?.heightCm).toBe(30);
    await cameraPage.reload();
    await expect(keepOut).toBeVisible();
    await button('Hiệu chỉnh').click();
    await expect(height).toHaveValue('30');
    await button('Mặc định').click();
    await checkProjection(.18);
    await button('Hủy').click();

    await button('Phóng lớn camera').click();
    await expect(cameraPage.locator('.rc-camera-card:fullscreen')).toBeVisible();
    await checkProjection(.30);
    await cameraPage.screenshot({ path: `${output}/zones-fullscreen.png` });
    await cameraPage.evaluate(() => document.exitFullscreen());
    await cameraPage.setViewportSize({ width: 390, height: 844 });
    await checkProjection(.30);
    await card.screenshot({ path: `${output}/zones-mobile.png` });
    await button('Hiệu chỉnh').click();
    await expect(height).toBeVisible();
    assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1),
      'camera and calibration fit a 390px viewport');
    await button('Hủy').click();

    // The stream stays live even if the pose becomes unusable.
    for (const invalid of [{ fresh: false, capturedAt: new Date(Date.now() - 60000).toISOString() }, { mapId: id(41) }]) {
      pose = invalid;
      await refresh();
      await expect(card.locator('.rc-zone-overlay polygon')).toHaveCount(0);
      await expect(card.locator('.rc-live')).toBeVisible();
      pose = {};
      await refresh();
      await expect(keepOut).toBeVisible();
    }
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    console.log('PASS: Live Operations camera projects only visible, matching map zones, supports independent AI controls and local calibration, and clears stale or mismatched projections.');
  } catch (error) {
    await cameraPage.screenshot({ path: `${output}/zones-failed.png`, fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await cameraPage.close();
  }
}

await page.route('**/*', route => monitorRoute(route));
try {
  await mkdir(output, { recursive: true });
  await checkCameraZones();
  await page.goto(`${base}/admin/live-operations`);
  await expect(page.locator('.rm-position')).toHaveCount(1);
  await expect(page.locator('.rm-current .rm-mission-title')).toContainText('Giao thuốc');
  await expect(page.locator('.lo-metrics')).toBeVisible();
  const views = page.getByRole('navigation', { name: 'Màn hình vận hành' });
  const monitorTab = views.getByRole('link', { name: 'Giám sát robot', exact: true });
  await expect(monitorTab).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.lo-directory, .lo-detail--full')).toHaveCount(0);
  await expect(page.locator('.lo-metric strong')).toHaveText(['3', '2', '1', '1']);
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('76%');
  await expect(page.locator('a.rm-robot-battery')).toHaveAttribute('href', `/admin/robots?tab=battery&robotId=${robotId}`);
  const checkMonitorLayout = async width => {
    const connection = await page.locator('.rm-robot-telemetry > div').first().boundingBox();
    const batteryBounds = await page.locator('.rm-robot-battery').boundingBox();
    assert.ok(batteryBounds.x >= connection.x + connection.width && Math.abs(batteryBounds.y + batteryBounds.height / 2 - connection.y - connection.height / 2) <= 1, 'battery sits beside the connection status');
    const map = await page.locator('.rm-map').boundingBox(), mission = await page.locator('.rm-current').boundingBox();
    const queue = await page.locator('.rm-queue').boundingBox(), layout = await page.locator('.rm-layout').boundingBox();
    assert.ok(Math.abs(queue.x - layout.x) <= 1 && Math.abs(queue.width - layout.width) <= 1, 'job queue spans the full monitor width');
    assert.ok(queue.y >= Math.max(map.y + map.height, mission.y + mission.height), 'job queue follows both map and mission');
    if (width > 1000) assert.ok(Math.abs(map.y + map.height - mission.y - mission.height) <= 1, 'mission bottom aligns with the map');
  };
  await checkMonitorLayout(1536);
  await page.screenshot({ path: `${output}/desktop.png`, fullPage: true });
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await checkMonitorLayout(width);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `layout fits ${width}px`);
    await page.screenshot({ path: `${output}/${width === 390 ? 'mobile' : 'tablet'}.png`, fullPage: true });
  }

  // A long mission stays bounded and wheel input never chains into the page.
  steps.push(...Array.from({ length: 17 }, (_, index) => ({ jobStepId: id(100 + index), executionSequenceNo: index + 4, stepCodeSnapshot: `MOVE_${index + 4}`, stepTypeSnapshot: 'MOVE', status: 'PENDING' })));
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(page.locator('.rm-mission-body li')).toHaveCount(20);
  for (const width of [1536, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const mission = page.locator('.rm-current'), body = mission.locator('.rm-mission-body');
    await mission.scrollIntoViewIfNeeded();
    const cameraBounds = await page.locator('.rm-right .rc-camera-card').boundingBox();
    const missionBounds = await mission.boundingBox();
    assert.ok(cameraBounds.y + cameraBounds.height <= missionBounds.y, 'camera remains above the mission');
    await checkMonitorLayout(width);
    if (width <= 1000) assert.ok(missionBounds.height <= 461, 'long content stays bounded when stacked');
    assert.ok(await body.evaluate(el => el.scrollHeight > el.clientHeight), 'long mission has its own scroll area');
    const headerY = (await mission.locator('header').boundingBox()).y;
    const action = mission.getByRole('button', { name: 'Xem tiến trình và thao tác', exact: true });
    const actionY = (await action.boundingBox()).y;
    await body.evaluate(el => { el.scrollTop = 0; });
    await body.hover();
    const pageY = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 180);
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    for (const edge of ['bottom', 'top']) {
      await body.evaluate((el, edge) => { el.scrollTop = edge === 'bottom' ? el.scrollHeight : 0; }, edge);
      await page.mouse.wheel(0, edge === 'bottom' ? 600 : -600);
      await page.waitForTimeout(250);
      assert.equal(await page.evaluate(() => scrollY), pageY, `page stays still at the ${edge} edge (${width}px)`);
    }
    assert.equal((await mission.locator('header').boundingBox()).y, headerY, 'mission header stays visible');
    assert.equal((await action.boundingBox()).y, actionY, 'mission action stays visible');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `long mission fits ${width}px`);
    await page.screenshot({ path: `${output}/long-mission-${width}.png`, fullPage: true });
  }

  await page.locator('.lo-metric-red').click();
  await expect(page.locator('.lo-directory')).toBeVisible();
  await expect(page.locator('.rm-monitor')).toBeHidden();
  await expect(page.locator('.lo-groups button.is-active')).toContainText('Cần xử lý');
  await page.setViewportSize({ width: 1536, height: 1120 });
  await page.screenshot({ path: `${output}/jobs-desktop.png` });
  await page.getByRole('textbox', { name: 'Tìm công việc' }).fill('Giao thuốc');
  await page.locator('.lo-job-item').click();
  const jobDetail = page.locator('.lo-detail--full');
  await expect(page).toHaveURL(new RegExp('jobId=' + id(11)));
  await expect(jobDetail).toBeVisible();
  await expect(page.locator('.lo-directory')).toHaveCount(0);
  await expect(jobDetail.locator('.lo-detail-context')).toBeVisible();
  await expect(jobDetail.locator('.lo-detail-header h3')).toContainText('Giao thuốc');
  const titleBounds = await jobDetail.locator('.lo-detail-header').boundingBox();
  const workspaceBounds = await page.locator('.lo-workspace-bar').boundingBox();
  assert.ok(Math.abs(titleBounds.width - workspaceBounds.width) <= 1, 'job detail uses the full workspace');
  await page.screenshot({ path: `${output}/job-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(jobDetail.getByRole('button', { name: 'Xử lý phục hồi', exact: true })).toBeVisible();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'job detail fits the mobile viewport');
  await page.screenshot({ path: `${output}/job-mobile.png` });
  await page.goBack();
  await expect(page.getByRole('textbox', { name: 'Tìm công việc' })).toHaveValue('Giao thuốc');
  await expect(page.locator('.lo-job-item.is-selected')).toBeVisible();
  await page.locator('.lo-job-item').click();
  await jobDetail.getByRole('link', { name: 'Quay lại danh sách', exact: true }).click();
  await expect(page.locator('.lo-groups button.is-active')).toContainText('Cần xử lý');
  await monitorTab.click();
  connected = false;
  await page.setViewportSize({ width: 1536, height: 1120 });
  await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  await expect(page.locator('.rm-robot-bar')).toHaveClass(/is-disconnected/);
  await expect(page.locator('.rm-position')).toHaveCount(0);
  await expect(page.locator('.rm-robot-telemetry')).toContainText('Chờ tín hiệu robot');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${output}/disconnected.png`, fullPage: true });
  jobs.splice(0, jobs.length);
  await page.reload();
  await expect(page.locator('.rm-mission-empty')).toBeVisible();
  await checkMonitorLayout(1536);
  await page.screenshot({ path: `${output}/empty-mission.png`, fullPage: true });

  // Battery uses its dedicated endpoint, updates automatically and never treats missing values as 0%.
  battery = { ...battery, batteryPercent: 18 };
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('18%', { timeout: 20000 });
  await expect(page.locator('.rm-robot-battery')).toHaveClass(/is-good/);
  const refreshBattery = async (value, status = 200) => {
    battery = value; batteryStatus = status;
    await page.getByRole('button', { name: 'Làm mới', exact: true }).click();
  };
  await refreshBattery({ ...battery, batteryPercent: 10.01 });
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('10.01%');
  await expect(page.locator('.rm-robot-battery')).toHaveClass(/is-good/);
  await refreshBattery({ ...battery, batteryPercent: 10 });
  await expect(page.locator('.rm-robot-battery')).toHaveClass(/is-low/);
  await expect(page.locator('.rm-battery-note')).toHaveText('Pin thấp');
  await page.screenshot({ path: `${output}/battery-low.png`, fullPage: true });
  policy = { ...policy, state: 'RETURNING', chargerEndpointId: charger.endpointId };
  await refreshBattery({ ...battery, batteryPercent: 5 });
  await expect(page.locator('.rm-robot-battery')).toHaveClass(/is-critical/);
  await expect(page.locator('.rm-robot-battery')).toContainText('Đang về điểm sạc · Trạm sạc A');
  await expect(page.locator('.rm-charger-target title')).toHaveText('Điểm sạc · Trạm sạc A');
  const station = page.getByRole('button', { name: 'Điểm sạc · Trạm sạc A', exact: true });
  await station.click();
  await expect(page.locator('.rm-charger-info')).toContainText('Trạm sạc A');
  await station.press('Escape');
  await expect(page.locator('.rm-charger-info')).toBeHidden();
  await station.press('Enter');
  await expect(station).toHaveAttribute('aria-expanded', 'true');
  policy = { ...policy, chargerEndpointId: otherCharger.endpointId, eligibleChargers: [otherCharger] };
  await refreshBattery(battery);
  await expect(page.locator('.rm-charger-target')).toHaveCount(0);
  await expect(page.locator('.rm-charger-info')).toBeHidden();
  policy = { ...policy, state: 'BLOCKED', blockedReason: 'MISSING_CHARGER' };
  await refreshBattery(battery);
  await expect(page.locator('.rm-robot-battery')).toContainText('Chưa cấu hình điểm sạc');
  policy = { ...policy, state: 'NORMAL', blockedReason: null, lowThreshold: 15, criticalThreshold: 7 };
  await refreshBattery({ ...battery, batteryPercent: 13 });
  await expect(page.locator('.rm-robot-battery')).toHaveClass(/is-low/);
  policyStatus = 503;
  await refreshBattery({ ...battery, batteryPercent: 60 });
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('60%');
  await expect(page.locator('.rm-robot-battery')).toContainText('Chưa cập nhật trạng thái về sạc');
  policyStatus = 200;
  await refreshBattery({ ...battery, batteryPercent: 0 });
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('0%');
  await refreshBattery({ ...battery, batteryPercent: null });
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('--%');
  await expect(page.locator('.rm-battery-note')).toHaveText('Chưa có dữ liệu');
  await expect(page.locator('.rm-robot-battery')).not.toHaveClass(/is-low/);
  await refreshBattery({ ...battery, batteryPercent: '76.4', fresh: false, estimateStatus: 'STALE' });
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('76.4%');
  await expect(page.locator('.rm-battery-note')).toHaveText('Dữ liệu cũ');
  await refreshBattery({ message: 'Battery temporarily unavailable' }, 503);
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('76.4%');
  await expect(page.locator('.rm-battery-note')).toHaveText('Lần gần nhất · Lỗi cập nhật');
  await refreshBattery({ robotId: id(99), batteryPercent: 99, fresh: true });
  await expect(page.locator('.rm-robot-battery')).toHaveAttribute('title', 'Dữ liệu pin không khớp robot.');
  battery = { robotId, batteryPercent: 76, fresh: true, ageSec: 59, estimateStatus: 'ESTIMATED' };
  await page.getByRole('checkbox', { name: 'Tự cập nhật' }).uncheck();
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('76%');
  await expect(page.locator('.rm-battery-note')).toHaveText('Dữ liệu cũ', { timeout: 4000 });
  await expect(page.locator('.rm-robot-battery strong')).toHaveText('76%');
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log('PASS: overview, responsive 390/1024/1536px, camera and mission layout, disconnected state; authenticated battery endpoint, polling, manual refresh, low/zero/null/stale/error/mismatched robot and paused freshness; all APIs mocked and no mutations.');
} finally {
  await page.screenshot({ path: `${output}/last-state.png`, fullPage: true }).catch(() => {});
  await browser.close();
}
