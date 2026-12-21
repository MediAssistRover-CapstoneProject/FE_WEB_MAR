import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5199';
const output = '.workstation-build/emergency-fall'; await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const snapshotPath = n => `/api/v1/emergency-incidents/${id(n)}/snapshot`;
const sdk = `
export const RoomEvent=Object.fromEntries(['TrackSubscribed','TrackUnsubscribed','TrackMuted','TrackUnmuted','Reconnecting','Reconnected','Disconnected'].map(x=>[x,x]));
export const Track={Kind:{Video:'video',Audio:'audio'},Source:{Camera:'camera'}};
export const DisconnectReason={DUPLICATE_IDENTITY:2};
export class Room {
 constructor(){this.events=new Map();window.fakeRooms.push(this);this.localParticipant={setMicrophoneEnabled:async value=>{window.microphoneChanges.push(value);}};}
 on(event,handler){this.events.set(event,handler);return this;}
 emit(event,...args){this.events.get(event)?.(...args);}
 removeAllListeners(){this.events.clear();}
 async connect(url,token){
  const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const c=canvas.getContext('2d');let frame=0;
  this.draw=()=>{c.fillStyle='#18334c';c.fillRect(0,0,640,360);c.fillStyle='#d4e3ee';c.font='23px Arial';c.fillText('CAMERA KIEM THU - KHONG PHAI ROBOT THAT',25,160);c.font='15px Arial';c.fillText('Video frame '+(++frame),25,195);};
  this.draw();this.animation=setInterval(this.draw,70);this.stream=canvas.captureStream(15);
  this.track={kind:'video',sid:'video',isMuted:false,attach:element=>{element.srcObject=this.stream;},detach:element=>{element.srcObject=null;}};
  this.emit('TrackSubscribed',this.track,{source:'camera'},{identity:'robot-'+token.slice('fixture-'.length)});
 }
 async disconnect(){clearInterval(this.animation);this.stream?.getTracks().forEach(t=>t.stop());}
}`;

async function fixture(role = 'ADMIN', actorId = id(50)) {
  const account = { accountId: actorId, role, fullName: role === 'ADMIN' ? 'Quản trị viên kiểm thử' : 'Nhân viên trực kiểm thử' };
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(account => {
    localStorage.setItem('mediassist-rover.session', JSON.stringify({ account, tokens: { accessToken: 'fixture-only' } }));
    window.fakeRooms = []; window.microphoneChanges = []; window.captureRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.captureRequests++; throw Error('Unexpected local capture'); };
  }, account);
  const page = await context.newPage(); page.setDefaultTimeout(9000);
  const errors = [], reads = [], writes = [];
  page.on('pageerror', e => errors.push(e.message));
  const makeIncident = n => ({ incidentId: id(n), robotId: id(20), mapId: id(21), endpointId: null, incidentType: 'AI_SUSPECTED_FALL', status: 'OPEN', severity: 'WARNING',
    description: `Robot ghi nhận dấu hiệu nghi té ngã ${n}. Cần xác minh.`, xM: 0, yM: 0, occurredAt: new Date().toISOString(),
    sosResponderAccountId: id(50), sosRoutingStatus: 'ASSIGNED', acknowledgedByAccountId: null, acknowledgedAt: null, resolvedAt: null, closedAt: null, rowVersion: 1 });
  const state = { enabled: true, failLocation: false, sessions: [], rows: [
    { ...makeIncident(1), incidentType: 'SOS', description: 'Người dùng bấm nút SOS tại sảnh.', severity: 'CRITICAL', endpointId: id(22) },
    makeIncident(2), { ...makeIncident(3), sosResponderAccountId: null, sosRoutingStatus: 'NO_ACTIVE_SHIFT' },
    { ...makeIncident(4), xM: null, yM: null },
  ] };
  const source = { mapId: id(21), assetHash: 'a'.repeat(64), widthM: 10, heightM: 6, widthPx: 200, heightPx: 120, resolutionMPerPixel: .05, originXM: -5, originYM: -3, originYawRad: 0, frameId: 'map' };
  const metadata = { map_id: id(21), asset_hash: source.assetHash, width_m: 10, height_m: 6, width_px: 200, height_px: 120, resolution_m_per_pixel: .05, origin_x_m: -5, origin_y_m: -3, origin_yaw_rad: 0, frame_id: 'map', pixel_center_to_map: [[.05, 0, -4.975], [0, -.05, 2.975], [0, 0, 1]] };
  const area = (label, x, y, w, h, color) => ({ id: label, type: 'ROOM', label, color, points: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], fontSizeM: .23, lineWidthM: .03 });
  const presentation = { source, document: { schemaVersion: 1, rotationDegrees: 0, backgroundColor: '#fff', features: [area('Phòng khám', 1, 1, 3, 1.5, '#91b0d7'), area('Phòng trực', 1, 4, 2, 1.5, '#85b6af'), area('Sảnh', 5, 2.5, 3, 2, '#b5c7da')] } };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');
  const jpeg = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#e6f1ff'; ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#18334c'; ctx.font = '24px Arial'; ctx.textAlign = 'center';
    ctx.fillText('ẢNH PHÁT HIỆN KIỂM THỬ', 320, 180);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }), 'base64');
  const paged = (rows, url) => { const page = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('size') || 10); return { content: rows.slice(page * size, (page + 1) * size), totalElements: rows.length, totalPages: Math.ceil(rows.length / size), last: (page + 1) * size >= rows.length }; };
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (path.endsWith('/deps/livekit-client.js')) return route.fulfill({ contentType: 'application/javascript', body: sdk });
    if (!path.startsWith('/api/v1/')) return url.origin === new URL(base).origin ? route.continue() : route.abort();
    const json = (value, status = 200) => route.fulfill({ status, json: value });
    assert.equal(request.headers().authorization, 'Bearer fixture-only');
    const post = request.method() === 'POST', body = request.postData() ? request.postDataJSON() : null;
    (post ? writes : reads).push(post ? { path, body } : path + url.search);
    if (path === '/api/v1/auth/me') return json(account);
    if (path === '/api/v1/media/configuration') return json({ enabled: state.enabled });
    if (path === '/api/v1/media-sessions') {
      if (!post) return json(state.sessions.filter(s => s.state !== 'ENDED'));
      assert.deepEqual(Object.keys(body).sort(), ['incidentId', 'mode', 'robotId']);
      const row = state.rows.find(r => r.incidentId === body.incidentId);
      assert.equal(body.mode, row.incidentType === 'SOS' ? 'ASSIST' : 'MONITOR');
      const session = { sessionId: id(100 + Number(row.incidentId.slice(0, 8))), incidentId: row.incidentId, robotId: row.robotId, mode: body.mode, state: 'CONNECTING', staffAccountId: actorId, expiresAt: new Date(Date.now() + 60000).toISOString(), deviceSeenAt: new Date().toISOString() };
      state.sessions.push(session); return json(session);
    }
    if (path.startsWith('/api/v1/media-sessions/')) {
      const session = state.sessions.find(s => path.includes(s.sessionId));
      if (!session) return json({ message: 'Missing session' }, 404);
      if (path.endsWith('/accept')) { session.staffAccountId = actorId; session.state = 'CONNECTING'; return json(session); }
      if (path.endsWith('/join-token')) {
        session.state = 'ACTIVE'; session.deviceSeenAt = new Date().toISOString();
        return json({ url: 'wss://camera.example.test', room: `mar-${session.sessionId}`, identity: `staff-${actorId}`, token: `fixture-${session.robotId}`, session, expiresAt: session.expiresAt });
      }
      if (path.endsWith('/end')) { session.state = 'ENDED'; return json(session); }
      return json(session);
    }
    if (path === '/api/v1/emergency-incidents') {
      return json(paged(state.rows.filter(r => ['status', 'severity'].every(k => !url.searchParams.get(k) || r[k] === url.searchParams.get(k)) && (!url.searchParams.get('type') || r.incidentType === url.searchParams.get('type'))), url));
    }
    if (path.startsWith('/api/v1/emergency-incidents/')) {
      const row = state.rows.find(r => path.split('/')[4] === r.incidentId);
      if (!row) return json({ message: 'Missing incident' }, 404);
      if (path.endsWith('/snapshot')) {
        assert.equal(request.method(), 'GET');
        assert.equal(role, 'ADMIN');
        assert.equal(row.incidentType, 'AI_SUSPECTED_FALL');
        assert.equal(path, row.sourceEvidenceRef);
        if (state.snapshotError) return json({ message: 'Snapshot unavailable' }, state.snapshotError);
        return route.fulfill({ contentType: 'image/jpeg', headers: { 'Cache-Control': 'no-store, private' }, body: jpeg });
      }
      if (path.endsWith('/routing')) return json({ incident: row, canRetry: true,
        eligibility: { status: 'NO_ACTIVE_SHIFT', reason: 'NO_CHECKED_IN_STAFF', roomName: 'Phòng trực' } });
      if (path.endsWith('/location') || path.endsWith('/response-route') || path.endsWith('/response-route/saved')) {
        if (state.failLocation) return json({ message: 'Vị trí đang gián đoạn' }, 503);
        const noPatient = row.incidentId === id(4);
        if (path.endsWith('/response-route/saved') && noPatient) return json({ message: 'No saved route' }, 404);
        return json({ status: path.endsWith('/location') ? 'PREVIEW' : 'FOUND', mapId: row.mapId,
          mapAssetHash: state.mismatchedMap ? 'b'.repeat(64) : source.assetHash, unit: 'cm',
          estimatedPatientLocation: noPatient && state.estimate ? { xCm: -75, yCm: 30 } : null,
          destinationBasis: noPatient ? 'ROBOT_VIEWPOINT' : 'PATIENT_RGBD', patientLocation: noPatient ? null : { xCm: 0, yCm: 0 },
          robotObservationLocation: row.incidentId === id(3) ? null : { xCm: 120, yCm: 100 },
          destination: noPatient ? { xCm: 120, yCm: 100 } : { xCm: 0, yCm: 0 }, points: [{ xCm: -100, yCm: -100 }, { xCm: 0, yCm: -100 }, { xCm: 0, yCm: 0 }], distanceCm: 200 });
      }
      if (!post) return state.detailError ? json({ message: 'Incident unavailable' }, state.detailError) : json(row);
      const action = path.split('/').at(-1);
      if (action === 'confirm') {
        const review = state.sessions.find(s => s.incidentId === row.incidentId && s.mode === 'MONITOR' && s.state === 'ACTIVE' && s.staffAccountId === actorId);
        if (!review) return json({ message: 'MEDIA_FALL_REVIEW_NOT_ACTIVE' }, 400);
      }
      assert.notEqual(action === 'start' && row.incidentType === 'AI_SUSPECTED_FALL', true, 'fall must use confirm, never start');
      row.status = { acknowledge: 'ACKNOWLEDGED', confirm: 'IN_PROGRESS', start: 'IN_PROGRESS', resolve: 'RESOLVED', close: 'CLOSED', 'false-alarm': 'FALSE_ALARM' }[action];
      assert.ok(row.status, path); row.rowVersion++;
      if (action === 'acknowledge') { row.acknowledgedByAccountId = actorId; row.acknowledgedAt = new Date().toISOString(); }
      if (['resolve', 'false-alarm'].includes(action)) { row.resolutionNote = body.resolutionNote; row.resolvedAt = new Date().toISOString(); }
      if (['close', 'false-alarm'].includes(action)) row.closedAt = new Date().toISOString();
      return json(row);
    }
    if (path.endsWith('/image-metadata')) return json(metadata);
    if (path.endsWith('/image.png')) return route.fulfill({ contentType: 'image/png', body: png });
    if (path.endsWith('/presentation/published')) return json(presentation);
    if (path.endsWith('/snapshot')) return json({ robot: { robotId: id(20), robotName: 'MAR-01', status: 'BUSY' }, mqttConnected: true, heartbeatFresh: true, observedAt: new Date().toISOString() });
    if (path === '/api/v1/robots') return json(paged([{ robotId: id(20), robotName: 'MAR-01' }], url));
    if (path === '/api/v1/maps') return json(paged([{ mapId: id(21), mapName: 'Tầng 1 · Khu khám bệnh' }], url));
    if (path === '/api/v1/endpoints') return json(paged([{ endpointId: id(22), endpointName: 'Sảnh tiếp đón' }], url));
    if (path === '/api/v1/admin/staff') return json(paged([{ account: { accountId: id(50), fullName: 'Nhân viên trực' } }], url));
    return json(paged([], url));
  });
  const open = async (n = 2) => { await page.goto(`${base}/admin/emergency-center?incidentId=${id(n)}`); await expect(page.locator('.ec-detail-header')).toBeVisible(); };
  return { page, context, state, reads, writes, errors, open };
}
async function submitDialog(page, note) {
  const dialog = page.getByRole('dialog');
  if (note) await dialog.getByLabel('Ghi chú xử lý').fill(note);
  await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  return dialog;
}

async function checkFallDetails(scope, mode = 'verified') {
  const details = scope.locator('.ec-fall-details');
  const person = details.locator('.ec-person-detail');
  const robot = details.locator('.ec-robot-detail');
  await expect(person).toBeVisible();
  await expect(robot).toBeVisible();
  if (mode === 'robot-only') {
    await expect(person).toContainText('Chưa xác định vị trí người');
    await expect(person).not.toContainText('X ');
  } else {
    await expect(person).toContainText(mode === 'estimated' ? 'Vị trí người ước tính' : 'Vị trí người');
    await expect(person).toContainText(mode === 'estimated' ? 'X -0,75 m · Y 0,30 m' : 'X 0,00 m · Y 0,00 m');
  }
  await expect(robot).toContainText('Robot lúc phát hiện');
  if (mode === 'person-only') {
    await expect(robot).not.toContainText('X ');
  } else {
    await expect(robot).toContainText('X 1,20 m · Y 1,00 m');
  }
  const distance = scope.locator('.ec-fall-distance');
  if (mode === 'person-only' || mode === 'robot-only') {
    await expect(distance).toHaveCount(0);
  } else {
    await expect(distance).toContainText(mode === 'estimated' ? '2,07 m' : '1,56 m');
  }
}

async function checkSnapshotLayout(page, history) {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const photo = await page.locator('.ec-snapshot').boundingBox();
    const map = await page.locator('.ec-map-card').boundingBox();
    const [left, right] = history ? [photo, map] : [await page.locator('.ec-camera').boundingBox(), photo];
    if (width === 390) {
      assert.ok(left.y + left.height <= right.y, 'mobile stacks the media cards');
      assert.ok(photo.y + photo.height <= map.y, 'the map follows the detection frame');
    } else {
      assert.ok(left.x + left.width <= right.x && Math.abs(left.y - right.y) < 5, 'desktop pairs the media cards');
      if (!history) assert.ok(photo.y + photo.height <= map.y && map.width > photo.width, 'full-width map under the camera and snapshot');
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: `${output}/snapshot-${history ? 'history' : 'active'}-${width}.png`, fullPage: true });
  }
}

try {
  const f = await fixture(); await f.open();
  await expect(f.page.locator('.ec-detail-header h3')).toHaveText('AI nghi té ngã');
  await expect(f.page.locator('.ec-source-tabs')).toContainText('SOS bấm nút');
  await expect(f.page.locator('.ec-observation-marker')).toHaveCount(1);
  const map = f.page.locator('.ec-map-card');
  await expect(map.locator('.ec-sos-marker')).toBeVisible();
  await checkFallDetails(map);
  const expandMap = f.page.getByRole('button', { name: 'Phóng to bản đồ sự cố' });
  const expandedMap = f.page.getByRole('dialog', { name: 'Bản đồ sự cố' });
  await expandMap.click();
  await expect(expandedMap.locator('.ec-sos-marker')).toBeVisible();
  await expect(expandedMap.locator('.ec-observation-marker')).toBeVisible();
  await checkFallDetails(expandedMap);
  await f.page.keyboard.press('Escape');
  await expect(expandedMap).toBeHidden();
  await expect(expandMap).toBeFocused();
  assert.equal(f.writes.length, 0, 'opening a detail never accepts or creates media automatically');
  await f.page.locator('.ec-source-tabs').getByRole('button', { name: /AI nghi té ngã/ }).click();
  await expect(f.page.locator('.ec-incident')).toHaveCount(3);
  await f.page.locator(`[data-incident-id="${id(2)}"]`).click();
  await f.page.getByRole('button', { name: 'Tiếp nhận sự cố', exact: true }).click();
  await (await submitDialog(f.page)).waitFor({ state: 'hidden' });
  const confirm = f.page.getByRole('button', { name: 'Xác nhận cần hỗ trợ', exact: true });
  await expect(confirm).toBeDisabled();
  await expect(f.page.locator('.ec-detail-kicker')).toContainText('Đang xác minh');
  await expect(f.page.locator('.ec-review-note')).toContainText('Chỉ xác nhận khi có hình trực tiếp của đúng sự cố');
  const session = { sessionId: id(102), incidentId: id(2), robotId: id(20), mode: 'MONITOR', state: 'RINGING', staffAccountId: null, expiresAt: new Date(Date.now() + 60000).toISOString(), deviceSeenAt: new Date().toISOString() };
  f.state.sessions.push(session);
  await f.page.getByRole('button', { name: 'Mở camera xác minh', exact: true }).click();
  await expect(confirm).toBeEnabled();
  await expect(f.page.locator('.ec-next-step')).toContainText('Chưa xác nhận té ngã');
  const camera = f.page.locator('.ec-camera');
  const cameraBox = await camera.boundingBox(), mapBox = await map.boundingBox();
  assert.ok(cameraBox.x + cameraBox.width <= mapBox.x && Math.abs(cameraBox.y - mapBox.y) < 5,
    'desktop shows the camera to the left of the incident map');
  if (await f.page.evaluate(() => document.fullscreenEnabled)) {
    await camera.getByRole('button', { name: 'Phóng to camera' }).click();
    await expect(camera.locator('.ec-camera-view:fullscreen')).toBeVisible();
    await f.page.evaluate(() => {
      const room = window.fakeRooms.at(-1);
      room.emit('TrackUnsubscribed', room.track);
    });
    await expect(confirm).toBeDisabled();
    await expect(camera.locator('.ec-camera-placeholder')).toBeVisible();
    await camera.getByRole('button', { name: 'Thu nhỏ camera' }).click();
    await expect(camera.locator('.ec-camera-view:fullscreen')).toHaveCount(0);
    await f.page.evaluate(robotId => {
      const room = window.fakeRooms.at(-1);
      room.emit('TrackSubscribed', room.track, { source: 'camera' }, { identity: 'robot-' + robotId });
    }, session.robotId);
    await expect(confirm).toBeEnabled();
  }
  await expandMap.click();
  await expandedMap.getByRole('button', { name: 'Đóng bản đồ phóng to' }).click();
  await expect(expandedMap).toBeHidden();
  await expect(confirm).toBeEnabled();
  // The Pi can upload the still after the operator has already started a live review.
  const photo = f.page.locator('.ec-snapshot img').first();
  const photoReads = () => f.reads.filter(path => path === snapshotPath(2)).length;
  assert.equal(photoReads(), 0);
  f.state.snapshotError = 503;
  f.state.rows[1].sourceEvidenceRef = snapshotPath(2);
  f.state.rows[1].rowVersion++;
  await f.page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  const retryPhoto = f.page.getByRole('button', { name: 'Thử lại ảnh' });
  await expect(retryPhoto).toBeVisible();
  await expect(confirm).toBeEnabled();
  f.state.snapshotError = null;
  await retryPhoto.click();
  await expect(photo).toHaveJSProperty('naturalWidth', 640);
  await expect(photo).toHaveAttribute('src', /^blob:/);
  await expect(f.page.locator('.ec-incident.is-selected .ec-incident-photo')).toBeVisible();
  await expect(f.page.locator('.ec-evidence-details .ec-count')).toHaveText('1');
  const zoom = f.page.getByRole('button', { name: 'Phóng to ảnh', exact: true });
  await zoom.click();
  const expandedPhoto = f.page.getByRole('dialog', { name: 'Ảnh lúc phát hiện' });
  await expect(expandedPhoto.locator('img')).toHaveJSProperty('naturalWidth', 640);
  await f.page.keyboard.press('Escape');
  await expect(expandedPhoto).toBeHidden();
  await expect(zoom).toBeFocused();
  await checkSnapshotLayout(f.page, false);
  for (const name of ['coordination', 'evidence-details', 'progress']) {
    const section = f.page.locator(`details.ec-${name}`);
    await expect(section).toHaveJSProperty('open', false);
    await section.locator(':scope > summary').click();
    await expect(section).toHaveJSProperty('open', true);
    await section.locator(':scope > summary').click();
  }
  assert.equal(await f.page.evaluate(() => window.fakeRooms.length), 1, 'viewing the map and sections preserves the live session');
  assert.equal(f.writes.filter(w => w.path.endsWith('/accept')).length, 1);
  assert.equal(f.writes.some(w => w.path === '/api/v1/media-sessions'), false, 'reuse the incident ringing session');
  assert.equal(await f.page.evaluate(() => window.captureRequests), 0);
  await f.page.evaluate(() => clearInterval(window.fakeRooms.at(-1).animation));
  await expect(confirm).toBeDisabled({ timeout: 9000 });
  await expect(photo).toBeVisible();
  assert.equal(photoReads(), 2, 'one failed request and one retry, no reload on polling, zoom or evidence expansion');
  await f.page.evaluate(() => { const room = window.fakeRooms.at(-1); room.animation = setInterval(room.draw, 70); });
  await expect(confirm).toBeEnabled();
  await f.page.screenshot({ path: `${output}/desktop-review.png`, fullPage: true });
  await confirm.click(); session.state = 'RECONNECTING';
  const dialog = await submitDialog(f.page);
  await expect(dialog.getByRole('alert')).toContainText('Cần mở camera');
  assert.equal(f.writes.some(w => w.path.endsWith('/confirm')), false, 'preflight must block a lost backend review');
  session.state = 'ACTIVE';
  await f.page.waitForTimeout(3200);
  await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await expect(f.page.getByRole('button', { name: 'Xác nhận xử lý xong', exact: true })).toBeVisible();
  const route = map.locator('.ec-response-route');
  await expect(route).toHaveCSS('stroke-dasharray', '6px, 7px');
  await checkFallDetails(map);
  await expandMap.click();
  await expect(expandedMap.locator('.ec-response-route')).toHaveCSS('stroke-dasharray', '6px, 7px');
  await f.page.keyboard.press('Escape');
  await expect(expandedMap).toBeHidden();
  assert.equal(f.reads.some(r => r.endsWith(`/${id(2)}/response-route`)), true);
  await f.page.getByRole('button', { name: 'Xác nhận xử lý xong', exact: true }).click();
  await (await submitDialog(f.page, 'Đã kiểm tra trực tiếp và hoàn thành hỗ trợ người cần trợ giúp.')).waitFor({ state: 'hidden' });
  await expect(f.page.getByRole('button', { name: 'Đóng hồ sơ', exact: true })).toBeVisible();
  await f.page.getByRole('button', { name: 'Đóng hồ sơ', exact: true }).click();
  await (await submitDialog(f.page)).waitFor({ state: 'hidden' });
  await expect(f.page.locator('.ec-detail-kicker')).toContainText('Đã đóng');
  assert.deepEqual(f.writes.filter(w => w.path.startsWith('/api/v1/emergency-incidents/')).map(w => w.path.split('/').at(-1)), ['acknowledge', 'confirm', 'resolve', 'close']);
  await f.page.locator('.ec-tabs').getByRole('button', { name: 'Lịch sử', exact: true }).click();
  await f.page.locator('.ec-source-tabs').getByRole('button', { name: /AI nghi té ngã/ }).click();
  await expect.poll(() => f.reads.some(r => r.includes('type=AI_SUSPECTED_FALL') && r.includes('status=CLOSED'))).toBe(true);
  await expect(photo).toHaveJSProperty('naturalWidth', 640);
  await expect(f.page.locator('.ec-outcome')).toContainText('Đã kiểm tra trực tiếp');
  await expect(f.page.locator('.ec-camera, .ec-next-step')).toHaveCount(0);
  await expect(f.page.locator('.ec-observation-marker')).toBeVisible();
  await expect(f.page.locator('.ec-sos-marker')).toBeVisible();
  await expect(f.page.locator('.ec-response-route')).toHaveCount(0);
  await checkFallDetails(map);
  assert.ok(!f.reads.some(path => path.endsWith('/response-route/saved')));
  await checkSnapshotLayout(f.page, true);
  const day = f.page.getByLabel('Lọc lịch sử theo ngày');
  await day.fill('2026-12-17');
  await expect.poll(() => f.reads.some(read => {
    const query = new URL(read, base).searchParams;
    return query.get('status') === 'CLOSED' && query.get('type') === 'AI_SUSPECTED_FALL'
      && query.get('from') === new Date('2026-12-17T00:00:00').toISOString()
      && query.get('to') === new Date('2026-12-17T23:59:59.999').toISOString();
  })).toBe(true);
  await expect(photo).toHaveJSProperty('naturalWidth', 640);
  const privateUrl = await photo.getAttribute('src');
  f.state.detailError = 403;
  await f.page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(f.page.locator('.ec-detail')).toContainText('không có quyền xem');
  await expect(photo).toHaveCount(0);
  await expect.poll(() => f.page.evaluate(async src => {
    const img = new Image(); img.src = src;
    return img.decode().then(() => true, () => false);
  }, privateUrl)).toBe(false);
  f.state.detailError = null;
  f.state.snapshotError = 404;
  await f.page.getByRole('button', { name: 'Bỏ lọc ngày' }).click();
  await expect(day).toHaveValue('');
  await expect(f.page.locator('.ec-snapshot')).toContainText('hết hạn');
  await expect(f.page.locator('.ec-outcome')).toBeVisible();
  await expect(f.page.locator('.ec-evidence-details .ec-count')).toHaveText('0');
  f.state.snapshotError = null;
  f.state.rows[3].sourceEvidenceRef = snapshotPath(2); // stale reference to another incident
  const beforeSwitch = photoReads();
  await f.page.locator('.ec-tabs').getByRole('button', { name: /^Đang diễn ra/ }).click();
  await f.page.locator(`[data-incident-id="${id(4)}"]`).click();
  await expect(f.page.locator('.ec-observation-marker')).toHaveCount(1);
  await expect(f.page.locator('.ec-sos-marker')).toHaveCount(0);
  await checkFallDetails(map, 'robot-only');
  await expect(photo).toHaveCount(0);
  assert.equal(photoReads(), beforeSwitch);
  f.state.enabled = false;
  await f.page.getByRole('button', { name: 'Mở camera xác minh', exact: true }).click();
  await expect(f.page.locator('.ec-camera')).toContainText('Máy chủ chưa bật dịch vụ camera');
  await f.page.getByRole('button', { name: 'Đánh dấu báo động nhầm', exact: true }).click();
  await (await submitDialog(f.page, 'Nhân viên đã kiểm tra trực tiếp, người đang chủ động ngồi nghỉ.')).waitFor({ state: 'hidden' });
  await expect(f.page.locator('.ec-detail-kicker')).toContainText('Báo động nhầm');
  await expect(f.page.locator('.ec-outcome')).toContainText('Lý do báo động nhầm');
  await expect(f.page.locator('.ec-camera, .ec-response-route')).toHaveCount(0);
  await f.page.locator(`[data-incident-id="${id(3)}"]`).click();
  await expect(map.locator('.ec-sos-marker')).toBeVisible();
  await expect(map.locator('.ec-observation-marker, .ec-estimate-marker')).toHaveCount(0);
  await checkFallDetails(map, 'person-only');
  await expect(f.page.getByRole('button', { name: 'Tiếp nhận sự cố', exact: true })).toBeVisible();
  await expect(f.page.getByRole('button', { name: 'Mở camera xác minh', exact: true })).toBeVisible();
  const unassigned = f.page.locator('.ec-routing-check');
  await expect(unassigned).toContainText('Phòng trực');
  await expect(unassigned.getByRole('button', { name: 'Điều phối lại' })).toBeEnabled();
  assert.equal(f.writes.some(w => w.path.endsWith('/retry-routing')), false, 'unassigned fall alerts never trigger automatic routing');
  for (const width of [1440, 1024, 390]) {
    await f.page.setViewportSize({ width, height: 950 });
    assert.equal(await f.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, `no overflow at ${width}px`);
    const placeholder = f.page.locator('.ec-camera-placeholder');
    assert.equal(await placeholder.evaluate(el => el.scrollWidth > el.clientWidth + 1), false, `camera instructions fit at ${width}px`);
    const cameraBox = await f.page.locator('.ec-camera-view').boundingBox(), placeholderBox = await placeholder.boundingBox();
    assert.ok(placeholderBox.x >= cameraBox.x - 1 && placeholderBox.x + placeholderBox.width <= cameraBox.x + cameraBox.width + 1, `camera instructions stay inside viewport at ${width}px`);
    if (width === 390) {
      const compactCamera = await camera.boundingBox(), compactMap = await map.boundingBox();
      assert.ok(compactCamera.y + compactCamera.height <= compactMap.y, 'mobile stacks the map below verification video');
      await camera.screenshot({ path: `${output}/camera-mobile-final.png` });
    }
    await f.page.screenshot({ path: `${output}/layout-${width}.png`, fullPage: true });
  }
  f.state.rows[0].sourceEvidenceRef = snapshotPath(1);
  await f.page.locator(`[data-incident-id="${id(1)}"]`).click();
  await expect(f.page.locator('.ec-detail-header h3')).toHaveText('SOS bấm nút');
  await expect(map.locator('.ec-fall-details, .ec-fall-distance')).toHaveCount(0);
  await expect(f.page.locator('.ec-next-step button')).toHaveCount(0);
  await expect(photo).toHaveCount(0);
  assert.ok(!f.reads.includes(snapshotPath(1)));
  assert.deepEqual(f.errors, []); await f.context.close();

  const past = await fixture();
  const row = past.state.rows[3];
  Object.assign(row, { status: 'CLOSED', closedAt: new Date().toISOString(), sourceEvidenceRef: snapshotPath(4) });
  await past.open(4);
  await past.page.locator('.ec-tabs').getByRole('button', { name: 'Lịch sử', exact: true }).click();
  await expect(past.page.locator('.ec-observation-marker')).toBeVisible();
  const pastMap = past.page.locator('.ec-map-card');
  await checkFallDetails(pastMap, 'robot-only');
  await expect(past.page.locator('.ec-sos-marker, .ec-estimate-marker, .ec-response-route')).toHaveCount(0);
  await past.page.getByRole('button', { name: 'Phóng to bản đồ sự cố' }).click();
  await expect(past.page.locator('.ec-map-modal .ec-observation-marker')).toBeVisible();
  await checkFallDetails(past.page.locator('.ec-map-modal'), 'robot-only');
  await past.page.keyboard.press('Escape');
  assert.ok(past.reads.includes(`/api/v1/emergency-incidents/${id(4)}/location`));
  assert.ok(!past.reads.some(path => path.includes('/response-route')), 'history does not require a walking route');
  row.status = 'OPEN'; row.closedAt = null;
  await past.page.locator('.ec-tabs').getByRole('button', { name: /^Đang diễn ra/ }).click();
  await past.page.locator(`[data-incident-id="${id(4)}"]`).click();
  await expect(past.page.locator('.ec-observation-marker')).toBeVisible();
  past.state.estimate = true; row.rowVersion++;
  await past.page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(past.page.locator('.ec-estimate-marker')).toBeVisible();
  await checkFallDetails(pastMap, 'estimated');
  await expect(past.page.locator('.ec-sos-marker, .ec-response-route')).toHaveCount(0);
  past.state.mismatchedMap = true; row.rowVersion++;
  await past.page.getByRole('button', { name: 'Tải lại', exact: true }).click();
  await expect(pastMap).toContainText('chưa khớp phiên bản bản đồ');
  await expect(pastMap.locator('.ec-sos-marker, .ec-estimate-marker, .ec-observation-marker, .ec-fall-distance')).toHaveCount(0);
  assert.equal(past.writes.length, 0); assert.deepEqual(past.errors, []); await past.context.close();

  const other = await fixture('STAFF', id(99));
  other.state.rows[1].sourceEvidenceRef = snapshotPath(2);
  await other.open();
  await expect(other.page.locator('.ec-snapshot, .ec-incident-photo')).toHaveCount(0);
  assert.ok(!other.reads.includes(snapshotPath(2)));
  await expect(other.page.getByRole('button', { name: 'Mở camera xác minh', exact: true })).toHaveCount(0);
  await expect(other.page.locator('.ec-next-step button')).toHaveCount(0);
  assert.equal(other.writes.length, 0); assert.deepEqual(other.errors, []); await other.context.close();

  const sos = await fixture('STAFF'); await sos.open(1);
  await sos.page.getByRole('button', { name: 'Kết nối hỗ trợ SOS', exact: true }).click();
  await expect(sos.page.locator('.ec-camera-state')).toContainText('Trực tiếp');
  assert.equal(sos.writes.find(w => w.path === '/api/v1/media-sessions').body.mode, 'ASSIST');
  assert.equal(await sos.page.evaluate(() => window.captureRequests), 0);
  await sos.page.getByRole('button', { name: 'Bật micro trao đổi', exact: true }).click();
  await expect.poll(() => sos.page.evaluate(() => window.microphoneChanges)).toEqual([true]);
  await sos.page.getByRole('button', { name: 'Ngắt camera', exact: true }).click();
  await expect.poll(() => sos.writes.some(w => w.path.endsWith('/end'))).toBe(true);
  assert.deepEqual(sos.errors, []); await sos.context.close();
  console.log('PASS: admin-only detection snapshots, delayed upload, retry, zoom, saved history map and responsive layout, AI source and history filter, admin fall acknowledgement, scoped MONITOR accept/join, live-frame guard, stale camera preflight, confirm/resolve/close, fallback position, offline/manual false alarm, assigned staff and ASSIST SOS microphone. All APIs and LiveKit mocked.');
} finally { await browser.close(); }
