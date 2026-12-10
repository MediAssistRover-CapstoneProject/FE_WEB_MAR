import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { deliveryDocument } from './fixtures/workflow-delivery-design.mjs';
import { toPayload } from '../src/features/workflows/designer/designerModel.js';

const base = process.env.WORKFLOW_TEST_URL || 'http://127.0.0.1:5186';
const payload = toPayload(deliveryDocument().doc);
const workflowId = '33333333-3333-4333-8333-333333333333';
function detail(body) {
  return {
    workflow: { ...body.workflow, workflowId, startStepId: 'id-' + body.graph.startStepCode, status: 'DRAFT' },
    tasks: body.graph.tasks.map(t => ({ ...t, taskId: 'task-' + t.taskCode })),
    steps: body.graph.steps.map(s => ({ ...s, stepId: 'id-' + s.stepCode, stepTypeCode: s.stepType, taskId: 'task-' + s.taskCode, enabled: true })),
    transitions: body.graph.transitions.map((e, i) => ({ ...e, transitionId: 'edge-' + i, fromStepId: 'id-' + e.fromStepCode, toStepId: e.toStepCode ? 'id-' + e.toStepCode : null })),
  };
}
let saved = detail(payload);
const writes = [], errors = [];
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on('pageerror', e => errors.push(e.message));
page.on('dialog', dialog => dialog.accept());
await page.addInitScript(() => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { role: 'ADMIN', accountId: 'qr-draft-test' }, tokens: { accessToken: 'mock' } })));
await page.route('**/*', route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname;
  if (!path.startsWith('/api/v1/')) return url.origin === base ? route.continue() : route.abort();
  const respond = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  if (request.method() !== 'GET') writes.push({ path, method: request.method(), body: request.postDataJSON() });
  if (path === '/api/v1/admin/workflows') return respond({ content: [saved.workflow], last: true, totalPages: 1 });
  if (path === `/api/v1/admin/workflows/${workflowId}` && request.method() === 'GET') return respond(saved);
  if (path === `/api/v1/admin/workflows/${workflowId}` && request.method() === 'PUT') { saved.workflow = { ...saved.workflow, ...request.postDataJSON(), status: 'DRAFT' }; return respond(saved.workflow); }
  if (path === `/api/v1/admin/workflows/${workflowId}/graph`) { saved = detail({ workflow: saved.workflow, graph: request.postDataJSON() }); return respond(saved); }
  if (path === `/api/v1/admin/workflows/${workflowId}/validate`) { saved.workflow.status = 'VALIDATED'; return respond({ status: 'VALIDATED', definitionHash: 'test-hash', warnings: [] }); }
  return respond({ content: [], last: true, totalPages: 1 });
});
try {
  await page.goto(`${base}/workflow?workflowId=${workflowId}`);
  await expect(page.locator('.wfd-node-top small', { hasText: 'CHECK_CONDITION' })).toHaveCount(8);
  assert.equal(writes.length, 0);
  await page.getByRole('button', { name: 'Mẫu giao hàng QR', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: 'Áp dụng mẫu giao hàng QR?', exact: true });
  await expect(confirmation.getByRole('button', { name: 'Hủy', exact: true })).toBeFocused();
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(page.locator('.wfd-node-top small', { hasText: 'CHECK_CONDITION' })).toHaveCount(8);
  await page.getByRole('button', { name: 'Mẫu giao hàng QR', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Áp dụng mẫu', exact: true }).click();
  await expect(page.locator('.wfd-node-top small').filter({ hasText: /^(MOVE|AUTHENTICATE|CONTROL_HARDWARE|INTERACT)$/ })).toHaveCount(10);
  await expect(page.locator('.wfd-node-top small', { hasText: 'CHECK_CONDITION' })).toHaveCount(0);
  await expect(page.locator('.wfd-node-top small', { hasText: 'HANDLE_PAYLOAD' })).toHaveCount(0);
  await expect(page.locator('.wfd-banner.warning')).toContainText('chưa sẵn sàng chạy');
  await expect(page.locator('.react-flow__edge')).toHaveCount(11);
  await expect(page.locator('.wfd-node.terminal')).toHaveCount(1);
  await expect(page.locator('.react-flow__handle.source[data-handleid="FAILURE"], .react-flow__handle.source[data-handleid="TIMEOUT"], .react-flow__handle.source[data-handleid="false"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Lưu lên máy chủ', exact: true }).click();
  await expect(page.locator('.mar-toast-success').filter({ hasText: 'Đã lưu quy trình lên máy chủ' })).toBeVisible();
  assert.equal(saved.steps.length, 10);
  assert.equal(saved.workflow.workflowId, workflowId);
  assert.equal(saved.workflow.inputUiJson.deliveryDraft.runtimeReady, false);
  assert.deepEqual(saved.steps.filter(s => s.stepType === 'AUTHENTICATE').map(s => s.paramsJson.method), ['QR_CODE', 'QR_CODE']);
  assert.deepEqual(saved.steps.filter(s => s.stepType === 'INTERACT').map(s => s.paramsJson.prompt_key), ['REQUEST_CLOSE_SENDER', 'REQUEST_CLOSE_RECEIVER']);
  assert.equal(saved.transitions.filter(t => t.outcome === 'FAILURE').length, 10);
  assert.equal(saved.transitions.filter(t => t.outcome === 'TIMEOUT').length, 10);
  assert.deepEqual(saved.transitions.filter(t => t.conditionJson).map(t => t.conditionJson.path), ['/result/confirmed', '/result/confirmed']);
  for (const auth of saved.steps.filter(s => s.stepType === 'AUTHENTICATE')) {
    const success = saved.transitions.filter(t => t.fromStepCode === auth.stepCode && t.outcome === 'SUCCESS');
    assert.equal(success.length, 1);
    assert.ok(success[0].toStepCode, 'QR success must lead only to UNLOCK');
    assert.equal(auth.timeoutSec, 120);
  }
  await expect(page.locator('.wfd-node-hint', { hasText: 'QR sai: quét lại trong thời hạn' })).toHaveCount(2);
  await expect(page.locator('.wfd-node-hint', { hasText: 'Chưa bấm: tiếp tục chờ' })).toHaveCount(2);
  await expect(page.locator('.wfd-node-ports', { hasText: 'Phản hồi sai' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Kiểm tra', exact: true }).click();
  await expect(page.locator('.mar-toast-warning').filter({ hasText: 'Đã kiểm tra cấu trúc' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Publish', exact: true })).toBeDisabled();
  await page.reload();
  await expect(page.locator('.wfd-node-top small').filter({ hasText: /^(MOVE|AUTHENTICATE|CONTROL_HARDWARE|INTERACT)$/ })).toHaveCount(10);
  await expect(page.locator('.wfd-banner.warning')).toContainText('chưa sẵn sàng chạy');
  await expect(page.locator('.react-flow__edge')).toHaveCount(11);
  await expect(page.locator('.wfd-node.terminal')).toHaveCount(1);
  // Also reopen the BE definition after removing the local editor copy.
  await page.getByRole('button', { name: '← Thư viện', exact: true }).click();
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('mediassist.workflow-designer.v1:')) localStorage.removeItem(key); });
  await page.goto(`${base}/workflow?workflowId=${workflowId}`);
  await expect(page.locator('.react-flow__edge')).toHaveCount(11);
  await expect(page.locator('.wfd-node.terminal')).toHaveCount(1);
  await expect(page.locator('.react-flow__handle.source[data-handleid="FAILURE"], .react-flow__handle.source[data-handleid="TIMEOUT"], .react-flow__handle.source[data-handleid="false"]')).toHaveCount(0);
  assert.ok(!writes.some(w => /publish|job-steps|\/jobs(?:\/|$)|qr-verifications/.test(w.path)));
  assert.deepEqual(errors, []);
  console.log('PASS: existing demo rebuilt, saved and restored as a guarded 10-step QR draft; no runtime calls.');
} finally { await browser.close(); }
