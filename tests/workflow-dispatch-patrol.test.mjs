import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchInputErrors } from '../src/features/workflows/dispatchModel.js';
import { fixedPatrolInfo, isPatrolDispatch, patrolInputErrors, patrolLimits, patrolSummary, preparePatrolInputs } from '../src/features/workflows/patrolDispatchInputs.js';

const uuid = n => '00000000-0000-4000-8000-00000000000' + n;
const mapId = uuid(1), endpointGroupId = uuid(2);
const target = { type: 'string', format: 'uuid' };
const workflow = {
  workflowCode: 'WF_PATROL_TEMPLATE_V5', serviceType: 'PATROL',
  inputUiJson: { patrol_template: { version: 5, checkpointCount: 11 } },
  inputSchemaJson: {
    required: ['map_id', 'checkpoints'],
    properties: {
      map_id: target, navigation_session_id: target,
      patrol_repeat_count: { type: 'integer', minimum: 0, maximum: 1000 },
      max_speed_mps: { type: 'number', minimum: .05, maximum: .35 },
      checkpoints: { type: 'array', minItems: 3, maxItems: 11, items: {
        type: 'object', additionalProperties: false, properties: { endpoint_id: target, endpoint_group_id: target },
      } },
    },
  },
  defaultInputsJson: { patrol_repeat_count: 1, max_speed_mps: .25 },
};
const catalog = {
  maps: [{ mapId, status: 'ACTIVE', mapName: 'Tầng 1' }],
  rooms: [{ roomId: 'room', active: true }],
  endpoints: [3, 4].map(n => ({ endpointId: uuid(n), mapId, endpointName: 'Điểm ' + n, roomId: 'room', active: true, accessible: true, yawRad: 0 })),
  groups: [{ endpointGroupId, mapId, roomId: 'room', groupName: 'Sảnh', active: true, selectionPolicy: 'PRIORITY', allowFallback: true, fallbackRadiusM: 1 }],
  members: [3, 4].map(n => ({ endpointGroupId, mapId, endpointId: uuid(n), sequenceNo: n - 2, active: true })),
};
const inputs = preparePatrolInputs(workflow, {
  map_id: mapId, navigation_session_id: uuid(5), patrol_repeat_count: 0,
  checkpoints: [{ endpoint_id: uuid(3) }, { endpoint_group_id: endpointGroupId }, { endpoint_id: uuid(4) }],
});

test('patrol editor only handles recognized templates, with fixed or bounded route length', () => {
  assert.equal(isPatrolDispatch(workflow), true);
  assert.deepEqual(patrolLimits(workflow), { min: 3, max: 11 });
  assert.deepEqual(preparePatrolInputs(workflow).checkpoints, [{}, {}, {}]);
  const fixed = { ...workflow, inputUiJson: { patrol_template: { version: 3, checkpointCount: 6 } } };
  assert.deepEqual(patrolLimits(fixed), { min: 6, max: 6 });
  const custom = { ...workflow, inputSchemaJson: { properties: { ...workflow.inputSchemaJson.properties, note: { type: 'string' } } } };
  assert.equal(isPatrolDispatch(custom), false);
  assert.deepEqual(preparePatrolInputs(custom, { note: 'test' }), { note: 'test' });
});

test('only legacy saved routes have a read-only map and loop count', () => {
  const saved = {
    ...workflow, inputUiJson: {}, defaultInputsJson: { map_id: mapId, patrol_repeat_count: 3 },
    inputSchemaJson: { properties: { map_id: target, patrol_repeat_count: { type: 'integer' } } },
  };
  assert.deepEqual(fixedPatrolInfo(saved, catalog), { mapId, active: true, summary: [['Bản đồ', 'Tầng 1'], ['Số vòng', '3']] });
  assert.equal(fixedPatrolInfo(saved, { maps: [] }).active, false);
  assert.equal(fixedPatrolInfo(workflow, catalog), null);
  assert.equal(fixedPatrolInfo({ ...saved, serviceType: 'CUSTOM' }, catalog), null);
});

test('route review resolves endpoint and group names, with no session binding in schedule inputs', () => {
  assert.equal('navigation_session_id' in inputs, false);
  assert.deepEqual(dispatchInputErrors(workflow, inputs, catalog), {});
  assert.deepEqual(patrolInputErrors(workflow, inputs, catalog), {});
  assert.deepEqual(patrolSummary(workflow, inputs, catalog), [
    ['Bản đồ', 'Tầng 1'], ['Điểm 1', 'Điểm 3'], ['Điểm 2', 'Sảnh · Điểm 3 → Điểm 4'],
    ['Điểm 3', 'Điểm 4'], ['Số vòng', 'Liên tục đến khi dừng'], ['Tốc độ tối đa', '0,25 m/s'],
  ]);
});

test('patrol dispatch rejects unavailable locations, missing points, mixed targets and invalid advanced values', () => {
  const errors = (patch, source = catalog) => patrolInputErrors(workflow, { ...inputs, ...patch }, source);
  assert.ok(errors({ map_id: uuid(9) }).map_id);
  assert.ok(errors({ checkpoints: [] }).checkpoints);
  assert.ok(errors({ checkpoints: Array(12).fill(inputs.checkpoints[0]) }).checkpoints);
  assert.ok(errors({}, { ...catalog, groups: [] }).point1);
  assert.ok(errors({}, { ...catalog, rooms: [] }).point0);
  assert.ok(errors({ checkpoints: [{ ...inputs.checkpoints[0], ...inputs.checkpoints[1] }, {}, {}] }).point0);
  assert.ok(errors({ checkpoints: [{}, {}, {}] }).point2);
  assert.ok(errors({ patrol_repeat_count: 1.5 }).patrol_repeat_count);
  assert.ok(errors({ max_speed_mps: .36 }).max_speed_mps);
});
