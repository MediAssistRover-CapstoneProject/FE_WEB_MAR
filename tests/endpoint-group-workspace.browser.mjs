import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';
import { mapImage } from './fixtures/map-image.mjs';

const base = process.env.TEST_URL || 'http://localhost:5173';
const localChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const executablePath = process.env.CHROME_EXECUTABLE || (existsSync(localChrome) ? localChrome : undefined);
const browser = await chromium.launch({ headless: true, executablePath });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block' });
await context.addInitScript(() => sessionStorage.setItem('mediassist-rover.session', JSON.stringify({
  tokens: { accessToken: 'fixture' }, account: { role: 'ADMIN' },
})));
const page = await context.newPage();
const raster = await mapImage(page, 100, 100);
const reads = [], writes = [], errors = [];
page.on('pageerror', error => errors.push(error.message));
const maps = ['a', 'b'].map(mapId => ({
  mapId, floorId: 'floor', mapName: 'Bản đồ ' + mapId, status: mapId === 'a' ? 'ACTIVE' : 'DRAFT',
  versionNo: 1, widthM: 10, heightM: 10, resolutionMPerPixel: 0.1,
}));
const rooms = ['reception', 'hall'].map(id => ({
  roomId: id, roomCode: id.toUpperCase(), roomName: id === 'reception' ? 'Lễ tân' : 'Hành lang', floorId: 'floor', active: true,
  defaultEndpointGroupId: id === 'reception' ? 'pair' : null,
}));
const point = (id, name, roomId, mapId = 'a') => ({
  endpointId: id, endpointCode: id.toUpperCase(), endpointName: name, roomId, mapId, active: true,
  accessible: true, publicVisible: false, endpointType: 'WAYPOINT', xM: 1, yM: 2, yawRad: 0,
});
const endpoints = [
  point('inside', 'Điểm trong phòng', 'reception'), point('outside', 'Điểm ngoài cửa', 'reception'),
  point('hallway', 'Điểm hành lang', 'hall'), point('foreign', 'Điểm trên bản đồ B', 'reception', 'b'),
  point('unassigned', 'Điểm chưa gắn phòng', null),
  { ...point('blocked', 'Điểm không tiếp cận', 'reception'), accessible: false },
];
const group = (id, name, mapId) => ({
  endpointGroupId: id, groupName: name, groupCode: id.toUpperCase(), mapId, active: true,
  selectionPolicy: 'PRIORITY', allowFallback: false, description: '', roomId: null, fallbackRadiusM: 0.75,
});
const groups = Array.from({ length: 100 }, (_, index) => group('foreign-' + index, 'Nhóm bản đồ B ' + index, 'b'));
groups.push(group('seed', 'Nhóm ban đầu', 'a'), { ...group('second', 'Nhóm thứ hai', 'a'), active: false });
groups.push({ ...group('pair', 'Cặp điểm lễ tân', 'a'), roomId: 'reception', allowFallback: true, pathSearchBudgetSec: 20 });
let members = groups.map(row => ({
  endpointGroupId: row.endpointGroupId, endpointId: row.mapId === 'a' ? 'inside' : 'foreign',
  mapId: row.mapId, sequenceNo: 1, active: true,
}));
members.push({ endpointGroupId: 'pair', endpointId: 'outside', mapId: 'a', sequenceNo: 2, active: true });
function deletionImpact(id) {
  const roomReferences = rooms.filter(room => room.defaultEndpointGroupId === id).length;
  return {
    resourceId: id, resourceType: 'ENDPOINT_GROUP', canHardDelete: roomReferences === 0,
    blockers: roomReferences ? [`Room.default_endpoint_group_id has ${roomReferences} reference(s)`] : [],
    dependencies: { 'EndpointGroupMember.endpoint_group_id': members.filter(member => member.endpointGroupId === id).length },
  };
}
let rejectMemberEdit = false, withMembersUnavailable = false, loseMemberResponse = false, delaySecondDetail;
await context.route('**/api/v1/**', async route => {
  const req = route.request(), method = req.method(), url = new URL(req.url());
  const [, , , resource, id, action] = url.pathname.split('/');
  const reply = (value, status = 200) => route.fulfill({ status, json: value });
  if (method === 'GET') {
    reads.push(url);
    if (resource === 'auth') return reply({ role: 'ADMIN' });
    if (action === 'image-metadata') return reply({
      map_id: id, width_px: 100, height_px: 100, resolution_m_per_pixel: 0.1, origin_x_m: 0,
      origin_y_m: 0, origin_yaw_rad: 0, navigation_reload_safe: true,
    });
    if (action === 'image.png') return route.fulfill({ contentType: 'image/png', body: raster });
    const withInactive = url.searchParams.get('includeDeleted') === 'true';
    const visibleGroups = groups.filter(row => row.active || withInactive);
    if (resource === 'endpoint-groups' && id) {
      if (action === 'deletion-impact') return groups.some(row => row.endpointGroupId === id)
        ? reply(deletionImpact(id)) : reply({ message: 'Group not found' }, 404);
      if (id === 'second' && delaySecondDetail) await delaySecondDetail;
      const row = visibleGroups.find(item => item.endpointGroupId === id);
      return row ? reply(row) : reply({ message: 'Group not found' }, 404);
    }
    const rows = { maps, rooms, endpoints, 'endpoint-groups': visibleGroups, 'endpoint-group-members': members }[resource] || [];
    const pageNo = Number(url.searchParams.get('page')), size = Number(url.searchParams.get('size')) || 100;
    const totalPages = Math.ceil(rows.length / size);
    return reply({ content: rows.slice(pageNo * size, (pageNo + 1) * size), number: pageNo, last: pageNo + 1 >= totalPages, totalPages });
  }

  const body = req.postDataJSON();
  writes.push({ method, path: url.pathname, body });
  if (resource === 'endpoint-groups') {
    if (method === 'POST' && (!id || id === 'with-members')) {
      if (id === 'with-members' && withMembersUnavailable) return reply({ message: 'HTTP method is not supported for this endpoint' }, 405);
      const { endpointIds = [], ...metadata } = body;
      if (groups.some(group => group.mapId === body.mapId && group.groupCode === body.groupCode)) {
        return reply({ message: 'Endpoint group code already exists in this map' }, 409);
      }
      const groupId = body.groupCode === 'HALL' ? 'created' : body.groupCode.toLowerCase();
      const row = { ...group(groupId, body.groupName, body.mapId), ...metadata };
      groups.push(row);
      for (const [index, endpointId] of endpointIds.entries()) {
        members.push({ endpointGroupId: row.endpointGroupId, endpointId, mapId: body.mapId, sequenceNo: index + 1, active: true });
      }
      return reply(row, 201);
    }
    const row = groups.find(item => item.endpointGroupId === id);
    if (row && method === 'PUT' && !action) return reply(Object.assign(row, body));
    if (row && method === 'POST' && ['activate', 'deactivate'].includes(action)) {
      return reply(Object.assign(row, { active: action === 'activate' }));
    }
    if (row && method === 'DELETE' && action === 'force') {
      assert.equal(req.headers()['x-confirm-hard-delete'], 'true');
      const impact = deletionImpact(id);
      if (!impact.canHardDelete) return reply({ message: impact.blockers.join(', ') }, 409);
      groups.splice(groups.indexOf(row), 1);
      members = members.filter(member => member.endpointGroupId !== id);
      return reply({ resourceId: id, resourceType: 'ENDPOINT_GROUP', deleted: { EndpointGroup: 1, memberships: impact.dependencies['EndpointGroupMember.endpoint_group_id'] } });
    }
  }
  if (resource === 'endpoint-group-members') {
    if (method === 'POST' && !id) {
      if (members.some(member => member.endpointGroupId === body.endpointGroupId && (member.endpointId === body.endpointId || member.sequenceNo === body.sequenceNo))) {
        return reply({ message: 'Endpoint or sequence already exists in this group' }, 409);
      }
      const row = { ...body, mapId: 'a' };
      members.push(row);
      if (loseMemberResponse) {
        loseMemberResponse = false;
        return reply({ message: 'Member response unavailable' }, 503);
      }
      return reply(row, 201);
    }
    const row = members.find(item => item.endpointGroupId === id && item.endpointId === action);
    if (row && method === 'PUT') {
      if (rejectMemberEdit) {
        rejectMemberEdit = false;
        return reply({ message: 'Sequence number already exists in this group' }, 409);
      }
      return reply(Object.assign(row, body));
    }
    if (row && method === 'DELETE') {
      row.active = false;
      return id === 'pair' ? route.fulfill({ status: 204 }) : reply(row);
    }
  }
  errors.push('Unexpected request ' + method + ' ' + url.pathname);
  return reply({ message: 'Unexpected request' }, 400);
});

const region = page.getByRole('region', { name: 'Quản lý nhóm điểm đích' });
const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' });
const form = name => page.getByRole('dialog').getByRole('form', { name, exact: true });
const budget = scope => scope.getByLabel('Thời gian tìm đường mỗi điểm (giây)', { exact: true });
const lastWrite = (method, path) => {
  assert.equal(writes.at(-1)?.method, method);
  assert.equal(writes.at(-1)?.path, '/api/v1/' + path);
  return writes.at(-1).body;
};
const openGroups = async () => {
  await page.goto(base + '/admin/map?mapId=a&stage=endpoint');
  await button(page, 'Nhóm điểm đích').click();
  await expect(region).toBeVisible();
};
const confirmChange = async reason => {
  const reasonField = page.getByLabel(/Lý do/);
  await reasonField.fill(reason);
  await button(page, 'Xác nhận').click();
  await expect(reasonField).toHaveCount(0);
};
try {
  await openGroups();
  assert.equal(new URL(page.url()).searchParams.get('endpointTab'), 'group');
  await page.reload();
  await expect(region).toBeVisible();
  await button(region, /Nhóm ban đầu/).click();
  await expect(region.getByText('Điểm trong phòng', { exact: true })).toBeVisible();
  await expect(region.getByText(/Nhóm bản đồ B|Điểm trên bản đồ B/)).toHaveCount(0);
  assert.ok(reads.some(url => url.pathname.endsWith('/endpoint-groups/seed')));
  for (const resource of ['rooms', 'endpoints']) {
    assert.ok(reads.some(url => url.pathname === '/api/v1/' + resource));
  }
  for (const resource of ['endpoint-groups', 'endpoint-group-members']) {
    assert.ok(reads.some(url => url.pathname.endsWith('/' + resource) && url.searchParams.get('page') === '1' && url.searchParams.get('size') === '100'));
  }
  assert.deepEqual(writes, []);
  let releaseDetail;
  delaySecondDetail = new Promise(resolve => { releaseDetail = resolve; });
  const pendingDetail = page.waitForRequest(req => new URL(req.url()).pathname.endsWith('/endpoint-groups/second'));
  await button(region, /Nhóm thứ hai/).click();
  await pendingDetail;
  await button(region, /Nhóm ban đầu/).click();
  await expect(region.getByText('Điểm trong phòng', { exact: true })).toBeVisible();
  releaseDetail();
  await expect(region.getByRole('heading', { name: 'Nhóm ban đầu', exact: true })).toBeVisible();

  await button(region, 'Tạo nhóm').click();
  const groupForm = form('Thông tin nhóm');
  await groupForm.getByLabel('Kiểu nhóm', { exact: true }).selectOption('multiple');
  await groupForm.getByLabel('Mã nhóm').fill('HALL');
  await groupForm.getByLabel('Tên nhóm').fill('Nhóm hành lang');
  const choicesInGroup = groupForm.getByRole('group', { name: 'Điểm đích trên bản đồ' });
  await expect(choicesInGroup.getByRole('checkbox', { name: /Điểm trên bản đồ B|Điểm không tiếp cận/ })).toHaveCount(0);
  await choicesInGroup.getByRole('checkbox', { name: /Điểm chưa gắn phòng/ }).check();
  await groupForm.getByRole('searchbox', { name: 'Tìm điểm đích trong bản đồ' }).fill('diem ngoai cua');
  await expect(choicesInGroup.getByRole('checkbox')).toHaveCount(1);
  await choicesInGroup.getByRole('checkbox', { name: /Điểm ngoài cửa/ }).check();
  await groupForm.getByText('Đổi thứ tự điểm đã chọn', { exact: true }).click();
  await button(groupForm, 'Đưa lên: Điểm ngoài cửa').click();
  await expect(budget(groupForm)).toHaveValue('10');
  await budget(groupForm).fill('31');
  await expect(button(groupForm, 'Lưu nhóm')).toBeDisabled();
  await budget(groupForm).fill('10');
  const priorGroupWrites = writes.length;
  await button(groupForm, 'Lưu nhóm').click();
  await expect(button(region, /Nhóm hành lang/)).toBeVisible();
  assert.equal(writes.length, priorGroupWrites + 1, 'Group and members are created together');
  assert.deepEqual(lastWrite('POST', 'endpoint-groups/with-members'), {
    mapId: 'a', groupCode: 'HALL', groupName: 'Nhóm hành lang', selectionPolicy: 'PRIORITY',
    allowFallback: true, active: true, roomId: null, endpointIds: ['outside', 'unassigned'],
    fallbackTrigger: 'ON_PATH_UNAVAILABLE', pathSearchBudgetSec: 10,
  });
  await expect(region.getByRole('row', { name: /Điểm ngoài cửa/ }).getByRole('cell', { name: '1', exact: true })).toBeVisible();
  await expect(region.getByRole('row', { name: /Điểm chưa gắn phòng/ }).getByRole('cell', { name: '2', exact: true })).toBeVisible();
  await button(region, 'Chỉnh sửa nhóm').click();
  await expect(budget(groupForm)).toHaveValue('10');
  await budget(groupForm).fill('15');
  await groupForm.getByLabel('Tên nhóm').fill('Nhóm hành lang phía đông');
  await button(groupForm, 'Lưu nhóm').click();
  await expect(button(region, /Nhóm hành lang phía đông/)).toBeVisible();
  const updatedGroup = lastWrite('PUT', 'endpoint-groups/created');
  assert.equal(updatedGroup.groupName, 'Nhóm hành lang phía đông');
  assert.equal(updatedGroup.pathSearchBudgetSec, 15);
  assert.equal(updatedGroup.fallbackTrigger, 'ON_PATH_UNAVAILABLE');
  await expect(region.getByText('15 giây', { exact: true })).toBeVisible();

  await button(region, 'Thêm thành viên').click();
  const memberForm = form('Thành viên nhóm');
  const choices = memberForm.getByLabel('Điểm đích', { exact: true });
  await expect(choices.locator('option[value="foreign"]')).toHaveCount(0);
  await choices.selectOption('hallway');
  await button(memberForm, 'Lưu thành viên').click();
  const memberRow = region.getByRole('row', { name: /Điểm hành lang/ });
  await expect(memberRow).toBeVisible();
  assert.deepEqual(lastWrite('POST', 'endpoint-group-members'), {
    endpointGroupId: 'created', endpointId: 'hallway', sequenceNo: 3, active: true,
  });
  await button(memberRow, 'Chỉnh sửa').click();
  await memberForm.getByLabel('Thứ tự ưu tiên').fill('4');
  rejectMemberEdit = true;
  await button(memberForm, 'Lưu thành viên').click();
  await expect(page.locator('.mar-toast').filter({ hasText: 'Không lưu được' })).toBeVisible();
  assert.equal(members.find(item => item.endpointGroupId === 'created' && item.endpointId === 'hallway').sequenceNo, 3);
  await button(memberForm, 'Lưu thành viên').click();
  await expect(memberForm).toHaveCount(0);
  await expect(memberRow.getByRole('cell', { name: '4', exact: true })).toBeVisible();
  assert.equal(lastWrite('PUT', 'endpoint-group-members/created/hallway').sequenceNo, 4);
  await button(memberRow, 'Tắt thành viên').click();
  await confirmChange('Tạm đóng lối đi.');
  assert.equal(lastWrite('DELETE', 'endpoint-group-members/created/hallway').reason, 'Tạm đóng lối đi.');
  await expect(memberRow).toContainText('Đã tắt');
  await button(memberRow, 'Chỉnh sửa').click();
  await memberForm.getByLabel('Thành viên hoạt động').check();
  await button(memberForm, 'Lưu thành viên').click();
  await expect(memberForm).toHaveCount(0);
  assert.equal(lastWrite('PUT', 'endpoint-group-members/created/hallway').active, true);
  await expect(memberRow).toContainText('Đang bật');

  await button(region, 'Tắt nhóm').click();
  await confirmChange('Tạm dừng phục vụ.');
  assert.equal(lastWrite('POST', 'endpoint-groups/created/deactivate').reason, 'Tạm dừng phục vụ.');
  await openGroups();
  await region.getByLabel('Lọc trạng thái nhóm').selectOption('inactive');
  await region.getByLabel('Tìm nhóm').fill('hanh lang');
  await expect(button(region, /Nhóm ban đầu/)).toHaveCount(0);
  await button(region, /Nhóm hành lang phía đông/).click();
  await button(region, 'Bật nhóm').click();
  await confirmChange('Phục vụ trở lại.');
  assert.equal(lastWrite('POST', 'endpoint-groups/created/activate').reason, 'Phục vụ trở lại.');
  await region.getByLabel('Lọc trạng thái nhóm').selectOption('all');
  await expect(button(region, 'Tắt nhóm')).toBeVisible();

  withMembersUnavailable = true;
  async function chooseGroupPoints(code, name) {
    await button(region, 'Tạo nhóm').click();
    await expect(groupForm.getByLabel('Kiểu nhóm', { exact: true })).toHaveValue('pair');
    const primary = groupForm.getByLabel('Điểm chính', { exact: true });
    const fallback = groupForm.getByLabel('Điểm dự phòng', { exact: true });
    await expect(primary.locator('option[value="foreign"], option[value="blocked"]')).toHaveCount(0);
    await primary.selectOption('inside');
    await expect(fallback.locator('option[value="inside"]')).toHaveJSProperty('disabled', true);
    await groupForm.getByLabel('Mã nhóm').fill(code);
    await groupForm.getByLabel('Tên nhóm').fill(name);
    await expect(button(groupForm, 'Lưu nhóm')).toBeDisabled();
    await fallback.selectOption('outside');
  }

  await chooseGroupPoints('INLINE', 'Nhóm lưu tại chỗ');
  const beforeFallback = writes.length;
  await button(groupForm, 'Lưu nhóm').click();
  await expect(groupForm).toHaveCount(0);
  await expect(region.getByRole('heading', { name: 'Nhóm lưu tại chỗ', exact: true })).toBeVisible();
  const fallbackWrites = writes.slice(beforeFallback);
  assert.deepEqual(fallbackWrites.map(({ method, path }) => `${method} ${path}`), [
    'POST /api/v1/endpoint-groups/with-members', 'POST /api/v1/endpoint-groups',
    'POST /api/v1/endpoint-group-members', 'POST /api/v1/endpoint-group-members', 'POST /api/v1/endpoint-groups/inline/activate',
  ]);
  assert.equal(fallbackWrites[1].body.active, false);
  assert.equal(fallbackWrites[1].body.roomId, null);
  assert.equal(fallbackWrites[1].body.selectionPolicy, 'PRIORITY');
  assert.equal(fallbackWrites[1].body.allowFallback, true);
  assert.ok(!Object.hasOwn(fallbackWrites[1].body, 'endpointIds'));
  assert.deepEqual(fallbackWrites.slice(2, 4).map(write => write.body), [
    { endpointGroupId: 'inline', endpointId: 'inside', sequenceNo: 1, active: true },
    { endpointGroupId: 'inline', endpointId: 'outside', sequenceNo: 2, active: true },
  ]);
  assert.equal(groups.find(group => group.endpointGroupId === 'inline').active, true);
  await expect(region.getByRole('row', { name: /Điểm trong phòng/ })).toContainText('Điểm chính');
  await expect(region.getByRole('row', { name: /Điểm ngoài cửa/ })).toContainText('Điểm dự phòng');

  await chooseGroupPoints('RESUMED', 'Nhóm cần lưu tiếp');
  loseMemberResponse = true;
  await button(groupForm, 'Lưu nhóm').click();
  await expect(groupForm.getByRole('alert')).toContainText('Chưa hoàn tất lưu nhóm và các điểm đích');
  await expect(groupForm.getByRole('status')).toContainText('0/2 điểm đích');
  await expect(groupForm.getByLabel('Mã nhóm')).toBeDisabled();
  assert.equal(groups.find(group => group.endpointGroupId === 'resumed').active, false);
  assert.equal(members.filter(member => member.endpointGroupId === 'resumed').length, 1);
  const beforeResume = writes.length;
  await button(groupForm, 'Lưu tiếp điểm đích').click();
  await expect(groupForm).toHaveCount(0);
  await expect(region.getByRole('heading', { name: 'Nhóm cần lưu tiếp', exact: true })).toBeVisible();
  assert.deepEqual(writes.slice(beforeResume).map(write => write.path), [
    '/api/v1/endpoint-group-members', '/api/v1/endpoint-groups/resumed/activate',
  ]);
  assert.deepEqual(writes[beforeResume].body, { endpointGroupId: 'resumed', endpointId: 'outside', sequenceNo: 2, active: true });
  assert.equal(groups.find(group => group.endpointGroupId === 'resumed').active, true);

  await expect(button(region, 'Tạo cặp điểm cho phòng')).toHaveCount(0);
  await button(region, /Cặp điểm lễ tân/).click();
  await expect(region.getByText('Lễ tân · Nhóm mặc định', { exact: true })).toBeVisible();
  await expect(region.getByText('20 giây', { exact: true })).toBeVisible();
  await mkdir('.workstation-build/group-qa', { recursive: true });
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    await region.screenshot({ path: '.workstation-build/group-qa/groups-' + width + '.png' });
  }
  const fallbackRow = region.getByRole('row', { name: /Điểm ngoài cửa/ });
  await expect(fallbackRow).toContainText('Điểm dự phòng');
  await button(fallbackRow, 'Tắt thành viên').click();
  await confirmChange('Tạm đóng cửa phụ.');
  await expect(fallbackRow).toContainText('Đã tắt');
  await expect(region.getByText(/Để sử dụng cặp điểm/)).toBeVisible();

  const details = region.getByRole('region', { name: 'Chi tiết nhóm' });
  const deleteDialog = page.getByRole('dialog', { name: 'Xóa vĩnh viễn nhóm điểm đích' });
  const confirmDelete = button(deleteDialog, 'Xóa vĩnh viễn');
  const deleteReason = deleteDialog.getByLabel('Lý do xóa', { exact: true });
  const beforeDelete = writes.length;
  await button(details, 'Xóa vĩnh viễn').click();
  await expect(deleteDialog).toContainText('Cặp điểm lễ tân · PAIR');
  await expect(deleteDialog).toContainText('Có phòng đang dùng nhóm này làm nhóm mặc định.');
  await expect(confirmDelete).toBeDisabled();
  await button(deleteDialog, 'Hủy').click();
  assert.equal(writes.length, beforeDelete);

  await button(region, /Nhóm thứ hai/).click();
  await button(details, 'Xóa vĩnh viễn').click();
  await expect(deleteReason).toBeEnabled();
  await deleteReason.fill('    ');
  await expect(confirmDelete).toBeDisabled();
  await deleteReason.fill('  Nhóm thử không còn sử dụng.  ');
  const hall = rooms.find(room => room.roomId === 'hall');
  hall.defaultEndpointGroupId = 'second';
  await confirmDelete.click();
  await expect(deleteDialog).toContainText('Có phòng đang dùng nhóm này làm nhóm mặc định.');
  await expect(confirmDelete).toBeDisabled();
  await expect(button(region, /Nhóm thứ hai/)).toBeVisible();

  hall.defaultEndpointGroupId = null;
  await button(deleteDialog, 'Kiểm tra lại').click();
  await expect(confirmDelete).toBeEnabled();
  await confirmDelete.click();
  await expect(deleteDialog).toHaveCount(0);
  assert.deepEqual(lastWrite('DELETE', 'endpoint-groups/second/force'), { reason: 'Nhóm thử không còn sử dụng.' });
  assert.equal(writes.length, beforeDelete + 2);
  await expect(button(region, /Nhóm thứ hai/)).toHaveCount(0);
  assert.equal(members.some(member => member.endpointGroupId === 'second'), false);
  await button(region, /Nhóm ban đầu/).click();
  await expect(details.getByText('Điểm trong phòng', { exact: true })).toBeVisible();
  await page.reload();
  await expect(region).toBeVisible();
  await expect(button(region, /Nhóm thứ hai/)).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log('PASS: group creation and membership, room fallback pairs, and permanent deletion with dependency checks. APIs mocked.');
} finally {
  await browser.close();
}
