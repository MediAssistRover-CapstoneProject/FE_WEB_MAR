import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const base = process.env.WORKFLOW_TEST_URL || 'http://127.0.0.1:5189';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
});
const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
const page = await context.newPage();
page.setDefaultTimeout(7000);
const standardId = '7e7a373c-0ca0-43e0-857f-d9509dc1b9c6';
const importantId = '73c12a6b-dd4c-42e6-b1c1-d8438fd527e5';
const oldId = 'delivery-before-sos';
const paged = content => ({ content, last: true, totalPages: 1 });
const code = (kind, suffix) => 'WF_STAFF_' + (kind === 'important' ? 'FACE' : 'QR') + '_DELIVERY_' + suffix;

function fixture(workflowId, kind, { withSos = true, versionNo = 1, workflowCode = code(kind, 'MAIN') } = {}) {
  const taskId = workflowId + '-task';
  const step = (stepCode, stepTypeCode, method, purpose, timeoutSec) => ({
    stepId: workflowId + '-' + stepCode, workflowId, taskId, stepCode, stepTypeCode,
    stepName: stepCode, sequenceNo: 1, description: 'Giữ cấu hình gốc', enabled: true,
    paramsJson: method ? { method, purpose } : {}, inputMappingJson: {},
    timeoutSec, maxAttempts: 1, retryDelaySec: 0, retryCodesJson: [], maxVisits: 1, auditLevel: 'FULL',
  });
  const sender = step('AUTH_SENDER', 'AUTHENTICATE', 'QR_CODE', 'DELIVERY_SENDER', 120);
  const receiver = step('AUTH_RECEIVER', 'AUTHENTICATE', kind === 'important' ? 'FACE_VERIFICATION' : 'QR_CODE', 'DELIVERY_RECEIVER', 120);
  const prepare = step('PREPARE_SOS', 'DATA_SERVICE', null, null, 15);
  const move = step('MOVE_SOS', 'MOVE', null, null, 180);
  const sos = step('AUTH_SOS', 'AUTHENTICATE', 'QR_CODE', 'DELIVERY_SOS', 300);
  return {
    workflow: {
      workflowId, workflowCode, versionNo, workflowName: kind === 'important' ? 'Giao hàng khuôn mặt' : 'Giao hàng QR',
      serviceType: 'DELIVERY', schemaVersion: 3, status: 'PUBLISHED', acceptsNewJobs: true,
      inputUiJson: { deliverySosHandover: withSos }, inputSchemaJson: {},
    },
    tasks: [{ taskId }], steps: withSos ? [sender, receiver, prepare, move, sos] : [sender, receiver],
    transitions: withSos ? [{ fromStepId: receiver.stepId, toStepId: prepare.stepId, outcome: 'TIMEOUT', defaultTransition: true }] : [],
  };
}

const published = new Map([
  [oldId, fixture(oldId, 'standard', { withSos: false, versionNo: 9, workflowCode: 'WF_LEGACY_QR_DELIVERY' })],
  [standardId, fixture(standardId, 'standard')],
  [importantId, fixture(importantId, 'important')],
]);
const drafts = new Map(), writes = [], errors = [];
let nextId = 0, failValidate = false, losePublish = false, schedule, role = 'ADMIN';
page.on('pageerror', error => errors.push(error.message));
await context.addInitScript(() => {
  if (!localStorage.getItem('mediassist-rover.session')) {
    localStorage.setItem('mediassist-rover.session', JSON.stringify({
      account: { role: 'ADMIN', username: 'admin', accountId: 'delivery-timeout-test' },
      tokens: { accessToken: 'delivery-timeout-fixture' },
    }));
  }
});
await context.route('**/api/v1/**', async route => {
  const request = route.request();
  const path = new URL(request.url()).pathname;
  const method = request.method();
  const json = (data, status = 200) => route.fulfill({ json: data, status });
  const body = method === 'GET' ? null : request.postDataJSON();
  if (method !== 'GET') writes.push({ path, method, body });
  if (path === '/api/v1/auth/me') return json({ accountId: 'delivery-timeout-test', role });
  if (path === '/api/v1/workflows/published') return json(paged([...published.values()].map(item => item.workflow)));
  if (path.startsWith('/api/v1/workflows/published/')) {
    const detail = published.get(path.split('/').at(-1));
    return detail ? json(detail) : json({ message: 'Không tìm thấy workflow' }, 404);
  }
  const entry = path.match(/^\/api\/v1\/admin\/workflows\/([^/]+)(?:\/([^/]+)(?:\/([^/]+))?)?$/);
  if (entry) {
    const [, id, action, stepId] = entry;
    if (action === 'clone') {
      const source = published.get(id);
      const draftId = 'draft-' + ++nextId;
      const draft = fixture(draftId, id === importantId ? 'important' : 'standard', {
        versionNo: source.workflow.versionNo + 1, workflowCode: source.workflow.workflowCode,
      });
      for (const step of draft.steps) step.timeoutSec = source.steps.find(value => value.stepCode === step.stepCode).timeoutSec;
      Object.assign(draft.workflow, { status: 'DRAFT', acceptsNewJobs: false });
      drafts.set(draftId, draft);
      return json(draft, 201);
    }
    const draft = drafts.get(id);
    if (!draft) return json({ message: 'Không tìm thấy bản nháp' }, 404);
    if (action === 'steps') {
      const step = draft.steps.find(item => item.stepId === stepId);
      if (!step || body.taskId !== step.taskId) return json({ message: 'Sai bước hoặc tác vụ của bản nháp' }, 422);
      Object.assign(step, body);
      draft.workflow.status = 'DRAFT';
      return json(step);
    }
    if (action === 'validate') {
      if (failValidate) {
        failValidate = false;
        return json({ message: 'Tạm thời chưa kiểm tra được bản nháp' }, 503);
      }
      draft.workflow.status = 'VALIDATED';
      return json({ workflowId: id, status: draft.workflow.status });
    }
    if (action === 'publish') {
      assert.equal(draft.workflow.status, 'VALIDATED');
      Object.assign(draft.workflow, { status: 'PUBLISHED', acceptsNewJobs: true });
      published.set(id, draft);
      if (losePublish) {
        losePublish = false;
        return route.abort('failed');
      }
      return json(draft.workflow);
    }
    return json(draft);
  }
  if (path === '/api/v1/schedules' && method === 'POST') {
    schedule = { ...body, scheduleId: 'schedule-1', status: 'PAUSED' };
    return json(schedule, 201);
  }
  if (path === '/api/v1/schedules/schedule-1/activate') {
    schedule.status = 'ACTIVE';
    return json(schedule);
  }
  if (path === '/api/v1/schedules/schedule-1') return json(schedule);
  return json(paged([]));
});

try {
  await page.goto(base + '/admin/delivery-timeouts');
  const editor = page.locator('.dt-page');
  const receiver = editor.getByLabel('Xác thực người nhận');
  const sos = editor.getByLabel('Xác thực tại SOS');
  const review = editor.getByRole('button', { name: 'Xem thay đổi' });
  await expect(page.getByRole('button', { name: 'Thời gian giao hàng', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(receiver).toHaveValue('120');
  await expect(sos).toHaveValue('300');

  await editor.getByRole('button', { name: 'Giảm 1 giây chờ người nhận' }).click();
  await expect(receiver).toHaveValue('119');
  await expect(editor.locator('.dt-preview')).toContainText('1 phút 59 giây');
  await editor.getByRole('button', { name: 'Tăng 1 giây chờ người nhận' }).click();
  await expect(receiver).toHaveValue('120');
  await expect(review).toBeDisabled();

  await receiver.fill('0');
  await expect(review).toBeDisabled();
  await receiver.fill('90');
  await editor.getByRole('button', { name: 'Giao hàng quan trọng' }).click();
  await expect(receiver).toHaveValue('120');
  await expect(editor.getByText('Mỗi phiên quét khuôn mặt tối đa 120 giây.')).toBeVisible();
  await receiver.fill('110');
  await editor.getByRole('button', { name: 'Đặt lại', exact: true }).click();
  await expect(receiver).toHaveValue('120');
  await expect(review).toBeDisabled();
  assert.equal(writes.length, 0);
  await editor.getByRole('button', { name: 'Giao hàng thường' }).click();
  await expect(receiver).toHaveValue('90');
  await sos.fill('240');
  await review.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('120 giây → 90 giây');
  await expect(dialog).toContainText('300 giây → 240 giây');
  assert.equal(writes.length, 0);

  failValidate = true;
  await dialog.getByRole('button', { name: 'Áp dụng cho nhiệm vụ mới' }).click();
  await expect(page.locator('.mar-toast').filter({ hasText: 'Tạm thời chưa kiểm tra được bản nháp' })).toBeVisible();
  await expect(dialog.locator('.dt-modal-note.dt-error')).toHaveText('Tạm thời chưa kiểm tra được bản nháp');
  assert.deepEqual(writes.map(write => write.path), [
    '/api/v1/admin/workflows/' + standardId + '/clone',
    '/api/v1/admin/workflows/draft-1/steps/draft-1-AUTH_RECEIVER',
    '/api/v1/admin/workflows/draft-1/steps/draft-1-AUTH_SOS',
    '/api/v1/admin/workflows/draft-1/validate',
  ]);
  const receiverStep = published.get(standardId).steps.find(item => item.stepCode === 'AUTH_RECEIVER');
  const { stepId, workflowId, ...fields } = receiverStep;
  assert.deepEqual(writes[1].body, { ...fields, taskId: 'draft-1-task', timeoutSec: 90 });

  await page.reload();
  await expect(receiver).toHaveValue('90');
  await expect(sos).toHaveValue('240');
  await review.click();
  losePublish = true;
  await dialog.getByRole('button', { name: 'Áp dụng cho nhiệm vụ mới' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.mar-toast').filter({ hasText: 'Đã áp dụng phiên bản 2 cho nhiệm vụ mới.' }).filter({ hasText: await editor.getByRole('button', { pressed: true }).innerText() })).toBeVisible();
  assert.equal(writes.filter(write => write.path.endsWith('/clone')).length, 1);
  assert.equal(writes.filter(write => write.path.includes('/steps/')).length, 2);
  assert.equal(writes.filter(write => write.path.endsWith('/publish')).length, 1);
  assert.equal(published.get(standardId).steps.find(item => item.stepCode === 'AUTH_RECEIVER').timeoutSec, 120);
  assert.equal(published.get('draft-1').steps.find(item => item.stepCode === 'AUTH_SENDER').timeoutSec, 120);
  assert.equal(published.get('draft-1').steps.find(item => item.stepCode === 'MOVE_SOS').timeoutSec, 180);

  await editor.getByRole('button', { name: 'Giao hàng quan trọng' }).click();
  await receiver.fill('110');
  await review.click();
  await dialog.getByRole('button', { name: 'Áp dụng cho nhiệm vụ mới' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator('.mar-toast').filter({ hasText: 'Đã áp dụng phiên bản 2 cho nhiệm vụ mới.' }).filter({ hasText: await editor.getByRole('button', { pressed: true }).innerText() })).toBeVisible();
  assert.ok(writes.some(write => write.path === '/api/v1/admin/workflows/' + importantId + '/clone'));
  const faceReceiver = published.get('draft-2').steps.find(item => item.stepCode === 'AUTH_RECEIVER');
  assert.equal(faceReceiver.paramsJson.method, 'FACE_VERIFICATION');
  assert.equal(faceReceiver.timeoutSec, 110);
  await editor.getByRole('button', { name: 'Giao hàng thường' }).click();

  await page.setViewportSize({ width: 360, height: 820 });
  await expect(editor.getByRole('link', { name: 'Mở điều phối' })).toHaveAttribute('href', '/admin/workflow-dispatch?workflowId=draft-1');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(base + '/admin/workflow-dispatch?workflowId=' + oldId);
  await page.waitForURL('**/admin/workflow-dispatch?workflowId=draft-1');
  const newVersion = fixture('new-from-another-admin', 'standard', { versionNo: 3 });
  await page.getByRole('button', { name: 'Xem lại & điều phối →' }).click();
  published.set(newVersion.workflow.workflowId, newVersion);
  await page.getByRole('button', { name: 'Xác nhận điều phối', exact: true }).click();
  await page.waitForURL('**/admin/workflow-dispatch?workflowId=new-from-another-admin');
  await expect(page.getByRole('alert').filter({ hasText: 'Quy trình giao hàng đã có phiên bản mới' })).toBeVisible();
  assert.equal(writes.some(write => write.path === '/api/v1/schedules'), false);
  await page.getByRole('button', { name: 'Xem lại & điều phối →' }).click();
  await page.getByRole('button', { name: 'Xác nhận điều phối', exact: true }).click();
  await expect.poll(() => schedule?.status).toBe('ACTIVE');
  assert.equal(schedule.workflowId, 'new-from-another-admin');

  role = 'STAFF';
  await page.evaluate(() => {
    const key = 'mediassist-rover.session';
    const session = JSON.parse(localStorage.getItem(key));
    session.account.role = 'STAFF';
    localStorage.setItem(key, JSON.stringify(session));
  });
  await page.goto(base + '/admin/delivery-timeouts');
  await page.waitForURL('**/admin/live-operations');
  await expect(page.getByRole('button', { name: 'Thời gian giao hàng', exact: true })).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log('PASS delivery timeouts: admin access, both delivery types, validate and publish recovery, and dispatch on the latest version.');
} finally {
  await browser.close();
}
