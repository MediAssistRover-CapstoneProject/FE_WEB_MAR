import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXECUTABLE });
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5175';
const output = '.workstation-build/staff-management'; await mkdir(output, { recursive: true });
const id = n => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`;
const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=', 'base64');
const imageFile = { name: 'staff.png', mimeType: 'image/png', buffer: imageBytes };
const avatar = (accountId, version, status = 'PENDING', reason = null) => ({
  accountId,
  avatarVersion: version == null ? null : id(version),
  avatarUrl: version == null ? null : `https://images.example.test/images/review-${version}.png`,
  status,
  enabled: true,
  reason,
});
async function fixture(role = 'ADMIN', options = {}) {
  const account = { role, accountId: id(500), fullName: 'Quản trị kiểm thử' };
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await context.addInitScript(account => localStorage.setItem('mediassist-rover.session', JSON.stringify({ account, tokens: { accessToken: 'test-only-token' } })), account);
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  const reads = [], writes = [], errors = [], uploads = [];
  page.on('pageerror', e => errors.push(e.message));
  const state = { failList: false, failDetail: false, failWrite: false, ...options, rows: Array.from({ length: 101 }, (_, i) => ({ staffProfileId: id(i + 1), staffCode: `NV${String(i + 1).padStart(3, '0')}`, departmentCode: i % 2 ? 'NOI' : 'NGOAI', jobTitle: 'Điều dưỡng', contactExtension: '101', active: ![2, 3].includes(i), account: { accountId: id(2001 + i), accountCode: `STF-${i + 1}`, fullName: i === 0 ? 'Đặng Thị Ánh' : `Nhân viên kiểm thử ${i + 1}`, username: i === 0 ? 'staff' : `staff.${i + 1}`, email: `staff${i + 1}@example.test`, phone: '0901234567', role: 'STAFF', status: i === 1 ? 'LOCKED' : i === 2 ? 'INACTIVE' : 'ACTIVE', mustChangePassword: i === 4, lastLoginAt: null, createdAt: '2026-11-01T01:00:00Z', updatedAt: '2026-11-01T01:00:00Z' } })) };
  state.faceStatuses = new Map();
  state.nextFaceReview = null;
  let faceReviewRevision = 8000;
  await page.route('https://images.example.test/**', route => route.fulfill({ contentType: 'image/png', body: imageBytes }));
  await page.route('**/api/v1/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    const reply = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: value == null ? '' : JSON.stringify(value) });
    if (path === '/api/v1/media' && req.method() === 'POST') {
      const body = req.postDataBuffer();
      assert.match(req.headers()['content-type'], /^multipart\/form-data; boundary=/);
      assert.equal(req.headers().authorization, 'Bearer test-only-token');
      assert.ok(body.includes(Buffer.from('name="file"; filename="staff.png"')));
      assert.ok(body.includes(imageBytes), 'multipart upload must include original image bytes');
      const url = `https://images.example.test/images/upload-${uploads.length + 1}.png`;
      uploads.push({ url });
      if (state.failUpload) return reply({ message: 'Kho ảnh tạm thời gián đoạn' }, 503);
      return reply({ objectKey: `images/upload-${uploads.length}.png`, url, mediaType: 'IMAGE', contentType: 'image/png', sizeBytes: imageBytes.length }, 201);
    }
    const faceStatusPath = path.match(/^\/api\/v1\/staff\/([^/]+)\/face-status$/);
    if (req.method() === 'GET' && faceStatusPath) {
      const [, accountId] = faceStatusPath;
      reads.push(path);
      if (!state.rows.some(row => row.account.accountId === accountId)) return reply({ message: 'Unknown staff account' }, 404);
      return reply(state.faceStatuses.get(accountId) || avatar(accountId, null, 'MISSING'));
    }
    const faceReviewPath = path.match(/^\/api\/v1\/admin\/staff\/([^/]+)\/face-review$/);
    if (req.method() === 'POST' && faceReviewPath) {
      const [, accountId] = faceReviewPath;
      const body = req.postDataJSON();
      writes.push({ path, method: req.method(), body });
      const current = state.faceStatuses.get(accountId);
      if (!current) return reply({ message: 'Unknown staff account' }, 404);
      if (body.avatarVersion !== current.avatarVersion) return reply({ message: 'FACE_AVATAR_CHANGED' }, 422);
      const result = state.nextFaceReview || { status: body.approve ? 'READY' : 'REJECTED', reason: null };
      state.nextFaceReview = null;
      const updated = { ...current, ...result, avatarVersion: id(++faceReviewRevision) };
      state.faceStatuses.set(accountId, updated);
      return reply(updated);
    }
    if (req.method() !== 'GET') {
      const body = req.postData() ? req.postDataJSON() : null; writes.push({ path, method: req.method(), body });
      if (state.failWrite) return reply({ message: 'Email already exists' }, 409);
      if (path === '/api/v1/admin/staff') {
        const row = { staffProfileId: id(990), staffCode: body.staffCode, departmentCode: body.departmentCode, jobTitle: body.jobTitle, contactExtension: body.contactExtension, url: body.url, active: true, account: { accountId: id(2990), username: body.username.toLowerCase(), fullName: body.fullName, email: body.email, phone: body.phone, role: 'STAFF', status: 'ACTIVE', mustChangePassword: true, updatedAt: '2026-11-03T01:00:00Z' } };
        state.rows.push(row); return reply(row, 201);
      }
      const row = state.rows.find(row => path.includes(row.staffProfileId) || path.includes(row.account.accountId));
      if (!row) return reply({ message: 'Missing fixture member' }, 404);
      if (req.method() === 'PUT') {
        for (const key of ['fullName', 'email', 'phone']) row.account[key] = body[key];
        for (const key of ['staffCode', 'departmentCode', 'jobTitle', 'contactExtension', 'url']) row[key] = body[key];
        if (body.patrolScheduleRobotIds) row.account.patrolScheduleRobotIds = body.patrolScheduleRobotIds;
        return reply(row);
      }
      if (req.method() === 'DELETE') {
        if (!body?.reason || body.reason.trim().length < 5) return reply({ message: 'Invalid JSON or enum value' }, 400);
        row.active = false; row.account.status = 'INACTIVE'; return reply(row);
      }
      if (path.endsWith('/restore')) {
        if (!body?.reason || body.reason.trim().length < 5) return reply({ message: 'Invalid JSON or enum value' }, 400);
        row.active = true; row.account.status = 'ACTIVE'; return reply(row);
      }
      if (path.endsWith('/reset-password')) { row.account.mustChangePassword = true; return reply(null, 204); }
      row.account.status = path.endsWith('/unlock') ? 'ACTIVE' : 'LOCKED'; return reply(row.account);
    }
    reads.push(path + url.search);
    if (path === '/api/v1/auth/me') return reply(account);
    if (path === '/api/v1/robots') return state.failRobots ? reply({ message: 'Unavailable' }, 503) : reply({ last: true, content: [
      { robotId: id(701), robotName: 'mar-v1', robotCode: 'mar-v1', status: 'OFFLINE' },
      { robotId: id(702), robotName: 'mar-v2', status: 'IDLE' },
      { robotId: id(703), robotName: 'Robot ảo', model: 'VIRTUAL_AI' },
      { robotId: id(704), robotName: 'Robot cũ', status: 'RETIRED' },
    ] });
    if (path === '/api/v1/admin/staff') {
      if (state.failList) return reply({ message: 'Danh sách nhân viên tạm gián đoạn' }, 503);
      const page = Number(url.searchParams.get('page') || 0), size = Number(url.searchParams.get('size') || 20), rows = state.rows.filter(row => row.active || url.searchParams.get('includeDeleted') === 'true').sort((a, b) => a.staffCode.localeCompare(b.staffCode));
      return reply({ content: rows.slice(page * size, (page + 1) * size), totalPages: Math.ceil(rows.length / size), totalElements: rows.length, last: (page + 1) * size >= rows.length });
    }
    const row = state.rows.find(row => path === `/api/v1/admin/staff/${row.staffProfileId}`);
    if (row) return state.failDetail ? reply({ message: 'Không tải được hồ sơ kiểm thử' }, 503) : !row.active && url.searchParams.get('includeDeleted') !== 'true' ? reply({ message: 'Staff not found' }, 404) : reply(row);
    return reply({ content: [], totalPages: 0, totalElements: 0, last: true });
  });
  const start = async () => { await page.goto(`${base}/admin/users-roles`); if (role === 'ADMIN') { await page.locator('.um-table').waitFor(); await page.locator('.um-profile').waitFor(); } };
  const row = n => page.locator(`[data-staff-id="${id(n)}"]`);
  const select = async n => {
    const username = state.rows.find(member => member.staffProfileId === id(n)).account.username;
    await row(n).getByRole('button', { name: /^Xem hồ sơ/ }).click();
    await page.locator('.um-profile').getByText(`@${username}`, { exact: true }).waitFor();
  };
  return { context, page, reads, writes, errors, uploads, state, start, row, select };
}

async function verifyPatrolPermissions() {
  const f = await fixture();
  const dialog = f.page.getByRole('dialog');
  const group = dialog.getByRole('group', { name: 'Robot được phép tuần tra' });
  const robot = group.getByRole('checkbox', { name: 'mar-v1', exact: true });
  const other = group.getByRole('checkbox', { name: 'mar-v2', exact: true });
  const edit = () => f.page.getByRole('button', { name: 'Chỉnh sửa hồ sơ', exact: true }).click();
  async function save() {
    await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await dialog.waitFor({ state: 'hidden' });
    return f.writes.at(-1).body;
  }
  try {
    f.state.rows[0].account.patrolScheduleRobotIds = [id(702)];
    await f.start();
    await edit();
    await robot.waitFor();
    assert.equal(await group.getByRole('checkbox').count(), 2);
    assert.equal(await other.isChecked(), true);
    await robot.check();
    const granted = await save();
    assert.deepEqual(granted.patrolScheduleRobotIds, [id(702), id(701)]);
    assert.equal(granted.contactExtension, '101');
    assert.ok(!('batteryTestRobotIds' in granted));
    assert.equal(f.writes.at(-1).path, `/api/v1/admin/staff/${id(1)}`);
    await edit();
    assert.equal(await robot.isChecked(), true);
    await other.uncheck();
    await robot.uncheck();
    assert.deepEqual((await save()).patrolScheduleRobotIds, []);
    await edit();
    assert.equal(await robot.isChecked(), false);
    await robot.check();
    f.state.rows[0].account.patrolScheduleRobotIds = [id(702)];
    await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await f.page.locator('.mar-toast').filter({ hasText: 'Hồ sơ đã thay đổi' }).waitFor();
    assert.equal(f.writes.length, 2);
    await dialog.getByRole('button', { name: 'Đóng biểu mẫu' }).click();
    f.state.failRobots = true;
    await edit();
    await group.getByRole('alert').waitFor();
    await dialog.getByLabel('Chức danh').fill('Điều dưỡng trưởng');
    assert.ok(!('patrolScheduleRobotIds' in await save()));
    assert.deepEqual(f.state.rows[0].account.patrolScheduleRobotIds, [id(702)]);
    await edit();
    await group.getByRole('alert').waitFor();
    f.state.failRobots = false;
    await group.getByRole('button', { name: 'Thử lại' }).click();
    assert.equal(await other.isChecked(), true);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
}

async function verifyAvatarReview() {
  const f = await fixture();
  const accountId = id(2001);
  const statusPath = `/api/v1/staff/${accountId}/face-status`;
  const reviewPath = `/api/v1/admin/staff/${accountId}/face-review`;
  const panel = f.page.getByRole('region', { name: 'Duyệt ảnh đại diện', exact: true });
  const dialog = f.page.getByRole('dialog', { name: 'Duyệt ảnh đại diện', exact: true });
  const approve = panel.getByRole('button', { name: 'Duyệt ảnh', exact: true });
  const confirmApproval = dialog.getByRole('button', { name: 'Xác nhận đúng người và duyệt', exact: true });
  const faceWrites = () => f.writes.filter(write => write.path.endsWith('/face-review'));
  const expectReview = (index, version, decision) => assert.deepEqual(faceWrites()[index], {
    path: reviewPath,
    method: 'POST',
    body: { avatarVersion: version, approve: decision },
  });
  const showAvatar = (version) => f.state.faceStatuses.set(accountId, avatar(accountId, version));
  const waitForPreview = (version, container = dialog) => container.locator(
    `img[src="${avatar(accountId, version).avatarUrl}"]`
  ).waitFor();
  const pending = panel.getByText('Chờ duyệt', { exact: true });
  const expandReview = async () => {
    await pending.waitFor();
    assert.equal(await approve.isVisible(), false, 'review actions stay collapsed until opened');
    await panel.getByText('Duyệt ảnh đại diện').click();
    await approve.waitFor();
  };
  showAvatar(701);

  try {
    await f.start();
    const firstStaffRequest = f.reads.find(path => path.startsWith('/api/v1/admin/staff?'));
    assert.ok(firstStaffRequest, 'must request the staff list');
    const params = new URL(firstStaffRequest, base).searchParams;
    assert.equal(params.get('page'), '0');
    assert.equal(params.get('size'), '20');

    await expandReview();
    assert.ok(f.reads.includes(statusPath), 'face status requires the staff account ID');
    assert.ok(f.reads.some(path => path.startsWith(`/api/v1/admin/staff/${id(1)}?`)));
    assert.ok(!f.reads.includes(`/api/v1/staff/${id(1)}/face-status`));
    await approve.click();
    await waitForPreview(701);
    assert.equal(faceWrites().length, 0, 'opening the confirmation must not send an approval');

    showAvatar(702);
    const refresh = f.page.waitForResponse(response => new URL(response.url()).pathname === statusPath &&
      response.request().method() === 'GET');
    await confirmApproval.click();
    await refresh;
    await f.page.getByText('Ảnh đã thay đổi. Hãy kiểm tra ảnh mới trước khi duyệt.', { exact: true }).waitFor();
    await dialog.waitFor({ state: 'hidden' });
    await pending.waitFor();
    expectReview(0, id(701), true);
    assert.equal(faceWrites().length, 1, 'a stale confirmation must not automatically review a newer version');

    f.state.nextFaceReview = { status: 'INVALID', reason: 'NO_FACE' };
    await approve.click();
    await waitForPreview(702);
    assert.equal(faceWrites().length, 1, 'the new image needs explicit confirmation');
    await confirmApproval.click();
    await panel.getByText('Ảnh không đạt', { exact: true }).waitFor();
    await f.page.getByText('Không tìm thấy khuôn mặt trong ảnh.', { exact: true }).waitFor();
    await f.page.locator('.mar-toast-error').filter({ hasText: 'Ảnh đại diện chưa đạt yêu cầu.' }).waitFor();
    assert.equal(await panel.getByText('Đã duyệt', { exact: true }).count(), 0);
    expectReview(1, id(702), true);

    showAvatar(703);
    await f.page.reload();
    await expandReview();
    await approve.click();
    await waitForPreview(703);
    await confirmApproval.click();
    await panel.getByText('Đã duyệt', { exact: true }).waitFor();
    assert.equal(await approve.count(), 0);
    expectReview(2, id(703), true);

    const currentVersion = f.state.faceStatuses.get(accountId).avatarVersion;
    await panel.getByRole('button', { name: 'Từ chối ảnh', exact: true }).click();
    assert.equal(faceWrites().length, 3, 'opening rejection confirmation must not change the image status');
    await f.page.getByRole('dialog').getByRole('button', { name: 'Xác nhận từ chối', exact: true }).click();
    await panel.getByText('Đã từ chối', { exact: true }).waitFor();
    expectReview(3, currentVersion, false);
    assert.equal(faceWrites().length, 4);
    assert.deepEqual(f.errors, []);
  } finally {
    await f.context.close();
  }
}

async function verifyDirectoryNavigation(f) {
  const button = name => f.page.getByRole('button', { name, exact: true });
  const profile = username => f.page.locator('.um-profile').getByText(`@${username}`, { exact: true }).waitFor();
  const rows = f.page.locator('.um-table tbody tr');
  const totals = () => f.page.locator('.um-metric strong').allTextContents();
  assert.deepEqual(await totals(), ['101', '98', '1', '2']);
  assert.equal(await rows.count(), 6);
  assert.equal(await f.row(2).count(), 0, 'locked accounts are hidden by default');
  assert.match(await f.page.locator('.um-pagination').innerText(), /1–6 \/ 100 nhân viên/);
  assert.ok(await button('Trang trước').isDisabled());
  await button('Trang 2').click();
  await f.row(8).waitFor();
  await profile('staff.8');
  await button('Trang 17').click();
  await profile('staff.98');
  assert.equal(await rows.count(), 4, 'last page contains the remaining four profiles');
  assert.ok(await button('Trang sau').isDisabled());
  await button('Trang trước').click();
  await profile('staff.92');
  await button('Trang sau').click();
  await profile('staff.98');
  await f.page.getByLabel('Khoa', { exact: true }).selectOption('NOI');
  await profile('staff.4');
  assert.ok(await button('Trang trước').isDisabled(), 'changing department returns to the first page');
  await f.page.getByLabel('Trạng thái', { exact: true }).selectOption('INACTIVE');
  await profile('staff.4');
  assert.equal(await rows.count(), 1);
  assert.deepEqual(await totals(), ['101', '98', '1', '2'], 'totals cover all staff regardless of filters');
  await button('Xóa bộ lọc').click();
  await f.select(1);
  assert.equal(f.writes.length, 0);
}

try {
  await verifyPatrolPermissions();
  await verifyAvatarReview();
  const f = await fixture(); await f.start();
  const detail = f.page.locator('.um-detail');
  const actions = detail.getByRole('button', { name: 'Thao tác tài khoản', exact: true });
  const action = name => detail.getByRole('button', { name, exact: true });
  const chooseAction = async label => {
    await actions.click();
    await action(label).click();
  };
  assert.equal(await detail.getByText('Số máy lẻ', { exact: true }).count(), 0);
  assert.ok(f.reads.some(path => path.includes('page=1')), 'search must load all API pages');
  assert.equal(await f.row(1).locator('code').innerText(), 'staff', 'username must never be translated');
  await actions.waitFor();
  assert.equal(await action('Khóa tài khoản').isVisible(), false);
  await f.page.screenshot({ path: `${output}/desktop-active.png`, fullPage: true });
  await actions.click();
  await action('Khóa tài khoản').waitFor();
  assert.equal(await action('Mở khóa tài khoản').count(), 0);
  await f.page.keyboard.press('Escape');
  await action('Khóa tài khoản').waitFor({ state: 'hidden' });
  await chooseAction('Thông tin tài khoản');
  const info = f.page.getByRole('dialog', { name: 'Thông tin tài khoản' });
  await info.getByText('Đăng nhập gần nhất').waitFor();
  await info.getByText('Mã tra cứu').click();
  await info.getByText(id(2001), { exact: true }).waitFor();
  await f.page.keyboard.press('Escape');
  await info.waitFor({ state: 'hidden' });
  await verifyDirectoryNavigation(f);
  const status = f.page.getByLabel('Trạng thái', { exact: true });
  await f.page.getByLabel('Tìm kiếm', { exact: true }).fill('NV002');
  await f.page.getByText('Không có nhân viên phù hợp').waitFor();
  assert.equal(await detail.locator('.um-profile').count(), 0);
  await f.page.getByLabel('Tìm kiếm', { exact: true }).fill('staff.101'); await f.row(101).waitFor();
  assert.equal(await f.page.locator('.um-table tbody tr').count(), 1);
  await f.page.getByLabel('Tìm kiếm', { exact: true }).fill('dang thi anh'); await f.row(1).waitFor();
  await f.page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await status.selectOption('LOCKED');
  await f.select(2); await actions.click(); await action('Mở khóa tài khoản').waitFor();
  assert.equal(await action('Khóa tài khoản').count(), 0);
  await f.page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  assert.equal(await f.row(2).count(), 0);
  await f.select(3); await detail.getByText('Nhân viên đã ngừng hoạt động.', { exact: false }).waitFor();
  await detail.getByRole('button', { name: 'Kích hoạt lại nhân viên', exact: true }).waitFor();
  await f.select(4); await detail.getByRole('button', { name: 'Kích hoạt lại nhân viên', exact: true }).waitFor();
  await actions.click();
  await action('Thông tin tài khoản').waitFor();
  assert.equal(await action('Mở khóa tài khoản').count(), 0, 'inactive profile cannot unlock active account');
  await f.page.getByLabel('Tìm kiếm', { exact: true }).fill('NV001');
  await f.select(1); await chooseAction('Khóa tài khoản');
  let dialog = f.page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click(); await dialog.getByRole('alert').waitFor(); assert.equal(f.writes.length, 0);
  await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  assert.equal(f.writes[0].path, `/api/v1/admin/accounts/${id(2001)}/lock`, 'account mutations use account ID');
  await f.page.getByText('Không có nhân viên phù hợp').waitFor();
  assert.equal(await f.page.getByLabel('Tìm kiếm', { exact: true }).inputValue(), 'NV001');
  assert.equal(await detail.locator('.um-profile').count(), 0, 'the locked profile must disappear with its row');
  await status.selectOption('LOCKED');
  await f.select(1);
  await chooseAction('Đặt lại mật khẩu'); dialog = f.page.getByRole('dialog');
  assert.equal(await dialog.getByLabel('Nhập lại mật khẩu *').count(), 0);
  await dialog.getByLabel('Mật khẩu tạm thời mới *').fill('test-only-password'); await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Đặt lại mật khẩu', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(f.writes.at(-1).body, { newPassword: 'test-only-password' });
  assert.ok(f.writes.at(-1).path.endsWith('/reset-password')); assert.equal(f.state.rows[0].account.status, 'LOCKED');
  assert.equal(await status.inputValue(), 'LOCKED');
  await chooseAction('Mở khóa tài khoản'); dialog = f.page.getByRole('dialog'); await dialog.getByRole('checkbox').check(); await dialog.getByRole('button', { name: 'Mở khóa tài khoản', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  assert.equal(await status.inputValue(), '');
  await f.row(1).waitFor();
  await f.page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await detail.getByRole('button', { name: 'Chỉnh sửa hồ sơ', exact: true }).click(); dialog = f.page.getByRole('dialog');
  assert.equal(await dialog.getByLabel('Số máy lẻ', { exact: true }).count(), 0);
  await dialog.getByLabel('Ảnh nhân viên', { exact: true }).setInputFiles(imageFile);
  await dialog.getByRole('img', { name: 'Ảnh nhân viên xem trước' }).waitFor();
  await f.page.waitForFunction(() => document.querySelector('.um-image-preview img')?.naturalWidth > 0);
  assert.equal(f.uploads.length, 0, 'selecting a file must wait for save before uploading');
  await dialog.getByLabel('Chức danh', { exact: true }).fill('Điều dưỡng trưởng'); await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  assert.equal(f.writes.at(-1).body.url, f.uploads[0].url);
  assert.equal(await detail.locator('.um-avatar img').getAttribute('src'), f.uploads[0].url);
  assert.equal(f.writes.at(-1).path, `/api/v1/admin/staff/${id(1)}`); assert.ok(!('username' in f.writes.at(-1).body));
  await chooseAction('Khóa tài khoản'); dialog = f.page.getByRole('dialog');
  f.state.rows[0].account.status = 'LOCKED'; await dialog.getByRole('checkbox').check(); const count = f.writes.length;
  await dialog.getByRole('button', { name: 'Khóa tài khoản', exact: true }).click(); await f.page.locator('.mar-toast').filter({ hasText: 'Tài khoản đã thay đổi' }).waitFor(); assert.equal(f.writes.length, count);
  await dialog.getByRole('button', { name: 'Đóng biểu mẫu' }).click();
  await f.row(1).waitFor({ state: 'detached' });
  await status.selectOption('LOCKED');
  await f.select(1);
  await detail.getByRole('button', { name: 'Chỉnh sửa hồ sơ', exact: true }).click(); dialog = f.page.getByRole('dialog');
  assert.equal(await dialog.getByRole('img', { name: 'Ảnh nhân viên xem trước' }).getAttribute('src'), f.uploads[0].url);
  await dialog.getByLabel('Ảnh nhân viên', { exact: true }).setInputFiles(imageFile);
  f.state.rows[0].jobTitle = 'Đã thay đổi trên máy khác';
  await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click(); await f.page.locator('.mar-toast').filter({ hasText: 'Hồ sơ đã thay đổi' }).waitFor(); assert.equal(f.writes.length, count);
  assert.equal(f.uploads.length, 1, 'stale edit must not upload its selected image');
  await dialog.getByRole('button', { name: 'Đóng biểu mẫu' }).click();
  await chooseAction('Ngừng hoạt động nhân viên'); dialog = f.page.getByRole('dialog');
  assert.equal(await dialog.getByText('Hệ thống hiện chưa hỗ trợ kích hoạt lại', { exact: false }).count(), 0);
  await dialog.getByRole('checkbox').check();
  await dialog.getByLabel('Lý do ngừng hoạt động *').fill('Nhân viên chuyển công tác');
  await dialog.getByRole('button', { name: 'Ngừng hoạt động nhân viên', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(f.writes.at(-1).body, { reason: 'Nhân viên chuyển công tác' });
  assert.equal(f.writes.at(-1).method, 'DELETE'); assert.equal(f.writes.at(-1).path, `/api/v1/admin/staff/${id(1)}`);
  await f.page.reload();
  await f.row(1).waitFor();
  await detail.getByRole('button', { name: 'Kích hoạt lại nhân viên', exact: true }).waitFor();
  await f.page.getByLabel('Trạng thái', { exact: true }).selectOption('INACTIVE');
  await f.row(1).waitFor();
  await detail.getByRole('button', { name: 'Kích hoạt lại nhân viên', exact: true }).click();
  dialog = f.page.getByRole('dialog');
  await dialog.getByLabel('Lý do kích hoạt lại *').fill('Nhân viên trở lại làm việc');
  await dialog.getByRole('checkbox').check();
  f.state.failWrite = true;
  const beforeRestore = f.writes.length;
  await dialog.getByRole('button', { name: 'Kích hoạt lại nhân viên', exact: true }).click();
  await f.page.locator('.mar-toast').filter({ hasText: 'Không cập nhật được tài khoản nhân viên.' }).waitFor();
  assert.equal(f.state.rows[0].active, false, 'failed restore must leave the profile inactive');
  f.state.failWrite = false;
  await dialog.getByRole('button', { name: 'Kích hoạt lại nhân viên', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.ok(f.writes.length > beforeRestore);
  assert.equal(f.writes.at(-1).path, `/api/v1/admin/staff/${id(1)}/restore`);
  assert.deepEqual(f.writes.at(-1).body, { reason: 'Nhân viên trở lại làm việc' });
  await f.row(1).waitFor();
  assert.equal(await f.page.getByLabel('Trạng thái', { exact: true }).inputValue(), '', 'restored staff stays visible after inactive filter is cleared');
  await actions.click(); await action('Ngừng hoạt động nhân viên').waitFor();
  await f.page.reload();
  await f.row(1).waitFor();
  await actions.click(); await action('Ngừng hoạt động nhân viên').waitFor();
  await f.page.keyboard.press('Escape');
  await f.page.getByRole('button', { name: 'Thêm nhân viên', exact: true }).click(); dialog = f.page.getByRole('dialog');
  assert.equal(await dialog.getByRole('heading', { name: 'Tạo tài khoản nhân viên', exact: true }).count(), 1);
  assert.ok(!(await dialog.locator('.um-dialog-header').innerText()).includes('Đặng Thị Ánh'), 'new form must not inherit selected staff identity');
  assert.equal(await dialog.getByLabel('Nhập lại mật khẩu *').count(), 0);
  await dialog.getByLabel('Tên đăng nhập *').fill('new.staff'); await dialog.getByLabel('Mật khẩu tạm thời *').fill('test-only-password');
  await dialog.getByLabel('Họ và tên *').fill('Nhân viên mới'); await dialog.getByLabel('Mã nhân viên *').fill('NV102'); await dialog.getByLabel('Email *').fill('new@example.test');
  await dialog.getByLabel('Số điện thoại', { exact: true }).fill('0901234568'); await dialog.getByLabel('Mã khoa', { exact: true }).fill('NOI');
  await dialog.getByLabel('Chức danh', { exact: true }).fill('Điều dưỡng'); assert.equal(await dialog.getByLabel('Số máy lẻ', { exact: true }).count(), 0);
  await dialog.getByLabel('Ảnh nhân viên', { exact: true }).setInputFiles({ name: 'invalid.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') });
  await dialog.getByRole('alert').filter({ hasText: 'Chỉ chấp nhận ảnh JPG, PNG hoặc WebP' }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).isDisabled(), true);
  assert.equal(f.uploads.length, 1, 'invalid file must not be uploaded');
  await dialog.getByLabel('Ảnh nhân viên', { exact: true }).setInputFiles(imageFile);
  await dialog.getByRole('button', { name: 'Bỏ ảnh đã chọn', exact: true }).click();
  await dialog.getByRole('img', { name: 'Ảnh nhân viên xem trước' }).waitFor({ state: 'hidden' });
  await dialog.getByLabel('Ảnh nhân viên', { exact: true }).setInputFiles(imageFile);
  await f.page.screenshot({ path: `${output}/create-dialog.png`, fullPage: true });
  f.state.failUpload = true; const writesBeforeUpload = f.writes.length;
  await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await f.page.locator('.mar-toast').filter({ hasText: 'Không tải được ảnh' }).waitFor();
  assert.equal(f.writes.length, writesBeforeUpload, 'upload failure must prevent staff creation');
  assert.equal(await dialog.getByLabel('Ảnh nhân viên', { exact: true }).evaluate(input => input.files.length), 1);
  f.state.failUpload = false;
  f.state.failWrite = true; await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click(); await f.page.locator('.mar-toast').filter({ hasText: 'Email đã được sử dụng' }).waitFor();
  assert.equal(await dialog.getByLabel('Tên đăng nhập *').inputValue(), 'new.staff');
  const uploadCountAfterConflict = f.uploads.length;
  f.state.failWrite = false; await dialog.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  await detail.getByText('@new.staff', { exact: true }).waitFor(); assert.ok(!(await f.page.locator('.mar-toast').filter({ hasText: 'Đã tạo tài khoản nhân viên.' }).innerText()).includes('test-only-password'));
  assert.equal(f.writes.at(-1).path, '/api/v1/admin/staff'); assert.ok(!('role' in f.writes.at(-1).body));
  assert.equal(f.uploads.length, uploadCountAfterConflict, 'retry after staff conflict must reuse the uploaded URL');
  assert.deepEqual(f.writes.at(-1).body, { username: 'new.staff', temporaryPassword: 'test-only-password', fullName: 'Nhân viên mới', email: 'new@example.test', phone: '0901234568', staffCode: 'NV102', departmentCode: 'NOI', jobTitle: 'Điều dưỡng', url: f.uploads.at(-1).url });
  await detail.getByRole('button', { name: 'Chỉnh sửa hồ sơ', exact: true }).click(); dialog = f.page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click(); await dialog.waitFor({ state: 'hidden' });
  assert.equal(f.writes.at(-1).body.url, f.uploads.at(-1).url, 'saving without a new file must preserve the existing image');
  assert.equal(f.uploads.length, uploadCountAfterConflict);
  f.state.failList = true; await f.page.getByRole('button', { name: 'Tải lại', exact: true }).click(); await f.page.getByRole('alert').filter({ hasText: 'Danh sách nhân viên tạm gián đoạn' }).waitFor();
  assert.ok(await f.page.locator('.um-table tbody tr').count()); assert.equal(await f.page.getByRole('button', { name: 'Thêm nhân viên' }).isDisabled(), true);
  f.state.failList = false; await f.page.getByRole('button', { name: 'Thử lại', exact: true }).click(); await f.page.getByRole('alert').filter({ hasText: 'Danh sách nhân viên tạm gián đoạn' }).waitFor({ state: 'hidden' });
  await f.page.getByLabel('Trạng thái', { exact: true }).selectOption('LOCKED');
  assert.equal(await f.page.locator('.um-table tbody tr').count(), 1); await f.page.getByRole('button', { name: 'Xóa bộ lọc' }).click();
  f.state.failDetail = true; await f.row(5).getByRole('button', { name: /^Xem hồ sơ/ }).click();
  await detail.getByRole('alert').filter({ hasText: 'Không tải được hồ sơ kiểm thử' }).waitFor(); assert.equal(await detail.locator('.um-profile-actions button').count(), 0);
  f.state.failDetail = false; await detail.getByRole('button', { name: 'Tải lại hồ sơ' }).click(); await detail.locator('.um-profile').waitFor();
  for (const width of [1600, 1440, 1160, 1024, 768, 320, 390]) {
    await f.page.setViewportSize({ width, height: 1000 });
    assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `overflow at ${width}`);
    if (width === 390) await f.page.screenshot({ path: `${output}/mobile.png`, fullPage: true });
  }
  await status.selectOption('LOCKED');
  await f.select(2);
  await actions.click();
  await action('Mở khóa tài khoản').waitFor();
  assert.ok(await f.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'mobile action menu must fit the viewport');
  await f.page.keyboard.press('Escape');
  await f.page.getByRole('button', { name: 'Thêm nhân viên', exact: true }).click(); dialog = f.page.getByRole('dialog');
  assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'mobile form must not overflow');
  await dialog.getByLabel('Ảnh nhân viên', { exact: true }).setInputFiles(imageFile);
  await dialog.getByLabel('Ảnh nhân viên', { exact: true }).scrollIntoViewIfNeeded();
  assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), 'mobile image chooser must not overflow');
  await f.page.screenshot({ path: `${output}/mobile-dialog.png`, fullPage: true }); await dialog.getByRole('button', { name: 'Đóng biểu mẫu' }).click();
  assert.deepEqual(f.errors, []); await f.context.close();

  const staff = await fixture('STAFF'); await staff.start(); await staff.page.getByRole('heading', { name: 'Chỉ quản trị viên được quản lý nhân viên' }).waitFor();
  assert.ok(!staff.reads.some(path => path.startsWith('/api/v1/admin/staff') || path.endsWith('/face-status'))); assert.equal(staff.writes.length, 0); assert.deepEqual(staff.errors, []); await staff.context.close();
  console.log('Staff management passed: avatar review, full-list search, raw usernames, role and state guards, CRUD, reset, stale data, failures and responsive UI.');
} finally { await browser.close(); }
