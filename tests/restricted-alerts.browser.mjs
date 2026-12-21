import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = process.env.TEST_BASE_URL || 'http://localhost:5173';
const type = 'PATROL_RESTRICTED_INTRUSION';
const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const stamp = '2026-10-05T04:27:00Z';
const admin = { accountId: id(1), username: 'admin', role: 'ADMIN' };
const staff = { accountId: id(2), username: 'staff', role: 'STAFF' };

function restrictedAlert(n, message, recipient) {
  return {
    alertId: id(n), notificationType: type, severity: 'WARNING', status: 'OPEN', rowVersion: 1,
    message, createdAt: stamp, requireAck: true, ackPolicy: 'ANY', zoneId: id(80 + n),
    recipients: recipient ? [{ accountId: recipient, channel: 'WEB', deliveryStatus: 'DELIVERED' }] : [],
    dataJson: {
      zone_id: id(80 + n), zone_name: `Khu kiểm soát ${n}`, robot_id: id(90 + n), map_id: id(99),
      detection_event_id: id(100 + n), detected_at: stamp, camera_review_mode: 'MONITOR', staff_review_required: true,
      routing_status: recipient ? 'ASSIGNED' : 'NO_ACTIVE_SHIFT',
    },
  };
}

const unassigned = restrictedAlert(10, 'Lối vào phòng thuốc', null);
const assigned = restrictedAlert(11, 'Hành lang phòng xét nghiệm', staff.accountId);
const other = restrictedAlert(12, 'Kho dụng cụ vô trùng', id(3));
const unrelated = { ...restrictedAlert(13, 'Robot cần sạc', null), notificationType: 'LOW_BATTERY', dataJson: {} };
const generic = { ...restrictedAlert(14, 'Thông báo quy trình', null), dataJson: {} };
const earlierReviews = Array.from({ length: 21 }, (_, i) => ({
  ...restrictedAlert(30 + i, `Kiểm tra ca trước số ${i + 1}`, staff.accountId), status: 'RESOLVED',
}));
const alerts = [unassigned, assigned, other, unrelated, generic, ...earlierReviews];
const output = '.workstation-build/restricted-alerts';
const reads = [], writes = [], unexpected = [], errors = [];
let failOverview = false;
let failRestrictedCount = false;
const browser = await chromium.launch({
  headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
});

async function openAs(account) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(user => {
    localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: user, tokens: { accessToken: 'fixture' } }));
  }, account);
  const inScope = row => account.role === 'ADMIN' || row.recipients.some(recipient => recipient.accountId === account.accountId);
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (!path.startsWith('/api/')) return url.origin === new URL(base).origin ? route.continue() : route.abort();
    const reply = (json, status = 200) => route.fulfill({ json, status });
    const query = Object.fromEntries(url.searchParams);
    const paged = rows => {
      const pageIndex = Number(query.page || 0), size = Number(query.size || 20);
      return reply({ content: rows.slice(pageIndex * size, (pageIndex + 1) * size), number: pageIndex, size,
        totalElements: rows.length, totalPages: Math.ceil(rows.length / size), last: (pageIndex + 1) * size >= rows.length });
    };
    const match = path.match(/^\/api\/v1\/alerts\/([^/]+)(?:\/([^/]+))?$/);
    const alert = match && alerts.find(row => row.alertId === match[1]);
    if (request.method() === 'GET') {
      reads.push({ role: account.role, path, query });
      if (path === '/api/v1/auth/me') return reply(account);
      if (path === '/api/v1/alerts') {
        if (failRestrictedCount && query.status === 'OPEN' && query.size === '100') return reply({ message: 'Bộ đếm tạm gián đoạn' }, 503);
        return paged(alerts.filter(row => inScope(row) &&
          (!query.type || query.type === row.notificationType) && (!query.status || query.status === row.status) &&
          (!query.severity || query.severity === row.severity)));
      }
      if (alert && !match[2]) return inScope(alert) ? reply(alert) : reply({ message: 'Cảnh báo ngoài phạm vi phụ trách' }, 403);
      if (path === '/api/v1/admin/reports/overview' && account.role === 'ADMIN') return failOverview
        ? reply({ message: 'Báo cáo tạm gián đoạn' }, 503)
        : reply({ succeededJobs: 50, jobCompletionRatePercent: 92, openAlerts: 37, activeEmergencyIncidents: 1 });
      if (account.role === 'ADMIN' && ['/api/v1/emergency-incidents', '/api/v1/admin/staff', '/api/v1/maps', '/api/v1/floors', '/api/v1/endpoints'].includes(path)) return paged([]);
      if (path === '/api/v1/staff/notifications/events' && account.role === 'STAFF') return reply({ message: 'SSE tạm gián đoạn' }, 503);
      if (['/api/v1/jobs', '/api/v1/robots'].includes(path)) return paged([]);
    } else if (request.method() === 'POST' && alert && inScope(alert)) {
      const action = match[2], body = request.postDataJSON();
      writes.push({ role: account.role, path, body });
      if (action === 'acknowledge' && alert.status === 'OPEN') alert.status = 'ACKNOWLEDGED';
      else if (action === 'resolve' && alert.status === 'ACKNOWLEDGED') alert.status = 'RESOLVED';
      else if (action === 'false-alarm' && ['OPEN', 'ACKNOWLEDGED'].includes(alert.status) && body?.reason?.trim().length >= 5) {
        alert.status = 'RESOLVED';
        alert.dataJson = { ...alert.dataJson, review_reason: body.reason, review_outcome: 'FALSE_ALARM', reviewed_by: account.accountId };
      } else return reply({ message: 'Thao tác không hợp lệ' }, 409);
      alert.rowVersion++;
      return reply(alert);
    }
    unexpected.push(`${request.method()} ${path}`);
    return reply({ message: 'Unexpected fixture request' }, 500);
  });
  return page;
}

const list = page => page.getByRole('region', { name: 'Danh sách cảnh báo' });
const detail = page => page.getByRole('region', { name: 'Chi tiết cảnh báo' });
const card = page => page.getByRole('link', { name: /Cảnh báo vùng cấm đang mở/i });
const choose = (page, alert) => list(page).getByRole('button', { name: new RegExp(alert.dataJson.zone_name) }).click();
const tab = (page, label) => page.getByRole('navigation', { name: 'Trạng thái cảnh báo' }).getByRole('button', { name: label, exact: true }).click();
const confirm = async page => {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await expect(dialog).toHaveCount(0);
};
const openAlertsQuery = { status: 'OPEN', page: '0', size: '100' };
const root = '/api/v1/alerts';

try {
  await mkdir(output, { recursive: true });
  const page = await openAs(admin);
  failRestrictedCount = true;
  await page.goto(`${base}/admin`);
  await expect(card(page)).toContainText('Chưa tải được số lượng');
  failRestrictedCount = false;
  failOverview = true;
  await page.reload();
  await expect(card(page)).toContainText('3');
  await expect(page.getByRole('alert')).toContainText('Báo cáo tạm gián đoạn');
  const countQuery = reads.find(row => row.path === root && row.query.status === 'OPEN')?.query;
  assert.deepEqual(countQuery, openAlertsQuery, 'The badge uses all OPEN pages independently of general dashboard data');
  failOverview = false;
  await page.reload();
  await expect(card(page)).toContainText('3');
  await page.screenshot({ path: `${output}/dashboard.png` });
  const queuePath = `/admin/emergency-center?type=${type}&status=OPEN`;
  await expect(card(page)).toHaveAttribute('href', queuePath);
  const menu = name => page.locator('.mediassist-sidebar nav').getByRole('button', { name, exact: true });
  await expect(menu('Vận hành')).toHaveAccessibleDescription('3 sự cố khẩn cấp chưa đọc');
  await expect(menu('Giám sát')).toHaveAccessibleDescription('2 thông báo chưa đọc');
  await page.locator('#overview-history').getByRole('button', { name: 'Cảnh báo' }).click();
  const recent = page.locator('#overview-history');
  await expect(recent.getByRole('link', { name: assigned.message })).toHaveAttribute('href', `${queuePath}&alertId=${assigned.alertId}`);
  await expect(recent.getByRole('link', { name: generic.message })).toHaveCount(0);
  await page.getByRole('button', { name: 'Thông báo', exact: true }).click();
  const preview = page.getByRole('region', { name: 'Thông báo gần đây' });
  await preview.getByRole('button').filter({ hasText: assigned.message }).click();
  await expect(preview.getByRole('link', { name: 'Mở sự cố' })).toHaveAttribute('href', `${queuePath}&alertId=${assigned.alertId}`);
  await expect(menu('Vận hành')).toHaveAccessibleDescription('2 sự cố khẩn cấp chưa đọc');
  await expect(card(page)).toContainText('3');
  await preview.getByRole('button', { name: 'Đóng thông báo' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await card(page).click();
  await expect(page).toHaveURL(base + queuePath);
  await expect(page.locator('.ec-source-tabs').getByRole('button', { name: 'Vùng cấm' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.ec-incident')).toHaveCount(3);
  await expect(page.locator('.ec-list-panel')).toContainText(assigned.dataJson.zone_name);

  // Legacy monitoring links and actions remain usable for both roles.
  await page.goto(`${base}/admin/alerts?type=${type}&status=OPEN`);
  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(list(page).locator('.mw-alert-row')).toHaveCount(4);
  await expect(list(page)).not.toContainText(unrelated.message);
  await choose(page, unassigned);
  await expect(detail(page)).toContainText(unassigned.dataJson.zone_name);
  await page.screenshot({ path: `${output}/alert-details.png` });
  await detail(page).getByRole('button', { name: 'Tiếp nhận', exact: true }).click();
  await confirm(page);
  await expect(list(page)).not.toContainText(unassigned.dataJson.zone_name);
  await tab(page, 'Đã tiếp nhận');
  await choose(page, unassigned);
  assert.ok(reads.some(row => row.path === root && row.query.status === 'ACKNOWLEDGED' && row.query.type === type));
  await detail(page).getByRole('button', { name: 'Xử lý xong', exact: true }).click();
  await confirm(page);
  assert.equal(unassigned.status, 'RESOLVED');
  await page.close();

  const operator = await openAs(staff);
  await operator.goto(`${base}/admin`);
  await expect(operator.getByRole('region', { name: 'Tổng quan vận hành' })).toBeVisible();
  await expect(card(operator)).toHaveCount(0);
  await operator.goto(`${base}/admin/alerts`);
  await operator.getByRole('button', { name: 'Vùng cấm', exact: true }).click();
  await expect(list(operator).locator('.mw-alert-row')).toHaveCount(1);
  await expect(list(operator)).toContainText(assigned.dataJson.zone_name);
  await expect(list(operator)).not.toContainText(other.dataJson.zone_name);
  await choose(operator, assigned);
  await detail(operator).getByRole('button', { name: 'Báo nhầm', exact: true }).click();
  const dialog = operator.getByRole('dialog'), reason = dialog.getByLabel('Lý do báo nhầm');
  const submit = dialog.getByRole('button', { name: 'Xác nhận', exact: true });
  await dialog.getByRole('checkbox').check();
  await reason.fill('  ab  ');
  if (await submit.isEnabled()) await submit.click();
  await expect(dialog).toBeVisible();
  assert.equal(writes.length, 2, 'A short explanation never submits a false alarm');
  const explanation = 'Nhân viên có thẻ đang kiểm kê theo lịch.';
  await reason.fill(`  ${explanation}  `);
  await submit.click();
  await expect(dialog).toHaveCount(0);
  assert.deepEqual(writes, [
    { role: 'ADMIN', path: `${root}/${unassigned.alertId}/acknowledge`, body: null },
    { role: 'ADMIN', path: `${root}/${unassigned.alertId}/resolve`, body: null },
    { role: 'STAFF', path: `${root}/${assigned.alertId}/false-alarm`, body: { reason: explanation } },
  ]);
  await operator.goto(`${base}/admin/alerts?type=${type}&status=RESOLVED&alertId=${assigned.alertId}`);
  await expect(detail(operator)).toContainText('Kết quả rà soát');
  await expect(detail(operator)).toContainText(explanation);
  const previous = earlierReviews.at(-1);
  await operator.goto(`${base}/admin/alerts?type=${type}&status=ALL&alertId=${previous.alertId}`);
  await expect(detail(operator)).toContainText(previous.message);
  await expect(list(operator)).not.toContainText(previous.dataJson.zone_name);
  assert.ok(reads.some(row => row.role === 'STAFF' && row.path === `${root}/${previous.alertId}`));
  await operator.goto(`${base}/admin/alerts?type=${type}&status=ALL&alertId=${other.alertId}`);
  await expect(detail(operator).getByRole('alert')).toBeVisible();
  await expect(detail(operator)).not.toContainText(other.message);
  await expect(detail(operator).getByRole('button', { name: /Tiếp nhận|Xử lý xong|Báo nhầm/ })).toHaveCount(0);
  assert.ok(!reads.some(row => row.role === 'STAFF' && (row.path.startsWith('/api/v1/admin/') || row.query.type === type && row.query.size === '1')));
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log('PASS restricted alert dashboard count, filters, administrator acknowledgement and resolution, staff reasoned false alarm and scoped detail.');
} finally { await browser.close(); }
