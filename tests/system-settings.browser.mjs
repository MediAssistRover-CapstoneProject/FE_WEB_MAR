import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = process.env.TEST_URL || 'http://127.0.0.1:5187';
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const page = await browser.newPage({ viewport: { width: 1500, height: 1050 }, serviceWorkers: 'block' });
const id = n => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
await page.addInitScript(() => { if (!localStorage.getItem('mediassist-rover.session')) localStorage.setItem('mediassist-rover.session', JSON.stringify({ account: { role: 'ADMIN', username: 'admin', fullName: 'Quản trị MAR', accountId: 'admin' }, tokens: { accessToken: 'fixture' } })); });
const errors = [], calls = [], writes = [];
page.on('pageerror', error => errors.push(error.message));
let conflict = false, failSettings = false, failMqtt = false, incompletePreview = false;
const floor = { floorId: id(0), floorCode: 'T1', floorName: 'Tầng 1', active: true };
const room = { roomId: id(7), floorId: floor.floorId, roomName: 'Phòng trực trung tâm', roomCode: 'SOS_01', roomType: 'SOS', active: true, operational: true };
const sosSetting = { systemSettingId: id(6), settingKey: 'sos.monitoring-room-id', settingValue: { value: room.roomId }, dataType: 'STRING', category: 'SOS', active: true };
const settings = [
  sosSetting,
  { systemSettingId: id(1), settingKey: 'operations.robot_offline_threshold_seconds', settingValue: { value: 30 }, dataType: 'NUMBER', category: 'OPERATIONS', description: 'Backend description', publicSetting: false },
  { systemSettingId: id(2), settingKey: 'retention.alert_days', settingValue: { value: 1095 }, dataType: 'NUMBER', category: 'RETENTION', publicSetting: false },
  { systemSettingId: id(3), settingKey: 'retention.execution_enabled', settingValue: { value: true }, dataType: 'BOOLEAN', category: 'RETENTION', publicSetting: false },
  { systemSettingId: id(4), settingKey: 'retention.default_mode', settingValue: { value: 'ARCHIVE' }, dataType: 'STRING', category: 'RETENTION', publicSetting: false },
  { systemSettingId: id(5), settingKey: 'custom.technical-setting', settingValue: { value: { internal: true } }, dataType: 'OBJECT', category: 'CUSTOM', publicSetting: false },
];
const retentionDays = {
  alert_recipient: 1095, alert: 1095, emergency_incident: 1095, detection_event: 365, job_event: 1095,
  robot_status_history: 365, robot_location_history: 183, crowd_density_record: 365, heatmap_record: 365, audit_log: 1095,
};
const onlineRobot = { robotId: id(6), handshakeAccepted: true, handshakeAcked: true, dispatchReady: true, heartbeatAgeSeconds: 2 };
const status = {
  rollout: { mode: 'DRAINING', dispatchHalted: false, revision: 7 },
  mqttEnabled: true, brokerConnected: true, dispatchConfigured: true, dispatchEffective: true,
  legacyJobsBlockingCutover: 0, robots: [onlineRobot], enabledStepTypes: ['NAVIGATE'],
  unpublished: { count: 1 }, inbox: { count: 2 }, eventAcks: { count: 0 }, recoveryJobs: 0, workflows: [],
};
const policies = () => Object.entries(retentionDays).map(([dataset, days]) => ({
  dataset,
  retentionDays: ['alert', 'alert_recipient'].includes(dataset) ? settings.find(row => row.settingKey === 'retention.alert_days').settingValue.value : days,
  mode: ['detection_event', 'crowd_density_record', 'heatmap_record'].includes(dataset) ? 'DISABLED' : 'ARCHIVE',
}));
await page.route('**/api/v1/**', async route => {
  const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
  calls.push(`${method} ${path}${url.search}`);
  const json = (value, status = 200) => route.fulfill({ status, json: value });
  const list = content => json({ content, totalPages: 1, last: true });
  assert.equal(request.headers().authorization, 'Bearer fixture');
  if (method === 'GET') {
    if (path === '/api/v1/admin/system-settings') return failSettings ? json({ message: 'Không tải được cấu hình thử nghiệm' }, 503) : list(settings);
    if (path === '/api/v1/floors') return list([floor]);
    if (path === '/api/v1/rooms') return list([room, { roomId: id(8), roomName: 'Phòng đã đóng', active: false, operational: false }]);
    if (path === '/api/v1/robots') return list([{ robotId: onlineRobot.robotId, robotName: 'MAR-01', robotCode: 'MAR-01', status: status.robots[0].dispatchReady ? 'IDLE' : 'OFFLINE' }]);
    if (path === '/api/v1/admin/mqtt-rollout') {
      assert.equal(url.search, '');
      return failMqtt ? json({ message: 'Không đọc được trạng thái MQTT' }, 503) : json({ ...status, observedAt: new Date().toISOString() });
    }
    if (path.endsWith('/retention/policies')) { assert.equal(url.search, ''); return json(policies()); }
    return list([]);
  }
  const body = request.postData() ? request.postDataJSON() : undefined;
  writes.push({ path: path + url.search, method, body });
  if (path.startsWith('/api/v1/admin/system-settings')) {
    assert.ok(body.settingValue && Object.hasOwn(body.settingValue, 'value'));
    if (method === 'PUT') {
      const row = settings.find(row => path.endsWith(row.systemSettingId)); assert.ok(row);
      Object.assign(row, body); return json(row);
    }
    assert.equal(method, 'POST');
    assert.ok(body.settingKey); const row = { ...body, systemSettingId: id(9) }; settings.push(row); return json(row, 201);
  }
  if (path === '/api/v1/admin/mqtt-rollout') {
    assert.equal(method, 'PUT'); assert.equal(body.expectedRevision, status.rollout.revision);
    if (conflict) { conflict = false; status.rollout.revision++; return json({ message: 'revision changed' }, 409); }
    assert.ok(body.note.trim()); status.rollout = { ...body, revision: status.rollout.revision + 1 }; status.dispatchEffective = !body.dispatchHalted; return json(status.rollout);
  }
  assert.equal(path, '/api/v1/admin/operations/retention/runs');
  assert.equal(method, 'POST'); assert.equal(body, undefined);
  const dryRun = url.searchParams.get('dryRun') === 'true';
  if (incompletePreview && dryRun) return json({ dryRun, executionEnabled: true, datasets: [] });
  return json({ dryRun, executionEnabled: settings.find(row => row.settingKey === 'retention.execution_enabled').settingValue.value, completedAt: new Date().toISOString(), datasets: policies().map(policy => ({ ...policy, eligible: 15, archived: dryRun ? 0 : 15, deleted: dryRun ? 0 : 15 })) });
});
const button = name => page.getByRole('button', { name, exact: true });
const form = name => page.getByRole('form', { name, exact: true });
const workspaceStyle = () => page.evaluate(() => {
  const read = (selector, ...properties) => {
    const style = getComputedStyle(document.querySelector(selector));
    return properties.map(property => style[property]);
  };
  return {
    sidebar: read('.mediassist-sidebar', 'width', 'backgroundColor', 'padding', 'fontFamily'),
    navigation: read('.sidebar-group-toggle', 'fontSize', 'minHeight', 'padding'),
    content: read('.workspace .content', 'padding', 'maxWidth'),
    heading: read('.workspace-heading h1', 'fontFamily', 'fontWeight', 'fontSize', 'lineHeight'),
    refresh: read('.workspace-refresh', 'height', 'fontSize', 'borderRadius', 'borderColor'),
    bell: read('.admin-notification-link', 'width', 'height', 'color'),
  };
});
const snapshot = async name => {
  await page.evaluate(async () => {
    const assets = Array.from(document.querySelectorAll('.sys-art'), node => getComputedStyle(node).backgroundImage);
    await Promise.all([document.fonts.ready, ...Array.from(document.images, image => image.decode()), ...[...new Set(assets)].map(src => {
      const image = new Image();
      image.src = src.slice(5, -2);
      return image.decode();
    })]);
  });
  await page.screenshot({ path: `.workstation-build/system-settings/${name}.png`, fullPage: true, animations: 'disabled' });
};
await mkdir('.workstation-build/system-settings', { recursive: true });
try {
  const offline = form('Thời gian báo robot mất kết nối');
  const sos = page.getByRole('region', { name: 'Phòng tiếp nhận SOS', exact: true });
  const robot = page.getByRole('row').filter({ hasText: 'MAR-01' });
  const reload = button('Tải lại');
  const tabs = [['settings', 'general'], ['mqtt', 'mqtt'], ['retention', 'retention']];
  // Capture the same loaded state at each width before any test creates a toast or changes settings.
  for (const width of [1586, 390, 1366, 320, 768, 1100, 1500]) {
    await page.setViewportSize({ width, height: width === 1586 ? 992 : width === 1500 ? 1050 : 900 });
    await page.goto(`${base}/admin/users-roles`);
    await expect(reload).toBeEnabled();
    const staffStyle = await workspaceStyle();
    for (const [tab, name] of tabs) {
      await page.goto(`${base}/admin/system-settings?tab=${tab}`);
      await expect(page.locator('.sys-panel-heading h2')).toBeVisible();
      await expect(reload).toBeEnabled();
      await expect(page.getByText('Đang tải cấu hình…', { exact: true })).toHaveCount(0);
      assert.deepEqual(await workspaceStyle(), staffStyle, `${name} must match the staff workspace at ${width}px`);
      if (tab === 'settings') {
        await expect(sos).toContainText(room.roomName);
        await expect(sos).toContainText(room.roomCode);
        const buttonWidth = await button('Lưu thay đổi').evaluate(node => node.offsetWidth / node.parentElement.clientWidth);
        assert.ok(buttonWidth > .98, 'Save spans the timer footer before editing');
        if (width <= 390) {
          const hero = await page.locator('.sys-summary').evaluate(node => ({
            art: node.querySelector('.sys-art').getBoundingClientRect().bottom,
            numbers: node.querySelector('.sys-stats').getBoundingClientRect().top,
          }));
          assert.ok(hero.numbers >= hero.art - 12, 'Mobile statistics must be below the robot');
        }
      } else if (tab === 'mqtt') {
        await expect(page.getByText('MAR-01', { exact: true })).toBeVisible();
      } else {
        await expect(page.getByText('10 nhóm dữ liệu', { exact: true })).toBeVisible();
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} must fit at ${width}px`);
      if (width === 390 || width === 1500) await snapshot(`${name}-${width === 390 ? 'mobile' : 'desktop'}`);
      if ([1586, 1366, 768, 320].includes(width)) await snapshot(`${name}-${width}`);
    }
  }
  await page.goto(`${base}/admin/system-settings`);
  await expect(offline.getByRole('spinbutton')).toHaveValue('30');
  await expect(button('Lưu thay đổi')).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Ngưỡng mất kết nối' })).toBeVisible();
  await expect(button('Tài khoản của tôi')).toBeVisible();
  await expect(button('Thông báo')).toHaveCount(1);
  await expect(page.locator('.workspace-heading')).not.toContainText('QT');
  await expect(page.locator('code').getByText('custom.technical-setting', { exact: true })).not.toBeVisible();
  await button('Tăng 1 giây').click();
  await expect(button('Lưu thay đổi')).toBeEnabled();
  await expect(offline.getByRole('spinbutton')).toHaveValue('31');
  await button('Hoàn tác').click();
  await expect(offline.getByRole('spinbutton')).toHaveValue('30');
  await button('Giảm 1 giây').click();
  await expect(offline.getByRole('spinbutton')).toHaveValue('29');
  await button('2 phút').click();
  await expect(button('2 phút')).toHaveAttribute('aria-pressed', 'true');
  await expect(offline.getByRole('spinbutton')).toHaveValue('120');
  await button('Hoàn tác').click();
  await expect(button('30 giây')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Xem chẩn đoán MQTT' }).click();
  await expect(page).toHaveURL(/\/admin\/system-settings\?tab=mqtt$/);
  await expect(robot).toContainText(/Sẵn sàng/);
  await expect(robot).toContainText('2 giây');
  status.brokerConnected = status.dispatchEffective = false;
  status.robots = [{ robotId: onlineRobot.robotId, handshakeAccepted: false, handshakeAcked: false, dispatchReady: false, heartbeatAgeSeconds: null, failureReason: 'HELLO required' }];
  await reload.click();
  await expect(robot).toContainText(/chưa sẵn sàng|mất kết nối|ngoại tuyến|không thể nhận|chưa thể nhận|chưa kết nối/i);
  await expect(robot).not.toContainText('2 giây');
  await snapshot('mqtt-offline-desktop');
  failMqtt = true;
  await reload.click();
  await expect(page.getByRole('alert').filter({ hasText: 'Không đọc được trạng thái MQTT' })).toBeVisible();
  failMqtt = false;
  status.brokerConnected = status.dispatchEffective = true;
  status.robots = [onlineRobot];
  await reload.click();
  await expect(robot).toContainText('2 giây');
  await button('Vận hành chung').click();
  floor.active = false;
  await reload.click();
  await expect(sos).toContainText('không còn khả dụng');
  floor.active = true;
  sosSetting.settingValue.value = '';
  await reload.click();
  await expect(sos).toContainText('Chưa cấu hình phòng tiếp nhận SOS.');
  await expect(sos.getByRole('combobox')).toHaveCount(0);
  await expect(sos.getByRole('link', { name: /Quản lý phòng/ })).toHaveAttribute('href', '/admin/facility?tab=rooms');
  sosSetting.settingValue.value = room.roomId;
  await reload.click();
  await expect(sos).toContainText(room.roomName);
  assert.equal(writes.length, 0, 'Reading settings, editing drafts and reloading never change backend state');
  await offline.getByRole('spinbutton').fill('5');
  await offline.evaluate(node => node.requestSubmit());
  assert.equal(writes.length, 0, 'Out-of-range offline threshold cannot be submitted');
  await offline.getByRole('spinbutton').fill('60');
  await offline.evaluate(node => { node.requestSubmit(); node.requestSubmit(); });
  await expect(page.locator('.mar-toast').filter({ hasText: 'Đã lưu cấu hình.' })).toBeVisible();
  assert.equal(writes.length, 1, 'Duplicate submissions must not send duplicate writes');
  assert.deepEqual(writes[0].body, { settingValue: { value: 60 }, dataType: 'NUMBER', category: 'OPERATIONS', description: 'Backend description', publicSetting: false });
  await button('Chẩn đoán MQTT').click();
  await expect(page.getByRole('cell', { name: 'MAR-01', exact: true })).toBeVisible();
  await expect(page.getByLabel('Lý do thay đổi')).not.toBeVisible();
  await page.getByText('Điều khiển điều phối', { exact: false }).click();
  await page.getByLabel('Tạm ngừng phát lệnh mới').check();
  await page.getByLabel('Lý do thay đổi').fill('Bảo trì kết nối');
  conflict = true;
  await button('Lưu điều phối').click();
  await expect(page.locator('.mar-toast').filter({ hasText: 'Cấu hình đã được thay đổi ở nơi khác' })).toBeVisible();
  await page.getByLabel('Tạm ngừng phát lệnh mới').check();
  await page.getByLabel('Lý do thay đổi').fill('Bảo trì sau khi tải lại');
  await button('Lưu điều phối').click();
  await expect(page.locator('.mar-toast').filter({ hasText: 'Đã cập nhật điều phối MQTT.' })).toBeVisible();
  await expect(page.getByText('Tạm ngừng', { exact: true })).toBeVisible();
  await expect(robot).toContainText('Sẵn sàng');
  assert.equal(writes.at(-1).body.expectedRevision, 8);
  await page.getByText('Chuyển chế độ tương thích', { exact: true }).click();
  await expect(page.getByLabel('Chế độ vận hành').locator('option[value="LEGACY_COMPATIBLE"]')).toHaveAttribute('disabled', '');
  await button('Lưu trữ dữ liệu').click();
  await expect(page.getByRole('row')).toHaveCount(11);
  await expect(page.getByText('10 nhóm dữ liệu', { exact: true })).toBeVisible();
  await expect(button('Thực hiện xử lý')).toHaveCount(0);
  const advanced = page.locator('.sys-retention .sys-details');
  await advanced.locator('summary').click();
  const fields = await advanced.locator('.sys-setting-edit :is(input, select)').evaluateAll(nodes =>
    nodes.map(node => {
      const { left, right, height } = node.getBoundingClientRect();
      return [left, right, height];
    }));
  assert.equal(fields.length, 4);
  for (const field of fields) assert.deepEqual(field, fields[0], 'Advanced number and select controls must line up');
  await advanced.locator('summary').click();
  const recipient = page.getByRole('row').filter({ hasText: 'Người nhận cảnh báo', hasNot: page.getByRole('form') });
  await recipient.getByRole('button').click();
  const days = form('Thời hạn lưu');
  await expect(days).toBeVisible();
  await expect(recipient.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  await days.getByRole('spinbutton').fill('730'); await days.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(recipient).toContainText('730 ngày');
  assert.equal(writes.at(-1).path, `/api/v1/admin/system-settings/${id(2)}`);
  assert.deepEqual(writes.at(-1).body.settingValue, { value: 730 });
  const mode = form('Cách xử lý riêng');
  await mode.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(mode.getByRole('button', { name: 'Lưu', exact: true })).toBeDisabled();
  await expect(reload).toBeEnabled();
  assert.equal(writes.at(-1).method, 'POST');
  assert.equal(writes.at(-1).body.settingKey, 'retention.alert_mode');
  assert.deepEqual(writes.at(-1).body.settingValue, { value: 'ARCHIVE' });
  incompletePreview = true;
  await button('Chạy xem trước').click();
  await expect(page.getByRole('alert').filter({ hasText: 'Kết quả thiếu dữ liệu' })).toBeVisible();
  await expect(button('Thực hiện xử lý')).toHaveCount(0);
  incompletePreview = false;
  await button('Chạy xem trước').click();
  await expect(page.getByText('Kết quả xem trước', { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).path, '/api/v1/admin/operations/retention/runs?dryRun=true');
  await expect(button('Thực hiện xử lý')).toBeDisabled();
  await days.getByRole('spinbutton').fill('731'); await days.getByRole('button', { name: 'Lưu', exact: true }).click();
  await expect(recipient).toContainText('731 ngày');
  await expect(page.getByText('Kết quả xem trước', { exact: true })).toHaveCount(0);
  await expect(button('Thực hiện xử lý')).toHaveCount(0);
  await button('Chạy xem trước').click();
  await expect(page.getByText('Kết quả xem trước', { exact: true })).toBeVisible();
  await page.getByLabel('Tôi đã kiểm tra kết quả và xác nhận xử lý dữ liệu hết hạn.').check();
  await expect(button('Thực hiện xử lý')).toBeEnabled();
  await reload.click();
  await expect(button('Thực hiện xử lý')).toHaveCount(0);
  await button('Chạy xem trước').click();
  await expect(button('Thực hiện xử lý')).toBeDisabled();
  await page.getByLabel('Tôi đã kiểm tra kết quả và xác nhận xử lý dữ liệu hết hạn.').check();
  await button('Thực hiện xử lý').click();
  await expect(page.getByText('Kết quả xử lý', { exact: true })).toBeVisible();
  assert.equal(writes.at(-1).path, '/api/v1/admin/operations/retention/runs?dryRun=false');
  settings.find(row => row.settingKey === 'retention.execution_enabled').settingValue.value = false;
  await reload.click();
  await button('Chạy xem trước').click();
  await expect(page.getByText('Kết quả xem trước', { exact: true })).toBeVisible();
  await expect(button('Thực hiện xử lý')).toHaveCount(0);
  assert.equal(writes.filter(write => write.path.endsWith('?dryRun=false')).length, 1);
  await page.goto(`${base}/admin/system-settings?tab=robot-camera`);
  await expect(page.locator('.sys-panel-heading h2')).toHaveText('Vận hành chung');
  await expect(page.getByRole('navigation', { name: 'Danh mục chức năng' }).getByRole('button')).toHaveCount(3);
  await expect(button('Nguồn camera')).toHaveCount(0);
  await expect(page.getByLabel('URL video dự phòng từ robot')).toHaveCount(0);
  failSettings = true;
  await page.goto(`${base}/admin/system-settings`);
  await expect(page.getByRole('alert').filter({ hasText: 'Không tải được cấu hình thử nghiệm' })).toBeVisible();
  await expect(offline).toHaveCount(0);
  failSettings = false; await button('Tải lại').click();
  await expect(offline.getByRole('spinbutton')).toHaveValue('60');
  const settingsCalls = () => calls.filter(call => /\/admin\/(system-settings|mqtt-rollout|operations\/retention)/.test(call));
  const before = settingsCalls();
  for (const session of [
    { account: { role: 'STAFF', username: 'staff' }, tokens: { accessToken: 'fixture' } },
    { mode: 'demo', account: { role: 'ADMIN', username: 'demo' } },
  ]) {
    await page.evaluate(value => localStorage.setItem('mediassist-rover.session', JSON.stringify(value)), session);
    for (const [tab] of tabs) {
      await page.goto(`${base}/admin/system-settings?tab=${tab}`);
      await expect(page.getByRole('alert')).toContainText('Đăng nhập tài khoản quản trị viên');
      assert.deepEqual(settingsCalls(), before, 'Staff and demo accounts cannot fetch or edit settings');
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS: settings payloads and draft controls, read-only SOS, MQTT status, failures and conflict, retention policy and execution guards, removed camera settings, admin access, all tabs at 1586/1500/1366/1100/768/390/320px. All APIs mocked.');
} catch (error) {
  console.log(await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, overflow: [...document.querySelectorAll('body *')].map(element => ({ tag: element.tagName, class: element.className?.baseVal ?? element.className, right: Math.round(element.getBoundingClientRect().right), width: Math.round(element.getBoundingClientRect().width), scrollWidth: element.scrollWidth })).filter(item => item.right > innerWidth + 1).slice(0, 35) })));
  await snapshot('failure'); throw error;
} finally { await browser.close(); }
