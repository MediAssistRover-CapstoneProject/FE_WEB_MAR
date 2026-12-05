import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5199';
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const id = number => `${String(number).padStart(8, '0')}-1111-4111-8111-111111111111`;
const admin = { role: 'ADMIN', accountId: id(1), username: 'admin' };
const session = account => ({ account, tokens: { accessToken: 'fixture' } });
await context.addInitScript(session => {
  if (!localStorage.getItem('mediassist-rover.session')) localStorage.setItem('mediassist-rover.session', JSON.stringify(session));
}, session(admin));

const incidents = [], alerts = [], badgeRequests = [], historyRequests = [], writes = [];
const makeIncident = (number, incidentType, status = 'OPEN') => ({
  incidentId: id(number), incidentType, status, severity: 'CRITICAL', rowVersion: 1,
  occurredAt: new Date(Date.now() + number * 1000).toISOString(), description: `Sự cố kiểm thử ${number}`,
});
const makeAlert = (number, properties = {}) => ({
  alertId: id(number), notificationType: 'WORKFLOW_NOTICE', status: 'OPEN', severity: 'INFO',
  message: `Thông báo kiểm thử ${number}`, createdAt: new Date().toISOString(), ...properties,
});
let failedIncident = null;
let failAlerts = false;
let failHistoryPage = false;
await context.route('**/api/v1/**', route => {
  const request = route.request();
  const { pathname, searchParams } = new URL(request.url());
  const reply = (json, status = 200) => route.fulfill({ json, status });
  if (request.method() !== 'GET') {
    writes.push(pathname);
    return reply({}, 405);
  }
  const status = searchParams.get('status');
  const size = Number(searchParams.get('size') || 20);
  const page = Number(searchParams.get('page') || 0);
  function list(source) {
    const to = searchParams.get('to');
    const time = row => Date.parse(row.occurredAt || row.createdAt);
    const rows = source.filter(row => (!status || row.status === status) && (!to || time(row) < Date.parse(to)))
      .sort((a, b) => time(b) - time(a));
    return reply({ content: rows.slice(page * size, (page + 1) * size), totalElements: rows.length, totalPages: Math.ceil(rows.length / size) });
  }
  if (pathname === '/api/v1/alerts' || pathname === '/api/v1/emergency-incidents') {
    if (size === 100 && status === 'OPEN') badgeRequests.push(pathname);
    if (size === 40 && !status) {
      historyRequests.push({ pathname, page, to: searchParams.get('to') });
      if (pathname.endsWith('/alerts') && page === 1 && failHistoryPage) return reply({ message: 'Lịch sử tạm gián đoạn' }, 503);
    }
    if (pathname.endsWith('/alerts') && failAlerts) return reply({ message: 'Máy chủ tạm gián đoạn' }, 503);
    return list(pathname.endsWith('/alerts') ? alerts : incidents);
  }
  const incident = incidents.find(row => pathname === `/api/v1/emergency-incidents/${row.incidentId}`);
  if (incident) return incident.incidentId === failedIncident ? reply({ message: 'Chi tiết tạm gián đoạn' }, 503) : reply(incident);
  const alert = alerts.find(row => pathname === `/api/v1/alerts/${row.alertId}`);
  if (alert) return reply(alert);
  return list([]);
});

const menu = (page, name) => page.locator('.mediassist-sidebar nav').getByRole('button', { name, exact: true });
const notificationLink = scope => scope.getByRole('link', { name: 'Xem tất cả thông báo', exact: true });
const badge = control => control.locator('.admin-notification-badge');

try {
  const page = await context.newPage();
  await page.clock.install();
  await page.goto(`${base}/admin`);
  const operations = menu(page, 'Vận hành');
  const monitoring = menu(page, 'Giám sát');
  const emergency = menu(page, 'Trung tâm khẩn cấp');
  const notices = menu(page, 'Cảnh báo');
  const fullListLink = notificationLink(page.locator('.topbar'));
  await expect(operations).toBeVisible();
  await expect(fullListLink).toBeVisible();
  await expect(notificationLink(page.locator('.mediassist-sidebar'))).toHaveCount(0);
  await expect.poll(() => new Set(badgeRequests).size).toBe(2);
  await expect(badge(fullListLink)).toHaveCount(0);
  await expect(badge(operations)).toHaveCount(0);
  await expect(badge(monitoring)).toHaveCount(0);

  const fall = makeIncident(22, 'AI_SUSPECTED_FALL');
  const sos = makeIncident(21, 'SOS');
  const alert = makeAlert(31);
  const closed = makeAlert(33, { status: 'CLOSED', createdAt: new Date(Date.parse(fall.occurredAt) - 250).toISOString() });
  incidents.push(fall, sos, makeIncident(20, 'SOS', 'CLOSED'));
  alerts.push(alert, makeAlert(32, { notificationType: 'SOS', incidentId: sos.incidentId, createdAt: sos.occurredAt }), closed);
  await page.clock.runFor(11000);
  await expect(badge(fullListLink)).toHaveText('3');
  await expect(badge(operations)).toHaveText('2');
  await expect(badge(monitoring)).toHaveText('1');
  await expect(operations).toHaveAccessibleDescription('2 sự cố khẩn cấp chưa đọc');
  await operations.click();
  await expect(badge(operations)).toHaveCount(0);
  await expect(badge(emergency)).toHaveText('2');
  await expect(badge(emergency)).toHaveCSS('background-color', 'rgb(200, 30, 43)');
  await mkdir('.workstation-build', { recursive: true });
  await page.locator('.mediassist-sidebar').screenshot({ path: '.workstation-build/admin-notifications-desktop.png' });

  // A broken list poll keeps the last successful alert count.
  failAlerts = true;
  const failedPoll = page.waitForResponse(response => response.url().includes('/api/v1/alerts?') && response.status() === 503);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await failedPoll;
  await expect(badge(monitoring)).toHaveText('1');
  failAlerts = false;

  failedIncident = fall.incidentId;
  await emergency.click();
  await expect(page).toHaveURL(`${base}/admin/emergency-center?incidentId=${fall.incidentId}`);
  const detail = page.locator('.ec-detail');
  await expect(detail).toContainText('Chi tiết tạm gián đoạn');
  await expect(badge(emergency)).toHaveText('2');
  failedIncident = null;
  await detail.getByRole('button', { name: 'Thử lại' }).click();
  await expect(detail).toContainText(fall.description);
  await expect(badge(emergency)).toHaveText('1');

  const secondTab = await context.newPage();
  await secondTab.goto(`${base}/workflow`);
  const workflowLink = notificationLink(secondTab.locator('.wfd-page-header'));
  await expect(badge(workflowLink)).toHaveText('2');
  await expect(badge(menu(secondTab, 'Vận hành'))).toHaveText('1');
  await expect(badge(menu(secondTab, 'Giám sát'))).toHaveText('1');
  await page.bringToFront();
  await page.locator(`[data-incident-id="${sos.incidentId}"]`).click();
  await expect(detail).toContainText(sos.description);
  await expect(badge(emergency)).toHaveCount(0);
  await expect(badge(menu(secondTab, 'Vận hành'))).toHaveCount(0);
  await expect(badge(workflowLink)).toHaveText('1');

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileMenu = page.getByRole('button', { name: 'Mở menu', exact: true });
  await expect(mobileMenu).toHaveAttribute('aria-expanded', 'false');
  await expect(badge(mobileMenu)).toHaveCount(0);
  await expect(badge(fullListLink)).toBeVisible();
  await expect(badge(fullListLink)).toHaveText('1');
  await page.screenshot({ path: '.workstation-build/admin-notifications-mobile.png' });
  await mobileMenu.click();
  await monitoring.click();
  await expect(badge(notices)).toHaveText('1');
  await notices.click();
  await expect(page).toHaveURL(`${base}/admin/alerts?alertId=${alert.alertId}`);
  await expect(page.getByRole('region', { name: 'Chi tiết cảnh báo' })).toContainText(alert.message);
  await expect(badge(fullListLink)).toHaveCount(0);
  await page.reload();
  await expect(mobileMenu).toBeVisible();
  await mobileMenu.click();
  await expect(notices).toBeVisible();
  await expect(page.locator('.admin-notification-badge')).toHaveCount(0);

  const switchAccount = async account => {
    await page.evaluate(session => localStorage.setItem('mediassist-rover.session', JSON.stringify(session)), session(account));
    await page.goto(`${base}/admin`);
  };
  await page.goto(`${base}/admin`);
  await secondTab.evaluate(session => localStorage.setItem('mediassist-rover.session', JSON.stringify(session)), session({ ...admin, accountId: id(2) }));
  await expect(badge(fullListLink)).toHaveText('3');
  await secondTab.close();

  alerts.unshift(...Array.from({ length: 101 }, (_, index) => makeAlert(100 + index)));
  await page.clock.runFor(11000);
  await expect(badge(fullListLink)).toHaveText('99+');
  await expect(fullListLink).toHaveAccessibleDescription('2 sự cố khẩn cấp chưa đọc, 102 thông báo chưa đọc');

  await expect(mobileMenu).toHaveAttribute('aria-expanded', 'false');
  await fullListLink.press('Enter');
  await expect(page).toHaveURL(`${base}/admin/notifications`);
  const fullList = page.getByRole('region', { name: 'Danh sách thông báo', exact: true });
  const fullRows = fullList.locator('.notification-row');
  const showMore = fullList.getByRole('button', { name: 'Tải thêm', exact: true });
  const category = fullList.getByLabel('Loại thông báo', { exact: true });
  await expect(fullRows).toHaveCount(20);
  await expect(fullRows.first()).toContainText(fall.description);
  await expect(fullRows.nth(1)).toContainText(closed.message);
  await expect(fullList).not.toContainText('Thông báo kiểm thử 32');
  assert.deepEqual(new Set(historyRequests.map(read => `${read.pathname}:${read.page}`)),
    new Set(['/api/v1/alerts:0', '/api/v1/emergency-incidents:0']), 'the first view only fetches the first page from each source');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: '.workstation-build/admin-notification-history-mobile.png' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(fullListLink).toHaveAttribute('aria-current', 'page');
  await page.screenshot({ path: '.workstation-build/admin-notification-history-desktop.png' });

  await showMore.click();
  await expect(fullRows).toHaveCount(40);
  failHistoryPage = true;
  await showMore.click();
  const historyError = fullList.getByRole('alert');
  await expect(historyError).toContainText('Lịch sử tạm gián đoạn');
  await expect(fullRows).toHaveCount(40);
  failHistoryPage = false;
  await historyError.getByRole('button', { name: 'Thử lại', exact: true }).click();
  await expect(fullRows).toHaveCount(60);
  assert.ok(historyRequests.some(read => read.pathname === '/api/v1/alerts' && read.page === 1 && read.to));

  await category.selectOption('incident');
  await expect(fullRows).toHaveCount(3);
  await fullList.getByRole('button', { name: 'Chưa xem (2)', exact: true }).click();
  await expect(fullRows).toHaveCount(2);
  await fullRows.filter({ hasText: fall.description }).click();
  await expect(page).toHaveURL(`${base}/admin/emergency-center?incidentId=${fall.incidentId}`);
  await expect(detail).toContainText(fall.description);
  await page.goBack();
  await expect(category).toHaveValue('incident');
  await expect(fullRows).toHaveCount(1);
  await expect(fullRows.first()).toContainText(sos.description);

  await fullList.getByRole('button', { name: 'Tất cả', exact: true }).click();
  await category.selectOption('alert');
  await expect(fullRows).toHaveCount(20);
  await fullRows.filter({ hasText: closed.message }).click();
  await expect(page).toHaveURL(`${base}/admin/alerts?status=ALL&alertId=${closed.alertId}`);
  await expect(page.getByRole('region', { name: 'Chi tiết cảnh báo' })).toContainText(closed.message);

  await fullListLink.click();
  await category.selectOption('incident');
  await fullList.getByRole('button', { name: 'Chưa xem (1)', exact: true }).click();
  await expect(fullRows).toHaveCount(1);
  const markAll = fullList.getByRole('button', { name: 'Đánh dấu đã đọc tất cả', exact: true });
  const otherTab = await context.newPage();
  await otherTab.goto(`${base}/admin/notifications?view=unread`);
  const otherListLink = notificationLink(otherTab.locator('.topbar'));
  await expect(badge(otherListLink)).toHaveText('99+');
  await page.bringToFront();
  await markAll.click();
  await expect(fullList.getByText('Không có thông báo chưa xem', { exact: true })).toBeVisible();
  await expect(markAll).toBeDisabled();
  await expect(badge(fullListLink)).toHaveCount(0);
  await expect(badge(otherListLink)).toHaveCount(0);
  await otherTab.close();

  await page.reload();
  await expect(fullList.getByText('Không có thông báo chưa xem', { exact: true })).toBeVisible();
  await expect(badge(fullListLink)).toHaveCount(0);
  const newIncident = { ...makeIncident(45, 'SOS'), occurredAt: new Date(Date.parse(sos.occurredAt) - 60000).toISOString() };
  incidents.push(newIncident);
  await page.clock.runFor(6000);
  await expect(badge(fullListLink)).toHaveText('1');
  await expect(fullRows.first()).toContainText(newIncident.description);

  await switchAccount(admin);
  await expect(badge(fullListLink)).toHaveText('99+');
  await page.goto(`${base}/workstations`);
  const workstationLink = notificationLink(page.locator('.workflows-header'));
  await expect(badge(workstationLink)).toHaveText('99+');
  await workstationLink.click();
  await expect(page).toHaveURL(`${base}/admin/notifications`);

  const requestsBeforeStaff = badgeRequests.length;
  await page.setViewportSize({ width: 390, height: 844 });
  await switchAccount({ role: 'STAFF', accountId: id(3), username: 'staff' });
  await expect(mobileMenu).toBeVisible();
  await page.clock.runFor(11000);
  await expect(notificationLink(page)).toHaveCount(0);
  await page.goto(`${base}/admin/notifications`);
  await expect(page.getByText('Tài khoản này không có quyền xem mục giám sát này.')).toBeVisible();
  assert.equal(badgeRequests.length, requestsBeforeStaff, 'staff does not run the admin notification polls');
  assert.deepEqual(writes, [], 'reading notifications does not change incident or alert status');
  console.log('PASS: unread admin badges, history, filtering, loading more, opening details and marking all read across pages and tabs.');
} finally {
  await browser.close();
}
