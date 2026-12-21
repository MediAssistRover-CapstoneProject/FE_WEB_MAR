import test from 'node:test';
import assert from 'node:assert/strict';
import { restrictedAlertType } from '../src/features/monitoring/monitoringModel.js';
import { filterActiveIncidents, hasIncidentResponder, incidentSource } from '../src/features/operations/emergencyCenter.js';
import { normalizeRestrictedAlert, loadRestrictedActive, loadRestrictedHistory, loadCombinedHistory } from '../src/features/operations/restrictedIncidents.js';

const time = minute => new Date(Date.UTC(2026, 11, 1, 8, minute)).toISOString();
function alert(minute, status = 'OPEN', data = {}) {
  return {
    alertId: String(minute), status, severity: 'WARNING', notificationType: restrictedAlertType,
    createdAt: time(minute), rowVersion: 1, recipients: [],
    dataJson: { zone_id: 'zone', zone_name: 'Kho thuốc', robot_id: 'robot', map_id: 'map',
      detection_event_id: 'event', detected_at: time(minute), ...data },
  };
}
function feed(rows, calls = []) {
  return async query => {
    calls.push(query);
    const { status, page, size } = query;
    assert.ok(size <= 100);
    const stream = rows.filter(row => row.status === status);
    return { content: stream.slice(page * size, (page + 1) * size), totalElements: stream.length, totalPages: Math.ceil(stream.length / size) };
  };
}

test('only patrol detections become incidents and the original alert stays available for actions', () => {
  assert.equal(normalizeRestrictedAlert(alert(1, 'OPEN', { detection_event_id: undefined })), null);
  assert.equal(normalizeRestrictedAlert({ ...alert(2), notificationType: 'SOS' }), null);
  const raw = alert(3, 'ACKNOWLEDGED', { detected_at: time(2) });
  raw.recipients = [{ accountId: 'phone', channel: 'SMS' }, { accountId: 'duty', channel: 'WEB' },
    { accountId: 'admin', channel: 'WEB', acknowledgedAt: time(4) }];
  const row = normalizeRestrictedAlert(raw);
  assert.equal(row.alert, raw);
  assert.equal(row.incidentId, 'zone:3');
  assert.equal(row.incidentType, restrictedAlertType);
  assert.equal(incidentSource(row), 'Người vào vùng cấm');
  assert.equal(row.occurredAt, time(2));
  assert.equal(row.zoneName, 'Kho thuốc');
  assert.equal(row.robotId, 'robot');
  assert.equal(row.status, 'IN_PROGRESS');
  assert.equal(row.sosResponderAccountId, 'duty');
  assert.equal(row.acknowledgedByAccountId, 'admin');
  assert.equal(row.acknowledgedAt, time(4));
  assert.equal(hasIncidentResponder(row), true);
  assert.equal(filterActiveIncidents([row], { type: restrictedAlertType, mapId: 'map' }, 'handling').length, 1);
  assert.equal(hasIncidentResponder(normalizeRestrictedAlert(alert(1))), false);
});

test('active feed reads all pages, rejects unrelated workflow alerts and de-duplicates concurrent acknowledgements', async () => {
  const calls = [];
  const raw = Array.from({ length: 102 }, (_, i) => alert(i));
  raw.push(alert(103, 'OPEN', { detection_event_id: null }), { ...alert(0, 'ACKNOWLEDGED'), rowVersion: 2 });
  const results = await loadRestrictedActive(feed(raw, calls));
  assert.equal(results.length, 102);
  assert.equal(results.find(row => row.incidentId === 'zone:0').status, 'IN_PROGRESS');
  assert.equal(calls.length, 3);
  assert.ok(calls.every(query => query.type === restrictedAlertType));
  assert.deepEqual(new Set(calls.map(query => query.status)), new Set(['OPEN', 'ACKNOWLEDGED']));
});

test('zone map and outcome filters apply to both terminal streams with correct counts across page boundaries', async () => {
  const raw = Array.from({ length: 105 }, (_, i) => alert(i, 'RESOLVED', { map_id: 'other' }));
  const falseAlarm = { review_outcome: 'FALSE_ALARM', review_reason: 'Nhân viên trực', reviewed_by: 'admin' };
  raw.push(alert(108, 'RESOLVED', falseAlarm), alert(109, 'CLOSED', falseAlarm), alert(110, 'CLOSED'), alert(111, 'RESOLVED'));
  const calls = [];
  const filters = { mapId: 'map', status: 'FALSE_ALARM', severity: 'WARNING', from: '2026-12-01', to: '2026-12-01' };
  const results = await loadRestrictedHistory(feed(raw, calls), filters, 1, 1);
  assert.equal(results.totalElements, 2);
  assert.equal(results.totalPages, 2);
  assert.equal(results.content[0].incidentId, 'zone:108');
  assert.equal(results.content[0].resolvedByAccountId, 'admin');
  assert.equal(results.content[0].resolutionNote, falseAlarm.review_reason);
  assert.ok(calls.every(q => q.type === restrictedAlertType && q.severity === 'WARNING' && !('mapId' in q)));
  assert.equal(calls[0].from, new Date(2026, 11, 1).toISOString());
  assert.equal(calls[0].to, new Date(2026, 11, 2).toISOString());
  const done = await loadRestrictedHistory(feed(raw), { ...filters, status: 'CLOSED' }, 0);
  assert.deepEqual(done.content.map(row => row.incidentId), ['zone:111', 'zone:110']);
});

test('history merges sources in chronological order with bounded requests even beyond the API page limit', async () => {
  const incidents = [], alerts = [];
  for (let i = 1000; i > 0; i--) {
    if (i % 2) alerts.push(alert(i, i % 4 === 1 ? 'RESOLVED' : 'CLOSED'));
    else incidents.push({ incidentId: String(i), status: i % 4 === 0 ? 'CLOSED' : 'FALSE_ALARM', occurredAt: time(i) });
  }
  for (const page of [0, 1, 10]) {
    const calls = [];
    const result = await loadCombinedHistory(feed(incidents, calls), feed(alerts, calls), {}, page, 10);
    assert.equal(result.totalElements, 1000);
    assert.equal(result.totalPages, 100);
    assert.deepEqual(result.content.map(row => row.occurredAt), Array.from({ length: 10 }, (_, i) => time(1000 - page * 10 - i)));
    assert.equal(calls.length, page < 10 ? 4 : 8);
  }
});

test('generic workflow rows do not displace real detection reviews or leak into their counts', async () => {
  const raw = [alert(3, 'RESOLVED', { detection_event_id: null }), alert(2, 'RESOLVED'), alert(1, 'RESOLVED')];
  const result = await loadRestrictedHistory(feed(raw), {}, 0, 1);
  assert.equal(result.totalElements, 2);
  assert.equal(result.content[0].incidentId, 'zone:2');
});

test('staff and source-specific searches avoid irrelevant APIs and a partial failure never hides SOS or fall history', async () => {
  const incidentFeed = feed([{ incidentId: 'sos', status: 'CLOSED', occurredAt: time(1) }]);
  const unavailable = async () => { throw Error('Unavailable'); };
  const zone = { type: restrictedAlertType };
  const calls = [];
  assert.equal((await loadCombinedHistory(incidentFeed, null, {}, 0)).totalElements, 1);
  assert.equal((await loadCombinedHistory(incidentFeed, null, zone, 0)).totalElements, 0);
  assert.equal((await loadCombinedHistory(incidentFeed, feed([], calls), { type: 'SOS' }, 0)).totalElements, 1);
  assert.equal((await loadCombinedHistory(feed([], calls), feed([alert(2, 'CLOSED')]), zone, 0)).totalElements, 1);
  assert.equal(calls.length, 0);
  const partial = await loadCombinedHistory(incidentFeed, unavailable, {}, 0);
  assert.equal(partial.zoneError, true);
  assert.equal(partial.content[0].incidentId, 'sos');
  await assert.rejects(loadCombinedHistory(incidentFeed, unavailable, zone, 0), /Unavailable/);
  await assert.rejects(loadRestrictedActive(async () => ({})), /định dạng/);
});
