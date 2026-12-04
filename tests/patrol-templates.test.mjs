import test from 'node:test';
import assert from 'node:assert/strict';
import { createPatrolJob, loadPatrolWorkflows, patrolApi, patrolDispatchApi } from '../src/features/patrol/patrolApi.js';
import { dispatchFixedPatrol } from '../src/features/patrol/dispatchFixedPatrol.js';
import {
  isPatrolPriority, patrolHoldSummary, patrolJobCheckpoints, patrolRoute,
  patrolTemplateCount, patrolTemplateErrors, patrolTemplateInputs,
} from '../src/features/patrol/patrolModel.js';

const sizes = Array.from({ length: 9 }, (_, index) => ({
  available: true, checkpointCount: index + 3, workflowId: 'template',
}));
const workflow = {
  workflowId: 'template', workflowCode: 'WF_PATROL_TEMPLATE_V5', workflowName: 'Tuần tra linh hoạt',
  serviceType: 'PATROL', status: 'PUBLISHED', acceptsNewJobs: true,
  inputUiJson: { patrol_template: { version: 5, checkpointCount: 11 } },
};
const endpoints = ['a', 'b'].map(endpointId => ({ endpointId, mapId: 'map', roomId: 'room', active: true, accessible: true, yawRad: 0 }));
const catalog = {
  maps: [{ mapId: 'map', status: 'ACTIVE' }], endpoints, rooms: [{ roomId: 'room', active: true }],
  groups: [{ endpointGroupId: 'group', roomId: 'room', active: true, mapId: 'map', selectionPolicy: 'PRIORITY', allowFallback: true, fallbackRadiusM: 1 }],
  members: endpoints.map(({ endpointId }, index) => ({ endpointGroupId: 'group', endpointId, mapId: 'map', sequenceNo: 1 + index, active: true })),
};
const draft = {
  checkpointCount: 3, mapId: 'map', repeatCount: '0', maxSpeedMps: '0.35',
  checkpoints: [{ endpointId: 'b' }, { targetType: 'group', endpointGroupId: 'group' }, { endpointId: 'a' }],
};

test('the template catalog keeps all nine sizes without overwriting the shared workflow metadata', async t => {
  t.mock.method(patrolApi, 'listTemplates', async () => [...sizes].reverse());
  t.mock.method(patrolApi, 'listPublished', async () => ({ content: [{ ...workflow, inputUiJson: null }], last: true }));
  t.mock.method(patrolApi, 'listWorkflows', async () => ({ content: [workflow], last: true }));
  const catalog = await loadPatrolWorkflows();
  assert.deepEqual(catalog.templates, sizes);
  assert.equal(catalog.published.length, 1);
  assert.deepEqual(catalog.published[0].inputUiJson, workflow.inputUiJson);
  assert.deepEqual(catalog.published[0].templateSizes, sizes.map(slot => slot.checkpointCount));
  assert.equal(catalog.templateError, '');
  assert.equal(catalog.publishedError, '');
});

test('a successful template index remains usable when both workflow lists fail', async t => {
  const fail = async () => { throw new Error('offline'); };
  t.mock.method(patrolApi, 'listPublished', fail);
  t.mock.method(patrolApi, 'listWorkflows', fail);
  const templates = t.mock.method(patrolApi, 'listTemplates', async () => [
    { available: false, checkpointCount: 3, workflowId: null }, ...sizes.slice(1),
  ]);
  const partial = await loadPatrolWorkflows();
  assert.equal(partial.metadataMissing, true);
  assert.ok(partial.publishedError);
  assert.equal(partial.templateError, '');
  assert.deepEqual(partial.published.map(item => item.workflowId), ['template']);
  assert.equal(patrolTemplateCount(partial.published[0]), 4);
  assert.equal(partial.published[0].inputUiJson, undefined);
  templates.mock.mockImplementation(async () => []);
  assert.equal((await loadPatrolWorkflows()).templateError, '');
  templates.mock.mockImplementation(async () => [{ available: true, checkpointCount: 3 }]);
  const invalid = await loadPatrolWorkflows();
  assert.ok(invalid.templateError);
  assert.equal(invalid.legacyTemplatesUnavailable, false);
  assert.deepEqual(invalid.published, []);
  templates.mock.mockImplementation(async () => { throw Object.assign(new Error('not found'), { status: 404 }); });
  const legacy = await loadPatrolWorkflows();
  assert.ok(legacy.templateError);
  assert.equal(legacy.legacyTemplatesUnavailable, true);
});

test('template inputs enforce exclusive destinations, preserve order, continuous repeat and speed', () => {
  assert.deepEqual(patrolTemplateErrors(draft, catalog), []);
  assert.deepEqual(patrolTemplateInputs(draft), {
    map_id: 'map', checkpoints: [{ endpoint_id: 'b' }, { endpoint_group_id: 'group' }, { endpoint_id: 'a' }],
    patrol_repeat_count: 0, max_speed_mps: .35,
  });
  for (const invalid of [{}, { endpointId: 'a', endpointGroupId: 'group' }]) {
    assert.ok(patrolTemplateErrors({ ...draft, checkpoints: [invalid, ...draft.checkpoints.slice(1)] }, catalog).length);
  }
  for (const invalid of [{ repeatCount: '' }, { repeatCount: 1.1 }, { repeatCount: 1001 }, { maxSpeedMps: .351 }]) {
    assert.ok(patrolTemplateErrors({ ...draft, ...invalid }, catalog).length);
  }
  for (const priority of [0, '0', 5, '10']) assert.equal(isPatrolPriority(priority), true);
  for (const priority of ['', ' ', null, true, 1.5, -1, 11]) assert.equal(isPatrolPriority(priority), false);
});

test('dynamic workflows preview the bound checkpoint count and observation behavior of their version', () => {
  const inputs = patrolTemplateInputs(draft);
  for (const [version, expectedWindow] of [[5, null], [4, 1.5], [3, 3]]) {
    const metadata = { version, checkpointCount: version === 3 ? 3 : 11 };
    const route = patrolRoute({ ...workflow, inputUiJson: { patrol_template: metadata } }, endpoints, inputs, catalog);
    assert.equal(route.checkpointCount, 3);
    assert.equal(route.checkpoints[0].windowSec, expectedWindow);
    assert.equal(route.continuous, true);
    assert.deepEqual(route.issues, []);
  }
  const checkpoints = patrolJobCheckpoints({
    job: { inputJson: inputs, status: 'RUNNING' },
    steps: [{ stepTypeSnapshot: 'MOVE', stepCodeSnapshot: 'MOVE_1', status: 'SUCCEEDED' }],
  }, catalog);
  assert.equal(checkpoints[0].phase, 'Đã đến điểm');
  assert.equal(checkpoints[1].phase, 'Chờ thực hiện');
  const holds = patrolHoldSummary({ holds: [{ source: 'FALL_OBSERVATION' }, { source: 'RESTRICTED_ALERT' }] });
  assert.deepEqual(holds.labels, ['Đang xác minh dấu hiệu ngã', 'Đang kiểm tra cảnh báo khu vực hạn chế']);
});

test('fixed direct dispatch keeps the original idempotency key, navigation session and priority on retry', async t => {
  const calls = [];
  const failed = new Error('network');
  const lookup = t.mock.method(patrolApi, 'findJob', async () => null);
  t.mock.method(patrolApi, 'createJob', async (workflowId, body, key) => {
    calls.push({ workflowId, body, key });
    if (calls.length === 1) throw failed;
    return { jobId: 'job' };
  });
  let saved;
  const save = attempt => { saved = attempt; };
  const context = { workflow, robotId: 'robot', mapId: 'map', navigationSessionId: 'nav', priority: '10' };
  await assert.rejects(dispatchFixedPatrol(null, { ...context, priority: 11 }, save), /0 đến 10/);
  await assert.rejects(dispatchFixedPatrol(null, context, save), failed);
  assert.equal(lookup.mock.callCount(), 0);
  assert.equal((await dispatchFixedPatrol(saved, { ...context, navigationSessionId: 'other', priority: 0 }, save)).jobId, 'job');
  assert.equal(lookup.mock.callCount(), 1);
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0].body, { robotId: 'robot', mapId: 'map', navigationSessionId: 'nav', inputs: {}, priority: 10 });
  assert.match(calls[0].key, /^PATROL_/);
});

test('a rejected modern job never creates a schedule; the legacy fallback probes before any write', async t => {
  const missing = Object.assign(new Error('not found'), { status: 404 });
  const job = t.mock.method(patrolApi, 'createJob', async () => { throw missing; });
  const lookup = t.mock.method(patrolApi, 'findJob', async () => { throw missing; });
  const findSchedule = t.mock.method(patrolDispatchApi, 'find', async () => null);
  const schedule = t.mock.method(patrolDispatchApi, 'create', async () => ({ scheduleId: 's', status: 'PAUSED' }));
  t.mock.method(patrolDispatchApi, 'activate', async () => ({ scheduleId: 's', status: 'ACTIVE' }));
  const context = { workflow, robotId: 'robot', mapId: 'map', navigationSessionId: 'nav', priority: 9 };
  let saved;
  const save = attempt => { saved = attempt; };
  await assert.rejects(dispatchFixedPatrol(null, context, save), missing);
  assert.equal(lookup.mock.callCount(), 0);
  await assert.rejects(dispatchFixedPatrol(saved, { ...context, legacyTemplatesUnavailable: true }, save), missing);
  assert.equal(findSchedule.mock.callCount(), 0);
  const legacy = await dispatchFixedPatrol(null, { ...context, legacyTemplatesUnavailable: true }, save);
  assert.equal(lookup.mock.callCount(), 2);
  assert.equal(job.mock.callCount(), 1);
  assert.equal(schedule.mock.callCount(), 1);
  assert.equal(legacy.body.priority, 9);
  assert.equal(legacy.body.timezone, 'Asia/Ho_Chi_Minh');
  assert.deepEqual(legacy.body.inputTemplateJson, {});
  assert.equal(legacy.status, 'ACTIVE');
});

test('job, schedule and manual control requests use their separate backend contracts', async t => {
  const calls = [];
  const inputs = patrolTemplateInputs(draft);
  const input = { robotId: 'robot', mapId: 'map', navigationSessionId: 'nav', inputs, priority: 0 };
  globalThis.localStorage = globalThis.sessionStorage = { getItem: () => null };
  t.after(() => { delete globalThis.localStorage; delete globalThis.sessionStorage; });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ path: new URL(url, 'http://localhost').pathname, options, body: JSON.parse(options.body) });
    return Response.json({ jobId: 'job', scheduleId: 'schedule' });
  });
  await createPatrolJob({ workflowId: 'template', body: input, key: 'PATROL_retry' }, () => {});
  await patrolApi.createSchedule({
    workflowId: 'template', robotId: 'robot', scheduleCode: 'sched', scheduleName: 'Tuần tra',
    scheduleType: 'INTERVAL', timezone: 'Asia/Ho_Chi_Minh', startsAt: '2026-12-10T01:00:00Z',
    intervalSec: 60, inputTemplateJson: inputs, priority: 10, misfirePolicy: 'FIRE_ONCE',
  });
  await patrolApi.suspendJob('job', 'Đang hỗ trợ bệnh nhân');
  await patrolApi.resumeJob('job', 'Đã hoàn tất hỗ trợ');
  assert.deepEqual(calls.map(item => item.path), ['/api/v1/workflows/template/jobs', '/api/v1/schedules', '/api/v1/jobs/job/suspend', '/api/v1/jobs/job/resume']);
  assert.ok(calls.every(item => item.options.method === 'POST'));
  assert.equal(calls[0].options.headers.get('Idempotency-Key'), 'PATROL_retry');
  assert.deepEqual(calls[0].body, input);
  assert.equal(calls[1].body.timezone, 'Asia/Ho_Chi_Minh');
  assert.deepEqual(calls[1].body.inputTemplateJson, inputs);
  assert.equal(Object.hasOwn(calls[1].body, 'navigationSessionId'), false);
  assert.equal(Object.hasOwn(calls[1].body.inputTemplateJson, 'navigation_session_id'), false);
  assert.deepEqual(calls.slice(2).map(item => item.body), [{ reason: 'Đang hỗ trợ bệnh nhân' }, { reason: 'Đã hoàn tất hỗ trợ' }]);
});
