import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.TEST_URL || 'http://127.0.0.1:5175';
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const calls = [], errors = [];
let job = null, online = true;
const workflow = (id, type) => ({ workflow: { workflowId: id, workflowName: type === 'MAPPING' ? 'Quét và lưu' : 'Thông báo chung', serviceType: type, schemaVersion: 3, status: 'PUBLISHED', acceptsNewJobs: true, definitionHash: 'fixture', versionNo: 1 }, steps: [{ enabled: true, stepTypeCode: 'INTERACT', paramsJson: { action: 'SPEAK' } }] });
const robot = { robotId: 'robot-1', robotName: 'Robot kiểm thử', status: 'IDLE' };
const detail = () => ({ job, steps: [{ jobStepId: 'wait', status: 'RUNNING', stepTypeSnapshot: 'WAIT', resolvedInputsJson: { event_type: 'MAPPING_SAVE_REQUESTED' } }] });
const motion = () => calls.filter(call => call.path.endsWith('/mapping-control') && call.method === 'POST');
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(() => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { role: 'ADMIN', username: 'fixture' }, tokens: { accessToken: 'fixture-only' } })));
await page.route('**/api/v1/**', async route => {
  const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
  assert.equal(request.headers().authorization, 'Bearer fixture-only');
  const body = request.postDataJSON();
  calls.push({ path, method, body });
  const json = value => route.fulfill({ json: value });
  const paged = rows => json({ content: rows, last: true, totalPages: 1 });
  if (path.endsWith('/auth/me')) return json({ role: 'ADMIN', username: 'fixture' });
  if (path === '/api/v1/robots') return paged([robot]);
  if (path === '/api/v1/floors') return paged([{ floorId: 'floor-1', floorName: 'Tầng 1', active: true }]);
  if (path.endsWith('/published/all')) return json([workflow('map-workflow', 'MAPPING'), workflow('speech-workflow', 'SPEECH')]);
  if (path.endsWith('/snapshot')) return json({ robot, mqttConnected: online, heartbeatFresh: online, dispatchReady: online, activeJobId: job && job.status === 'RUNNING' ? job.jobId : null });
  if (path === '/api/v1/jobs') return paged(job ? [job] : []);
  if (path === '/api/v1/mapping-jobs') {
    job = { jobId: 'map-job', jobCode: 'JOB-TEST', status: 'RUNNING', selectedJobStepId: 'wait', workflowId: body.workflowId, inputJson: { floor_id: body.floorId, map_name: body.mapName }, queuedAt: new Date().toISOString() };
    return json({ jobId: job.jobId, jobCode: job.jobCode });
  }
  if (path === '/api/v1/jobs/map-job') return json(detail());
  if (path.endsWith('/mapping-session')) return json({ mapping_session_id: 'mapping-session-1', state: 'MAPPING', job_status: job.status, potentially_open: true });
  if (path.endsWith('/mapping-control') && method === 'GET') return route.fulfill({ status: 204 });
  if (path.endsWith('/mapping-preview.png') || path.endsWith('/camera-preview.jpg')) return route.fulfill({ status: 204 });
  if (method === 'GET') return paged([]);
  throw Error('Unexpected mutation ' + method + ' ' + path);
});

const button = name => page.getByRole('button', { name, exact: true });
const waitForSave = disabled => page.waitForFunction(value => {
  const save = document.querySelector('.ro-save-card button.primary');
  return save?.disabled === value;
}, disabled);
try {
  await mkdir('.workstation-build/workstation-control', { recursive: true });
  await page.goto(base + '/workstations');
  await page.getByRole('group', { name: 'Chế độ điều phối', exact: true }).waitFor();
  assert.equal(await button('Quét & điều khiển').count(), 0, 'Dispatch has no duplicated scan tab');
  assert.equal(await button('Tạo nhiệm vụ quét').count(), 0, 'Dispatch does not mount mapping controls');
  await page.goto(base + '/workstations?mode=mapping');
  await page.waitForURL('**/admin/map?stage=scan');
  await page.getByText('Thiết lập phiên quét', { exact: true }).click();
  await page.getByLabel('Robot', { exact: true }).selectOption('robot-1');
  await page.getByLabel('Tầng', { exact: true }).selectOption('floor-1');
  await page.getByLabel('Quy trình quét đã phát hành').selectOption('map-workflow');
  await page.getByLabel('Tên bản đồ', { exact: true }).fill('Map kiểm thử');
  assert.equal(calls.filter(call => call.method !== 'GET').length, 0, 'Loading and choosing do not send robot commands');
  await button('Tạo nhiệm vụ quét').click();
  await waitForSave(false);
  assert.deepEqual(calls.find(call => call.path.endsWith('/mapping-jobs')).body, { workflowId: 'map-workflow', robotId: 'robot-1', floorId: 'floor-1', mapName: 'Map kiểm thử' });
  assert.equal(await page.getByRole('heading', { name: 'Di chuyển khi quét', exact: true }).count(), 0);
  assert.equal(await button('↑ Tiến').count(), 0);
  await page.getByRole('region', { name: 'Camera robot', exact: true }).waitFor();
  assert.equal(await page.getByLabel('URL video từ robot').count(), 0, 'Camera uses the robot media session instead of a manually entered URL');
  await button('← Thư viện bản đồ').click();
  await page.getByRole('heading', { name: 'Thư viện bản đồ', exact: true }).waitFor();
  await page.goto(base + '/workstations?mode=speech');
  await page.getByLabel('Nội dung thông báo').waitFor();
  assert.match(page.url(), /mode=speech/);
  await page.reload();
  await page.getByLabel('Nội dung thông báo').waitFor();
  assert.equal(await button('Quét & điều khiển').count(), 0);
  await page.goto(base + '/admin/map?stage=scan');
  await waitForSave(false);
  assert.equal(calls.filter(call => call.path.endsWith('/mapping-jobs')).length, 1, 'Returning resumes tracking without creating another job');
  online = false;
  await waitForSave(true);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: '.workstation-build/workstation-control/mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: '.workstation-build/workstation-control/desktop.png', fullPage: true });
  assert.equal(motion().length, 0, 'Opening and leaving the scan workspace sends no movement requests');
  assert.deepEqual(errors, []);
  console.log('PASS: legacy mapping redirect, mapping without manual controls, camera, speech, resume, offline save lock and mobile layout. All robot APIs mocked.');
} finally {
  await browser.close();
}
