import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';

const base = process.env.TEST_BASE_URL || 'http://localhost:5173';
const windowsChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_EXECUTABLE_PATH || (existsSync(windowsChrome) ? windowsChrome : undefined),
});
const firstRobotId = '00000000-1111-4111-8111-000000000001';
const linkedRobotId = '00000000-2222-4222-8222-000000000002';
const missingRobotId = '00000000-3333-4333-8333-000000000003';
const robots = [
  { robotId: firstRobotId, robotCode: 'MAR-01', robotName: 'Robot ngoại tuyến', status: 'OFFLINE', batteryPercent: 40 },
  { robotId: linkedRobotId, robotCode: 'MAR-02', robotName: 'Robot khoa Nội', status: 'IDLE', batteryPercent: 65 },
];
const charger = { endpointId: 'c1', endpointCode: 'S01', endpointName: 'Trạm sạc phía Đông' };
const normal = {
  robotId: linkedRobotId, state: 'NORMAL', measuredPercent: 72, measuredFresh: true, dryRun: false,
  lowThreshold: 10, criticalThreshold: 5, rearmThreshold: 15, testMode: false,
};
const path = '/admin/robots?tab=battery';

async function fixture(role) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const calls = [], writes = [], errors = [];
  const mock = { robots, policy: { ...normal }, measuredPercent: 72, batteryError: 0, policyError: 0, timeoutOnReturn: false };
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(role => localStorage.setItem('mediassist-rover.session', JSON.stringify({
    account: { accountId: 'fixture', role }, tokens: { accessToken: 'fixture' },
  })), role);

  await page.route('**/api/v1/**', async route => {
    const request = route.request(), url = new URL(request.url()), pathname = url.pathname;
    const method = request.method();
    calls.push(pathname);
    if (method !== 'GET') {
      const body = request.postDataJSON();
      writes.push({ method, pathname, body });
      assert.equal(role, 'ADMIN');
      if (pathname === `/api/v1/robots/${linkedRobotId}/return-to-charger` && method === 'POST') {
        mock.policy = { ...mock.policy, state: 'RETURN_REQUESTED', chargerEndpointId: body.endpointId };
        // The robot backend accepted the request, but its response was lost.
        if (mock.timeoutOnReturn) return route.abort('timedout');
        return route.fulfill({ json: mock.policy });
      }
      assert.equal(pathname, `/api/v1/admin/robots/${linkedRobotId}/battery-policy/test`);
      if (method === 'DELETE') {
        mock.policy = { ...normal };
        return route.fulfill({ json: mock.policy });
      }
      assert.equal(method, 'POST');
      const result = {
        ...normal, requestedPercent: body.percent, wouldAlert: true, wouldReturn: true,
        dryRun: body.dryRun, blockedReason: body.dryRun ? 'MISSING_CHARGER' : null,
      };
      if (body.dryRun) return route.fulfill({ json: result });
      mock.policy = { ...result, testMode: true, testExpiresAt: new Date(Date.now() + 90000).toISOString() };
      return route.fulfill({ json: mock.policy });
    }

    if (pathname === '/api/v1/robots') return route.fulfill({ json: { content: mock.robots, last: true } });
    if (pathname === '/api/v1/alerts') {
      const type = url.searchParams.get('type');
      // Newer alerts for other robots and old rows without recipient metadata must stay out of this robot's panel.
      const entries = type === 'LOW_BATTERY' ? [
        ...Array.from({ length: 6 }, (_, i) => ({ robotId: firstRobotId, message: `Cảnh báo của MAR-01 số ${i + 1}` })),
        { message: 'Cảnh báo thiếu mã robot' },
        { robotId: linkedRobotId, message: `Cảnh báo pin của ${mock.robots.find(robot => robot.robotId === linkedRobotId).robotCode}` },
      ] : [];
      const all = entries.map(({ robotId, message }, i) => ({
        alertId: `alert-${i}`, notificationType: type, severity: 'WARNING', status: 'OPEN',
        message, createdAt: new Date(Date.now() - 60000 * (i + 1)).toISOString(), dataJson: robotId ? { robot_id: robotId } : {},
      }));
      const pageIndex = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('size') || 20);
      const content = all.slice(pageIndex * size, (pageIndex + 1) * size);
      return route.fulfill({ json: { content, page: pageIndex, size, totalElements: all.length, last: (pageIndex + 1) * size >= all.length } });
    }
    const robot = mock.robots.find(robot => pathname.split('/')[4] === robot.robotId);
    if (robot) {
      const online = robot.status !== 'OFFLINE';
      if (pathname.endsWith('/battery') && mock.batteryError)
        return route.fulfill({ status: mock.batteryError, json: { message: 'Telemetry unavailable' } });
      if (pathname.endsWith('/battery')) return route.fulfill({ json: {
        robotId: robot.robotId, batteryPercent: online ? mock.measuredPercent : null, voltageV: online ? 12.2 : null,
        fresh: online, ageSec: online ? 2 : 3600, estimateStatus: online ? 'ESTIMATED' : 'STALE',
        capturedAt: new Date(Date.now() - (online ? 2000 : 3600000)).toISOString(),
      } });
      if (pathname.endsWith('/battery-policy')) {
        if (mock.policyError) return route.fulfill({ status: mock.policyError, json: { message: mock.policyError === 404 ? 'API endpoint not found' : 'Unavailable' } });
        return route.fulfill({ json: robot.robotId === linkedRobotId ? mock.policy : { ...normal, robotId: robot.robotId, measuredPercent: null, measuredFresh: false } });
      }
      if (pathname.endsWith('/chargers')) return route.fulfill({ json: [charger] });
      return route.fulfill({ json: robot });
    }
    if (pathname === `/api/v1/robots/${missingRobotId}`) return route.fulfill({ status: 404, json: { message: 'Robot not found' } });
    return route.fulfill({ json: { content: [], totalElements: 0, last: true } });
  });
  return { page, calls, writes, errors, mock };
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const confirm = (page, name) => page.locator('dialog').getByRole('button', { name, exact: true }).click();

async function checkReadOnly(role) {
  const { page, calls, writes, errors, mock } = await fixture(role);
  await page.clock.install();
  mock.policyError = 404;
  await page.goto(base + path + '&robotId=' + linkedRobotId);
  await expect(page.getByLabel('Chọn robot', { exact: true })).toHaveValue(linkedRobotId);
  await expect(page.locator('.bp-percent')).toHaveText('72%');
  await expect(page.locator('.bp-state')).toHaveText('Chưa hỗ trợ trên máy chủ');
  await expect(page.getByText('12.2 V', { exact: true })).toBeVisible();
  await expect(page.getByText('Cảnh báo pin của MAR-02')).toBeVisible();
  await expect(page.getByText(/Cảnh báo của MAR-01|Cảnh báo thiếu mã robot/)).toHaveCount(0);
  const alertUrl = new URL(await page.locator('a[href*="/admin/alerts?"]').last().getAttribute('href'), base);
  assert.equal(alertUrl.searchParams.get('robotId'), linkedRobotId);
  assert.equal(alertUrl.searchParams.get('type'), 'BATTERY');
  assert.equal(alertUrl.searchParams.get('status'), 'OPEN');
  if (role === 'STAFF') {
    await expect(page.locator('.bp-test')).toHaveCount(0);
    await expect(button(page, 'Yêu cầu về sạc')).toHaveCount(0);
  } else {
    await page.locator('.bp-test summary').click();
    await expect(button(page, 'Xem trước')).toBeDisabled();
    await expect(button(page, 'Yêu cầu về sạc')).toBeDisabled();
  }
  const count = suffix => calls.filter(url => url.endsWith(suffix)).length;
  const policyReads = count('/battery-policy'), batteryReads = count('/battery');
  await page.clock.fastForward(11000);
  await expect.poll(() => count('/battery')).toBeGreaterThan(batteryReads);
  assert.equal(count('/battery-policy'), policyReads);
  mock.policyError = 0;
  await button(page, 'Tải lại').click();
  await expect.poll(() => count('/battery-policy')).toBeGreaterThan(policyReads);
  await expect(page.locator('.bp-state')).toHaveText('Bình thường');
  if (role === 'STAFF') {
    await expect(page.locator('.bp-test')).toHaveCount(0);
    await expect(button(page, 'Yêu cầu về sạc')).toHaveCount(0);
  }
  await page.getByLabel('Chọn robot', { exact: true }).selectOption(firstRobotId);
  await expect(page.locator('.bp-percent')).toHaveText('40%');
  await expect(page.getByText('Lần ghi nhận cuối · Robot ngoại tuyến')).toBeVisible();
  await expect(page.getByText('Cảnh báo của MAR-01 số 1', { exact: true })).toBeVisible();
  await expect(page.getByText(/Cảnh báo pin của MAR-02|Cảnh báo thiếu mã robot/)).toHaveCount(0);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkAdmin() {
  const { page, calls, writes, errors, mock } = await fixture('ADMIN');
  await page.goto(base + path + '&robotId=' + missingRobotId);
  await expect(page.getByText(/Robot trong liên kết không có/)).toBeVisible();
  await expect(page.getByLabel('Chọn robot', { exact: true })).toHaveValue('');
  await expect(button(page, 'Yêu cầu về sạc')).toHaveCount(0);
  assert.ok(calls.every(url => !url.startsWith('/api/v1/robots/') || url === `/api/v1/robots/${missingRobotId}`));
  await expect(page.getByText(/Cảnh báo pin của MAR-02|Cảnh báo của MAR-01/)).toHaveCount(0);
  assert.deepEqual(writes, []);

  await page.getByLabel('Chọn robot', { exact: true }).selectOption(linkedRobotId);
  await expect(page).toHaveURL(new RegExp('robotId=' + linkedRobotId));
  await expect(page.locator('.bp-percent')).toHaveText('72%');
  await expect(button(page, 'Yêu cầu về sạc')).toBeEnabled();
  await expect(page.locator('.bp-test summary')).toBeVisible();
  assert.equal(await page.locator('.bp-test').evaluate(details => details.open), false);
  await page.locator('.bp-test summary').click();
  await page.getByLabel('Mức pin thử (%)').fill('5');
  await page.getByLabel('Thời hạn (giây)').fill('90');
  await page.getByLabel('Điểm sạc thử nghiệm').selectOption('c1');
  await button(page, 'Xem trước').click();
  await expect(page.getByText('Dự kiến với mức pin thử 5%')).toBeVisible();
  await expect(page.locator('.bp-test-result')).toContainText('Chưa cấu hình điểm sạc');
  await expect(page.locator('.bp-percent')).toHaveText('72%');
  assert.deepEqual(writes[0].body, { percent: 5, ttlSec: 90, dryRun: true, endpointId: 'c1' });

  await button(page, 'Chạy thử trên robot').click();
  await confirm(page, 'Hủy');
  assert.equal(writes.length, 1);
  await button(page, 'Chạy thử trên robot').click();
  await confirm(page, 'Xác nhận');
  await expect(button(page, 'Kết thúc thử nghiệm')).toBeVisible();
  await expect(page.locator('.bp-test-active')).toContainText('5%');
  await expect(page.locator('.bp-percent')).toHaveText('72%');
  assert.deepEqual(writes[1].body, { percent: 5, ttlSec: 90, dryRun: false, endpointId: 'c1' });
  await button(page, 'Kết thúc thử nghiệm').click();
  await expect(button(page, 'Xem trước')).toBeVisible();
  await expect(page.locator('.bp-percent')).toHaveText('72%');
  assert.equal(writes[2].method, 'DELETE');

  await page.getByLabel('Chọn điểm sạc', { exact: true }).selectOption('c1');
  await button(page, 'Yêu cầu về sạc').click();
  await confirm(page, 'Hủy');
  assert.equal(writes.length, 3);
  mock.timeoutOnReturn = true;
  await button(page, 'Yêu cầu về sạc').click();
  await confirm(page, 'Xác nhận');
  await expect(page.locator('.mar-toast').filter({ hasText: 'Không xác nhận được yêu cầu về sạc' })).toBeVisible();
  await expect(page.locator('.bp-state')).toHaveText('Đã yêu cầu về sạc');
  await expect(page.locator('.bp-target')).toHaveText(charger.endpointName);
  await expect(button(page, 'Yêu cầu về sạc')).toBeDisabled();
  assert.deepEqual(writes[3], { method: 'POST', pathname: `/api/v1/robots/${linkedRobotId}/return-to-charger`, body: { endpointId: 'c1' } });
  mock.policyError = 500;
  await button(page, 'Tải lại').click();
  await expect(page.getByText(/Máy chủ trả HTTP 500/)).toBeVisible();
  await expect(page.locator('.bp-state')).toHaveText('Đã yêu cầu về sạc');
  await expect(page.locator('.bp-percent')).toHaveText('72%');
  await expect(button(page, 'Xem trước')).toBeDisabled();

  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No overflow at ${width}px`);
  }
  assert.equal(writes.length, 4);
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkReturnStates() {
  for (const offline of [false, true]) {
    const { page, writes, errors, mock } = await fixture('ADMIN');
    mock.robots = robots.map(robot => robot.robotId === linkedRobotId && offline
      ? { ...robot, robotName: 'string', robotCode: 'MAR-V1', status: 'OFFLINE', batteryPercent: 70 } : robot);
    mock.measuredPercent = offline ? null : 4;
    mock.policy = {
      ...normal, state: offline ? 'BLOCKED' : 'RETURNING', blockedReason: offline ? 'ROBOT_UNAVAILABLE' : null,
      measuredPercent: mock.measuredPercent, measuredFresh: !offline, foregroundBlocked: true,
      chargerEndpointId: charger.endpointId, eligibleChargers: [charger],
      lastEvaluatedAt: new Date().toISOString(), returnJobId: offline ? null : 'job-return-02',
    };
    await page.goto(base + path + '&robotId=' + linkedRobotId);
    await expect(page.locator('.bp-percent')).toHaveText(offline ? '70%' : '4%');
    await expect(page.locator('.bp-target')).toHaveText(charger.endpointName);
    await expect(page.locator('.bp-state')).toHaveText(offline ? 'Về sạc bị chặn' : 'Đang về điểm sạc');
    // An active return or an offline robot cannot start another manual return.
    await expect(page.getByRole('button', { name: 'Yêu cầu về sạc', exact: true, disabled: false })).toHaveCount(0);
    if (offline) {
      await expect(page.getByText('string', { exact: true })).toHaveCount(0);
      await expect(page.getByLabel('Chọn robot').locator('option:checked')).toContainText('MAR-V1');
      await expect(page.getByText(/Robot đang ngoại tuyến/i)).toBeVisible();
    }
    await page.locator('.bp-test summary').click();
    await expect(button(page, 'Xem trước')).toBeEnabled();
    await expect(button(page, 'Chạy thử trên robot')).toBeDisabled();
    await page.locator('.bp-test summary').click();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
      await expect(page.locator('.bp-target')).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `No overflow at ${width}px`);
    }
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    await page.close();
  }
}

async function checkMeasurementFallback() {
  const { page, writes, errors, mock } = await fixture('ADMIN');
  mock.measuredPercent = 38;
  mock.policy = { ...normal, measuredPercent: 38 };
  await page.goto(base + path + '&robotId=' + linkedRobotId);
  await expect(page.locator('.bp-percent')).toHaveText('38%');
  await expect(page.getByText('12.2 V', { exact: true })).toBeVisible();
  mock.batteryError = 503;
  mock.policy = { ...normal, measuredPercent: 0, measuredFresh: true };
  await button(page, 'Tải lại').click();
  // A fresh zero from battery-policy is a valid reading even when the sensor endpoint fails.
  await expect(page.locator('.bp-percent')).toHaveText('0%');
  await expect(page.getByText('12.2 V', { exact: true })).toHaveCount(0);
  mock.policyError = 500;
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/battery-policy') && response.status() === 500),
    button(page, 'Tải lại').click(),
  ]);
  await expect(page.getByText('Lần ghi nhận cuối', { exact: true })).toBeVisible();
  await expect(page.locator('.bp-percent')).toHaveText('0%');
  mock.batteryError = 0;
  await button(page, 'Tải lại').click();
  await expect(page.getByText('12.2 V', { exact: true })).toBeVisible();
  mock.batteryError = 503;
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/battery') && response.status() === 503),
    button(page, 'Tải lại').click(),
  ]);
  // Preserve the last sensor measurement when both endpoints are unavailable.
  await expect(page.getByText('Lần ghi nhận cuối', { exact: true })).toBeVisible();
  await expect(page.locator('.bp-percent')).toHaveText('38%');
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  await page.close();
}

try {
  await checkReadOnly('STAFF');
  await checkReadOnly('ADMIN');
  await checkReturnStates();
  await checkMeasurementFallback();
  await checkAdmin();
  const { page, writes, errors } = await fixture('ADMIN');
  await page.goto(base + path + '&robotId=' + linkedRobotId);
  await button(page, 'Yêu cầu về sạc').click();
  await confirm(page, 'Xác nhận');
  await expect(page.getByText('Đã tiếp nhận yêu cầu về sạc.', { exact: true })).toBeVisible();
  await expect(page.locator('.bp-state')).toHaveText('Đã yêu cầu về sạc');
  assert.deepEqual(writes, [{ method: 'POST', pathname: `/api/v1/robots/${linkedRobotId}/return-to-charger`, body: {} }]);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS: battery permissions, deep links, sensor values, preview/run/end, charger return, recovery after timeout, read errors, polling, responsive layout. All API calls mocked.');
} finally {
  await browser.close();
}
