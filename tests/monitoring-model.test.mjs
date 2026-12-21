import assert from 'node:assert/strict';
import test from 'node:test';
import { alertSignature, auditActors, availableAlertActions, breakdownTarget, dateQuery, evidenceUrl, localDay, newerAlert, notificationLabels, presetRange, restrictedAlertType, restrictedAlertsUrl } from '../src/features/monitoring/monitoringModel.js';
import { applyAlertAction } from '../src/features/monitoring/monitoringApi.js';
import { notificationEntry, notificationKey } from '../src/features/monitoring/notificationHistory.js';
import { notificationDetailPath } from '../src/app/router/screenRoutes.js';

const admin = { account: { accountId: 'admin', role: 'ADMIN' }, tokens: { accessToken: 'fixture' } };
const staff = { account: { accountId: 'staff', role: 'STAFF' }, tokens: { accessToken: 'fixture' } };
const alert = { alertId: 'alert', status: 'OPEN', rowVersion: 1, requireAck: true, recipients: [{ accountId: 'admin' }] };
test('report presets respect the Vietnamese calendar across UTC midnight and leap days', () => {
  assert.equal(localDay(new Date('2026-11-10T18:00:00Z')), '2026-11-11');
  assert.deepEqual(presetRange(7, new Date('2026-11-10T18:00:00Z')), { from: '2026-11-05', to: '2026-11-11' });
  assert.deepEqual(presetRange(1, new Date('2024-02-28T18:00:00Z')), { from: '2024-02-29', to: '2024-02-29' });
});
test('date filters include complete local days and never send blank optional filters', () => {
  assert.deepEqual(dateQuery({ from: '2026-11-11', to: '2026-11-11', status: '' }, { required: true }), { from: '2026-11-10T17:00:00.000Z', to: '2026-11-11T16:59:59.999Z' });
  assert.deepEqual(dateQuery({ from: '', to: '', type: '' }), {});
  assert.throws(() => dateQuery({}, { required: true }), /chọn đủ/);
  assert.throws(() => dateQuery({ from: '2026-11-12', to: '2026-11-11' }), /kết thúc/);
  assert.throws(() => dateQuery({ from: '2026-02-30' }), /chưa hợp lệ/);
  assert.throws(() => dateQuery({ from: '2026-14-11' }), /chưa hợp lệ/);
});
test('report ranges enforce backend limits before requesting analytics', () => {
  assert.throws(() => dateQuery({ from: '2025-01-01', to: '2026-11-11' }, { report: true }), /366/);
  assert.throws(() => dateQuery({ from: '2026-01-01', to: '2026-02-02', interval: 'HOUR' }, { report: true }), /31 ngày/);
  assert.equal(dateQuery({ from: '2026-01-01', to: '2026-01-31', interval: 'HOUR' }, { report: true }).interval, 'HOUR');
});
test('report ranges use an exclusive next-day boundary so the final millisecond is included', () => {
  const query = dateQuery({ from: '2026-11-11', to: '2026-11-11' }, { report: true, required: true });
  assert.equal(query.to, '2026-11-11T17:00:00.000Z');
  assert.ok(Date.parse('2026-11-11T16:59:59.999Z') < Date.parse(query.to));
});
test('alert actions follow OPEN -> ACKNOWLEDGED -> RESOLVED -> CLOSED', () => {
  assert.deepEqual(availableAlertActions(alert, admin), ['acknowledge']);
  assert.deepEqual(availableAlertActions({ ...alert, status: 'ACKNOWLEDGED', recipients: [{ accountId: 'admin', acknowledgedAt: '2026-11-11T00:00:00Z' }] }, admin), ['resolve']);
  assert.deepEqual(availableAlertActions({ ...alert, status: 'RESOLVED' }, admin), ['close']);
  assert.deepEqual(availableAlertActions({ ...alert, status: 'CLOSED' }, admin), []);
  assert.deepEqual(availableAlertActions({ ...alert, requireAck: false }, admin), []);
});
test('acknowledgements require the correct role, recipient and an unexpired window', () => {
  assert.deepEqual(availableAlertActions(alert, { ...admin, account: { ...admin.account, accountId: 'someone-else' } }), []);
  assert.deepEqual(availableAlertActions(alert, { ...admin, mode: 'demo' }), []);
  assert.deepEqual(availableAlertActions(alert, { ...admin, account: { role: 'ADMIN' } }), []);
  assert.deepEqual(availableAlertActions(alert, { ...admin, account: { accountId: 'admin', role: 'PATIENT' } }), []);
  assert.deepEqual(availableAlertActions({ ...alert, expiresAt: '2026-11-11T00:00:00Z' }, admin, null, Date.parse('2026-11-11T00:01:00Z')), []);
  assert.deepEqual(availableAlertActions(alert, staff), ['acknowledge'], 'staff access is scoped again by the backend');
});
test('incident prerequisites and workflow recovery cannot be bypassed through alert buttons', () => {
  const linked = { ...alert, incidentId: 'incident', status: 'ACKNOWLEDGED', recipients: [] };
  assert.deepEqual(availableAlertActions(linked, admin), []);
  assert.deepEqual(availableAlertActions(linked, admin, { incidentId: 'other', status: 'CLOSED' }), []);
  assert.deepEqual(availableAlertActions(linked, admin, { incidentId: 'incident', status: 'OPEN' }), []);
  assert.deepEqual(availableAlertActions(linked, admin, { incidentId: 'incident', status: 'RESOLVED' }), ['resolve']);
  assert.deepEqual(availableAlertActions({ ...linked, status: 'RESOLVED' }, admin, { incidentId: 'incident', status: 'RESOLVED' }), []);
  assert.deepEqual(availableAlertActions({ ...linked, status: 'RESOLVED' }, admin, { incidentId: 'incident', status: 'CLOSED' }), ['close']);
  assert.deepEqual(availableAlertActions({ ...alert, notificationType: 'WORKFLOW_FAILURE' }, admin), []);
});
test('unassigned routed SOS preserves the explicit admin triage exception', () => {
  const sos = { ...alert, incidentId: 'incident', recipients: [], expiresAt: '2026-01-01T00:00:00Z' };
  assert.deepEqual(availableAlertActions(sos, admin, { incidentId: 'incident', sosRoutingStatus: 'NO_ACTIVE_SHIFT', sosResponderAccountId: null }), ['acknowledge']);
  assert.deepEqual(availableAlertActions(sos, admin, { incidentId: 'incident', sosRoutingStatus: 'ASSIGNED', sosResponderAccountId: 'staff' }), []);
});

test('restricted-zone review actions respect the assigned staff member, unassigned admin and review state', () => {
  const restricted = {
    ...alert, notificationType: restrictedAlertType, recipients: [{ accountId: 'staff', channel: 'WEB' }],
    dataJson: { detection_event_id: 'event', routing_status: 'ASSIGNED' },
  };
  assert.deepEqual(availableAlertActions(restricted, staff), ['acknowledge', 'false-alarm']);
  assert.deepEqual(availableAlertActions(restricted, admin), ['false-alarm']);
  assert.deepEqual(availableAlertActions({ ...restricted, recipients: [{ accountId: 'other' }] }, staff), []);
  assert.deepEqual(availableAlertActions({ ...restricted, status: 'ACKNOWLEDGED', recipients: [] }, staff), []);
  assert.deepEqual(availableAlertActions({ ...restricted, status: 'RESOLVED', recipients: [] }, staff), []);
  const unassigned = { ...restricted, recipients: [], dataJson: { ...restricted.dataJson, routing_status: 'NO_ACTIVE_SHIFT' } };
  assert.deepEqual(availableAlertActions(unassigned, admin), ['acknowledge', 'false-alarm']);
  assert.deepEqual(availableAlertActions(unassigned, staff), []);
  assert.notEqual(alertSignature(unassigned), alertSignature({ ...unassigned, dataJson: { ...unassigned.dataJson, routing_status: 'ASSIGNED' } }));
  assert.deepEqual(availableAlertActions({ ...unassigned, expiresAt: '2020-01-01T00:00:00Z' }, admin), ['false-alarm']);
  for (const session of [admin, staff]) {
    assert.deepEqual(availableAlertActions({ ...restricted, status: 'ACKNOWLEDGED' }, session), ['resolve', 'false-alarm']);
    assert.deepEqual(availableAlertActions({ ...restricted, status: 'RESOLVED' }, session), ['close']);
    assert.deepEqual(availableAlertActions({ ...restricted, status: 'CLOSED' }, session), []);
    assert.deepEqual(availableAlertActions({ ...restricted, archivedAt: '2026-12-01' }, session), []);
  }
  assert.equal(notificationLabels[restrictedAlertType], 'Xâm nhập khu vực hạn chế');
  assert.equal(restrictedAlertsUrl(), '/admin/emergency-center?type=PATROL_RESTRICTED_INTRUSION&status=OPEN');
  const link = new URL(restrictedAlertsUrl('ACKNOWLEDGED', 'alert/1'), 'https://example.test');
  assert.equal(link.searchParams.get('status'), 'ACKNOWLEDGED');
  assert.equal(link.searchParams.get('alertId'), 'alert/1');
});

test('routed zone notifications use the emergency center and keep their original read key', () => {
  const row = { ...alert, notificationType: restrictedAlertType, dataJson: { detection_event_id: 'detection' } };
  for (const status of ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED', undefined]) {
    const entry = notificationEntry('alert', { ...row, status });
    assert.equal(entry.title, 'Người vào vùng cấm');
    assert.equal(notificationKey(entry), 'alert:alert');
    assert.equal(notificationDetailPath(entry), `/admin/emergency-center?type=PATROL_RESTRICTED_INTRUSION&status=${status || 'ALL'}&alertId=alert`);
  }
  const generic = notificationEntry('alert', { ...row, dataJson: {} });
  assert.equal(notificationDetailPath(generic), '/admin/alerts?status=ALL&alertId=alert');
  const dismissed = notificationEntry('alert', { ...row, status: 'RESOLVED',
    dataJson: { ...row.dataJson, review_outcome: 'FALSE_ALARM' } });
  assert.equal(dismissed.status, 'Báo nhầm');
});

test('a workflow notification using the restricted code keeps the generic alert lifecycle', () => {
  const generic = { ...alert, notificationType: restrictedAlertType, dataJson: { routing_status: 'NO_ACTIVE_SHIFT' } };
  assert.deepEqual(availableAlertActions(generic, admin), ['acknowledge']);
  assert.deepEqual(availableAlertActions({ ...generic, recipients: [] }, admin), []);
  assert.deepEqual(availableAlertActions({ ...generic, recipients: [] }, staff), ['acknowledge']);
  for (const session of [admin, staff]) {
    assert.deepEqual(availableAlertActions({ ...generic, status: 'ACKNOWLEDGED', requireAck: false }, session), ['resolve']);
    assert.deepEqual(availableAlertActions({ ...generic, status: 'RESOLVED' }, session), ['close']);
    assert.deepEqual(availableAlertActions({ ...generic, archivedAt: '2026-12-01' }, session), []);
  }
});

test('false alarm sends exactly a trimmed reason while acknowledgement and resolution send no body', async t => {
  globalThis.localStorage = globalThis.sessionStorage = { getItem: () => null };
  t.after(() => { delete globalThis.localStorage; delete globalThis.sessionStorage; });
  const writes = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    writes.push([new URL(url, 'http://localhost').pathname, options.method, options.body]);
    return Response.json({ alertId: 'a', status: 'RESOLVED' });
  });
  for (const reason of ['', ' abc ', 'a'.repeat(501)]) await assert.rejects(applyAlertAction('a', 'false-alarm', reason), /5 đến 500/);
  await applyAlertAction('a', 'acknowledge');
  await applyAlertAction('a', 'resolve');
  await applyAlertAction('a', 'false-alarm', '  Nhân viên được phép vào khu vực  ');
  assert.deepEqual(writes, [
    ['/api/v1/alerts/a/acknowledge', 'POST', undefined],
    ['/api/v1/alerts/a/resolve', 'POST', undefined],
    ['/api/v1/alerts/a/false-alarm', 'POST', JSON.stringify({ reason: 'Nhân viên được phép vào khu vực' })],
  ]);
});
test('newer alert versions and frozen intent protect against stale reads and changed recipients', () => {
  const newer = { ...alert, rowVersion: 3, status: 'ACKNOWLEDGED' };
  assert.equal(newerAlert(newer, alert), newer);
  assert.notEqual(alertSignature(alert), alertSignature({ ...alert, recipients: [{ accountId: 'other' }] }));
  assert.notEqual(alertSignature(alert), alertSignature({ ...alert, expiresAt: '2026-01-01T00:00:00Z' }));
});
test('audit actors include the current admin and observed admins as well as staff across pages', () => {
  const first = auditActors([], [{ accountId: 'staff', actorUsername: 'Nurse' }, { accountId: 'other-admin', actorUsername: 'Manager' }], admin.account);
  const next = auditActors(first, [{ accountId: 'third-admin', actorUsername: 'Director' }], admin.account);
  assert.deepEqual(new Set(next.map(row => row.accountId)), new Set(['admin', 'staff', 'other-admin', 'third-admin']));
});
test('evidence references never become executable or credential-bearing links', () => {
  assert.equal(evidenceUrl('/media/evidence.png', 'https://api.example.test'), 'https://api.example.test/media/evidence.png');
  for (const value of ['javascript:alert(1)', 'data:image/svg+xml,test', '//evil.test/image.png', 'opaque-evidence-id', 'https://user:secret@example.test/image.png']) assert.equal(evidenceUrl(value, 'https://api.example.test'), null);
});
test('report drill-down resolves backend codes to exact IDs and workflow versions', () => {
  const first = '11111111-1111-4111-8111-111111111111', second = '22222222-2222-4222-8222-222222222222';
  const versions = [{ workflowId: first, workflowCode: 'DELIVERY', versionNo: 1 }, { workflowId: second, workflowCode: 'DELIVERY', versionNo: 2 }];
  assert.equal(breakdownTarget({ key: 'DELIVERY', label: 'Delivery v1' }, versions, 'workflow'), first);
  assert.equal(breakdownTarget({ key: 'DELIVERY', label: 'Delivery' }, versions, 'workflow'), null);
  assert.equal(breakdownTarget({ key: 'MAR-01' }, [{ robotCode: 'MAR-01', robotId: first }], 'robot'), first);
  assert.equal(breakdownTarget({ key: 'UNASSIGNED' }, [], 'robot'), null);
});
