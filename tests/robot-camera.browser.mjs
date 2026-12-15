import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5187';
const id = n => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const accountId = id(2), robotId = id(1), otherRobot = id(4);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1050, height: 800 } });
let sessions = [], serial = 4, enabled = true, deviceOnline = true;
const writes = [], reads = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(accountId => {
  localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { accountId, username: 'camera-test', role: 'ADMIN' }, tokens: { accessToken: 'fixture' } }));
  localStorage.setItem('mar.robotCameraUrl', 'http://pi.example.test:8080/stream');
  window.fakeRooms = []; window.captureRequests = 0;
  navigator.mediaDevices.getUserMedia = async () => { window.captureRequests++; throw Error('Local capture must never be requested'); };
}, accountId);
const sdk = `
export const RoomEvent = Object.fromEntries(['TrackSubscribed','TrackUnsubscribed','TrackMuted','TrackUnmuted','Reconnecting','Reconnected','Disconnected','DataReceived'].map(x=>[x,x]));
export const Track = {Kind:{Video:'video'},Source:{Camera:'camera'}};
export const DisconnectReason = {DUPLICATE_IDENTITY:2};
export class Room {
 constructor(){this.events=new Map();window.fakeRooms.push(this);this.localParticipant={setMicrophoneEnabled(){throw Error('Local microphone must stay off');}};}
 on(event,listener){this.events.set(event,listener);return this;}
 emit(event,...args){this.events.get(event)?.(...args);}
 removeAllListeners(){this.events.clear();}
 async connect(url,token){this.token=token;this.url=url;
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;const context=canvas.getContext('2d');
  let count=0;this.draw=()=>{context.fillStyle='#173e65';context.fillRect(0,0,320,240);context.fillStyle='#b8d6ef';context.font='10px Arial';context.fillText('Camera mô phỏng · '+(++count),10,230);};
  this.draw();this.animation=setInterval(this.draw,70);this.stream=canvas.captureStream(15);
  this.track={kind:'video',attach:element=>{element.srcObject=this.stream;},detach:element=>{element.srcObject=null;}};
  this.emit('TrackSubscribed',this.track,{source:'camera'},{identity:'robot-'+token.slice('fixture-'.length)});
 }
 async disconnect(){this.disconnected=true;clearInterval(this.animation);this.stream?.getTracks().forEach(track=>track.stop());}
}`;
await page.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname;
  if (path === '/__camera-test') return route.fulfill({ contentType: 'text/html', body: '<div id="test-root" class="lo-page" style="max-width:620px;margin:30px auto;font:14px Arial;color:#172f4d"></div>' });
  if (path.includes('/node_modules/.vite/deps/livekit-client.js')) return route.fulfill({ contentType: 'application/javascript', body: sdk });
  if (!path.startsWith('/api/v1/')) return url.origin === base ? route.continue() : route.abort();
  assert.equal(request.headers().authorization, 'Bearer fixture');
  const json = (body, status = 200) => route.fulfill({ json: body, status });
  const body = request.method() === 'POST' ? request.postDataJSON() : null;
  if (body) writes.push({ path, body });
  else reads.push(path);
  if (path === '/api/v1/media/configuration') return json({ enabled });
  if (path === '/api/v1/media-sessions' && !body) return json(sessions);
  if (path === '/api/v1/media-sessions') {
    assert.deepEqual(Object.keys(body).sort(), ['mode', 'robotId']); assert.equal(body.mode, 'MONITOR');
    if (!deviceOnline) return json({ message: 'MEDIA_DEVICE_NOT_CONNECTED' }, 400);
    const session = { sessionId: id(serial++), robotId: body.robotId, staffAccountId: accountId, mode: 'MONITOR', state: 'CONNECTING', expiresAt: new Date(Date.now() + 60000).toISOString() };
    sessions.push(session); return json(session);
  }
  const session = sessions.find(value => path.includes(value.sessionId));
  if (path.endsWith('/observer-token')) {
    assert.equal(request.headers()['content-type'], 'application/json');
    assert.deepEqual(Object.keys(body), ['viewerId']);
    assert.match(body.viewerId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    return json({ url: 'wss://camera.example.test', token: 'fixture-' + session.robotId, room: 'mar-' + session.sessionId, identity: 'observer-' + accountId + '-' + body.viewerId, session, expiresAt: session.expiresAt });
  }
  assert.ok(!path.endsWith('/join-token') && !path.endsWith('/accept'), 'observer never joins as the assigned staff');
  if (path.endsWith('/end')) { assert.equal(body.reason, 'MONITOR_VIEW_CLOSED'); sessions = sessions.filter(value => value !== session); return json({ ...session, state: 'ENDED' }); }
  assert.ok(session, `Only media endpoints may be called: ${path}`); return json(session);
});
const count = suffix => writes.filter(value => value.path.endsWith(suffix)).length;
try {
  await page.goto(base + '/__camera-test');
  await page.evaluate(async ({ robotId }) => {
    const { default: React } = await import('/node_modules/.vite/deps/react.js');
    const { default: ReactDOM } = await import('/node_modules/.vite/deps/react-dom_client.js');
    const { default: Camera } = await import('/src/pages/Admin/robotOperations/RobotCamera.jsx');
    // The 4:3 video is pillarboxed by Live Operations' 16:10 camera viewport.
    await import('/src/pages/Admin/liveOperations/operationsDesign.css');
    const root = ReactDOM.createRoot(document.getElementById('test-root'));
    const fallback = React.createElement(React.Fragment, null,
      React.createElement('div', { className: 'ro-preview' }, React.createElement('img', { alt: 'Ảnh camera dự phòng', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=' })),
      React.createElement('small', null, 'Ảnh camera gần nhất'));
    window.renderCamera = (id, shared = false, withFallback = false) => root.render(React.createElement(React.StrictMode, null,
      id ? React.createElement(React.Fragment, null,
        React.createElement(Camera, { key: id, robotId: id, fallback: withFallback ? fallback : null }), shared ? React.createElement(Camera, { key: id + '-second', robotId: id }) : null) : null));
    window.renderCamera(robotId, true);
  }, { robotId });
  await expect(page.locator('.rc-live')).toHaveCount(2);
  assert.equal(count('/media-sessions'), 1, 'StrictMode and two panels share one MONITOR create');
  assert.equal(count('/observer-token'), 1);
  assert.equal(await page.evaluate(() => window.captureRequests), 0);
  await mkdir('.workstation-build/robot-camera', { recursive: true });
  let seq = 0;
  const sendOverlay = async (patch = {}, sender = robotId, topic = 'mar.ai.overlay.v1') => page.evaluate(({ patch, sender, topic, sessionId, seq }) => {
    const packet = { v: 1, media_session_id: sessionId, seq, width: 320, height: 240, status: 'OK',
      detections: [
        { bbox: [.1, .14, .3, .74], confidence: .95, state: 'PERSON', track_id: 1, distance_m: 1.8,
          joints: [[0,.25,.22],[1,.265,.2],[2,.235,.2],[3,.284,.214],[4,.216,.214],
            [5,.31,.31],[6,.19,.31],[7,.35,.42],[8,.15,.42],[9,.38,.52],[10,.12,.52],
            [11,.29,.55],[12,.21,.55],[13,.3,.69],[14,.2,.69],[15,.31,.84],[16,.19,.84]] },
        { bbox: [.51, .56, .45, .24], confidence: .9, state: 'SUSPECTED_FALL', track_id: 2,
          joints: [[0,.55,.65],[2,.55,.63],[4,.57,.66],[5,.62,.62],[6,.62,.7],[7,.69,.6],[8,.68,.75],
            [9,.75,.61],[10,.75,.76],[11,.76,.65],[12,.76,.7],[13,.84,.6],[14,.84,.71],[15,.93,.65],[16,.93,.73]] },
      ], ...patch };
    window.fakeRooms.at(-1).emit('DataReceived', new TextEncoder().encode(JSON.stringify(packet)), { identity: 'robot-' + sender }, undefined, topic);
  }, { patch, sender, topic, seq: ++seq, sessionId: sessions.find(session => session.robotId === robotId)?.sessionId });
  const overlayHasPixels = () => page.locator('.rc-ai-overlay').first().evaluate(canvas =>
    canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(value => value !== 0));
  const overlayColors = (index = 0) => page.locator('.rc-ai-overlay').nth(index).evaluate(canvas => {
    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;
    const scale = Math.min(window.devicePixelRatio, 2);
    if (width !== Math.round(canvas.clientWidth * scale) || height !== Math.round(canvas.clientHeight * scale)) return null;
    const videoWidth = Math.min(width, height * 4 / 3), videoHeight = videoWidth * 3 / 4;
    // Sample a small neighborhood to allow for subpixel positioning and antialiasing.
    const hasColor = (x, y, rgb) => {
      const px = Math.round((width - videoWidth) / 2 + x * videoWidth);
      const py = Math.round((height - videoHeight) / 2 + y * videoHeight);
      const pixels = ctx.getImageData(px - 2, py - 2, 5, 5).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] > 190 && rgb.every((channel, j) => Math.abs(pixels[i + j] - channel) <= 3)) return true;
      }
      return false;
    };
    return {
      box: hasColor(.1, .5, [53, 217, 139]),
      shoulder: hasColor(.31, .31, [255, 216, 93]),
      bone: hasColor(.25, .31, [40, 204, 230]),
      ankle: hasColor(.93, .73, [255, 216, 93]),
    };
  });
  const pose = { box: true, shoulder: true, bone: true, ankle: true };
  await sendOverlay({}, otherRobot);
  assert.equal(await overlayHasPixels(), false, 'another robot cannot draw boxes');
  await sendOverlay({ media_session_id: id(9) });
  assert.equal(await overlayHasPixels(), false, 'another session cannot draw boxes');
  await sendOverlay();
  await expect(page.locator('.rc-ai-controls').first()).toContainText('2 người');
  const master = page.getByLabel('Khung nhận diện người', { exact: true }).first();
  const joints = page.getByLabel('Khớp và đường nối', { exact: true });
  await expect(joints.first()).toBeChecked();
  const viewport = await page.locator('.rc-video').first().boundingBox();
  assert.ok(Math.abs(viewport.width / viewport.height - 1.6) < .01);
  await expect.poll(() => overlayColors()).toEqual(pose);
  await page.locator('.rc-camera-card').first().screenshot({ path: '.workstation-build/robot-camera/pose-desktop.png' });
  await page.screenshot({ path: '.workstation-build/robot-camera/live-camera.png', fullPage: true });
  await joints.first().uncheck();
  await expect.poll(() => overlayColors()).toEqual({ box: true, shoulder: false, bone: false, ankle: false });
  await expect(joints.nth(1)).toBeChecked();
  assert.deepEqual(await overlayColors(1), pose, 'each panel has its own display preference');
  await joints.first().check();
  await master.uncheck();
  await expect(joints.first()).toBeDisabled();
  await expect(page.locator('.rc-ai-overlay').first()).toBeHidden();
  await expect(page.locator('.rc-ai-overlay').nth(1)).toBeVisible();
  await master.check();
  await expect(joints.first()).toBeEnabled();
  await page.getByRole('button', { name: 'Phóng lớn camera' }).first().click();
  await expect(page.locator('.rc-camera-card:fullscreen')).toBeVisible();
  await sendOverlay();
  await expect.poll(() => overlayColors()).toEqual(pose);
  await page.screenshot({ path: '.workstation-build/robot-camera/pose-fullscreen.png' });
  await page.evaluate(() => document.exitFullscreen());
  await page.setViewportSize({ width: 390, height: 844 });
  await sendOverlay();
  await expect.poll(() => overlayColors()).toEqual(pose);
  await page.screenshot({ path: '.workstation-build/robot-camera/ai-overlay-mobile.png', fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.setViewportSize({ width: 1050, height: 800 });
  await expect(page.locator('.rc-ai-controls').first()).toContainText('Đang chờ kết quả nhận diện mới', { timeout: 4500 });
  assert.equal(await overlayHasPixels(), false, 'stale AI boxes disappear while video continues');
  await expect(page.locator('.rc-live')).toHaveCount(2);
  await sendOverlay({ status: 'PAUSED' });
  await expect(page.locator('.rc-ai-controls').first()).toContainText('tạm nhường');
  assert.equal(await overlayHasPixels(), false);
  await sendOverlay({ width: 320, height: 180 });
  await expect(page.locator('.rc-ai-controls').first()).toContainText('chưa khớp camera');
  assert.equal(await overlayHasPixels(), false);
  await sendOverlay();
  await expect(page.locator('.rc-ai-controls').first()).toContainText('2 người');
  await page.evaluate(() => clearInterval(window.fakeRooms.at(-1).animation));
  await expect(page.locator('.rc-live')).toHaveCount(0, { timeout: 8000 });
  await expect(page.locator('.rc-ai-overlay').first()).toBeHidden();
  await expect(page.locator('.rc-placeholder').first()).toContainText('chưa có khung hình mới');
  await page.evaluate(() => { const room = window.fakeRooms.at(-1); room.animation = setInterval(room.draw, 70); });
  await expect(page.locator('.rc-live')).toHaveCount(2);
  await page.evaluate(robotId => window.renderCamera(robotId), robotId);
  await expect(page.locator('.rc-live')).toHaveCount(1);
  assert.equal(count('/end'), 0, 'one remaining panel keeps the shared viewer alive');
  await page.getByRole('button', { name: 'Ngừng xem', exact: true }).click();
  await expect.poll(() => count('/end')).toBe(1);
  await expect(page.locator('video')).toBeHidden();
  await page.getByRole('button', { name: 'Mở camera', exact: true }).click();
  await expect(page.locator('.rc-live')).toHaveCount(1);
  await page.evaluate(id => window.renderCamera(id), otherRobot);
  await expect(page.locator('.rc-live')).toHaveCount(1);
  await expect.poll(() => count('/end')).toBe(2);
  assert.equal(await page.evaluate(() => window.fakeRooms.at(-1).token), 'fixture-' + otherRobot);
  await page.evaluate(() => window.renderCamera(null));
  await expect.poll(() => count('/end')).toBe(3);
  const beforeSos = writes.length;
  sessions = [{ sessionId: id(8), robotId, staffAccountId: otherRobot, incidentId: id(9), mode: 'ASSIST', state: 'ACTIVE', expiresAt: new Date(Date.now() + 60000).toISOString() }];
  await page.evaluate(id => window.renderCamera(id), robotId);
  await expect(page.locator('.rc-live')).toHaveCount(1);
  assert.deepEqual(writes.slice(beforeSos).map(value => value.path), [`/api/v1/media-sessions/${id(8)}/observer-token`]);
  // The status refresh must keep observing a session owned by another responder.
  await expect.poll(() => reads.includes(`/api/v1/media-sessions/${id(8)}`), { timeout: 7000 }).toBe(true);
  await expect(page.locator('.rc-live')).toHaveCount(1);
  await page.evaluate(() => window.renderCamera(null));
  await expect.poll(() => page.evaluate(() => window.fakeRooms.at(-1).disconnected)).toBe(true);
  assert.equal(count('/end'), 3, 'closing the observer leaves the SOS session active');
  sessions = []; deviceOnline = false;
  await page.waitForTimeout(400);
  await page.evaluate(id => window.renderCamera(id), robotId);
  await expect(page.locator('.rc-camera-card')).toContainText('Robot chưa kết nối dịch vụ camera');
  await expect(page.locator('.rc-video img')).toHaveCount(0);
  await expect(page.getByText('Nguồn video dự phòng', { exact: true })).toHaveCount(0);
  await expect(page.locator('a[href*="tab=robot-camera"]')).toHaveCount(0);
  await page.evaluate(id => window.renderCamera(id, false, true), robotId);
  await expect(page.locator('.rc-video > .rc-fallback')).toBeVisible();
  await expect(page.locator('.rc-placeholder')).toHaveCount(0);
  await expect(page.locator('.rc-camera-card > .rc-fallback')).toHaveCount(0);
  await expect(page.locator('.rc-live')).toHaveCount(0);
  await expect(page.getByAltText('Ảnh camera dự phòng')).toBeVisible();
  const bounds = await page.locator('.rc-video').boundingBox(), backup = await page.locator('.rc-fallback').boundingBox();
  assert.ok(backup.y >= bounds.y && backup.y + backup.height <= bounds.y + bounds.height + 1, 'Fallback stays inside the single camera viewport');
  await page.getByRole('button', { name: 'Ngừng xem', exact: true }).click();
  await expect(page.locator('.rc-fallback')).toHaveCount(0);
  await expect(page.locator('.rc-placeholder')).toContainText('Đã ngừng xem');
  await page.getByRole('button', { name: 'Mở camera', exact: true }).click();
  await expect(page.locator('.rc-video > .rc-fallback')).toBeVisible();
  deviceOnline = true;
  await page.getByRole('button', { name: 'Kết nối lại', exact: true }).click();
  await expect(page.locator('.rc-live')).toHaveCount(1);
  await expect(page.locator('.rc-fallback')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.equal(await page.evaluate(() => window.captureRequests), 0);
  assert.deepEqual(errors, []);
  await page.evaluate(() => window.renderCamera(null));
  console.log('PASS: observer token headers, MONITOR and another responder\'s SOS video, authenticated AI boxes and skeletons, independent toggles, fullscreen/mobile, stale overlays, no local capture, shared StrictMode lifecycle, pause/resume, robot switch, SOS cleanup protection and Pi reconnect. All APIs and media server mocked.');
} catch (error) {
  console.error('Camera page errors:', errors, 'URL:', page.url(), 'Panel:', await page.locator('body').innerText().catch(() => 'unavailable'));
  throw error;
} finally { await browser.close(); }
