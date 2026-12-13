import { availablePatrolGroups, endpointAvailable, isManagedPatrol, patrolCheckpointLabel, patrolTemplateCount } from '../patrol/patrolModel.js';

// Only replace the JSON editor for the known patrol template contract.
const fields = new Set(['map_id', 'checkpoints', 'patrol_repeat_count', 'max_speed_mps', 'navigation_session_id']);

// A saved route owns its map and loop count. The scheduler accepts no overrides for it.
export function fixedPatrolInfo(workflow, catalog) {
  if (!isManagedPatrol(workflow) || workflow.inputUiJson?.patrol_template) return null;
  const schema = workflow.inputSchemaJson?.properties;
  const { map_id: mapId, patrol_repeat_count: repeats = 1 } = workflow.defaultInputsJson ?? {};
  if (!mapId || !schema?.map_id || Object.keys(schema).some(key => !['map_id', 'patrol_repeat_count'].includes(key))) return null;
  const map = catalog.maps.find(item => item.mapId === mapId);
  return {
    mapId, active: map?.status === 'ACTIVE',
    summary: [['Bản đồ', map?.mapName || mapId], ['Số vòng', repeats === 0 ? 'Liên tục đến khi dừng' : String(repeats)]],
  };
}

export function isPatrolDispatch(workflow) {
  const schema = workflow?.inputSchemaJson?.properties;
  return isManagedPatrol(workflow) && !!patrolTemplateCount(workflow) &&
    [1, 2, 3, 4, 5].includes(workflow.inputUiJson?.patrol_template?.version) &&
    schema?.checkpoints?.type === 'array' && schema.map_id?.type === 'string' &&
    schema.patrol_repeat_count?.type === 'integer' && schema.max_speed_mps?.type === 'number' &&
    Object.keys(schema).every(key => fields.has(key));
}

export function patrolLimits(workflow) {
  const { minItems, maxItems } = workflow.inputSchemaJson.properties.checkpoints;
  const count = patrolTemplateCount(workflow);
  const fixed = workflow.inputUiJson.patrol_template.version < 4;
  return { min: fixed ? count : Math.max(3, minItems ?? 3), max: fixed ? count : Math.min(count, maxItems ?? count) };
}

export function preparePatrolInputs(workflow, inputs = {}) {
  if (!isPatrolDispatch(workflow)) return inputs;
  const result = { patrol_repeat_count: 1, max_speed_mps: .25, ...workflow.defaultInputsJson, ...inputs };
  // Scheduled runs bind the verified navigation session at admission.
  delete result.navigation_session_id;
  if (!Array.isArray(result.checkpoints)) result.checkpoints = Array.from({ length: patrolLimits(workflow).min }, () => ({}));
  return result;
}

export function patrolChoices(catalog, mapId) {
  const map = catalog.maps.find(item => item.mapId === mapId && item.status === 'ACTIVE');
  if (!map) return { endpoints: [], groups: [] };
  const rooms = new Set((catalog.rooms ?? []).filter(room => room.active && room.floorId === map.floorId).map(room => room.roomId));
  return {
    endpoints: catalog.endpoints.filter(point => endpointAvailable(point, mapId) && (!point.roomId || rooms.has(point.roomId))),
    groups: availablePatrolGroups(catalog, mapId).filter(group => rooms.has(group.roomId)),
  };
}

export function patrolInputErrors(workflow, inputs, catalog) {
  if (!isPatrolDispatch(workflow)) return {};
  const errors = {};
  const { min, max } = patrolLimits(workflow);
  const { map_id, checkpoints, patrol_repeat_count, max_speed_mps } = inputs;
  if (!catalog.maps.some(map => map.mapId === map_id && map.status === 'ACTIVE')) errors.map_id = 'Chọn bản đồ đang hoạt động.';
  if (!Array.isArray(checkpoints) || checkpoints.length < min || checkpoints.length > max) {
    errors.checkpoints = min === max ? `Chọn đủ ${min} điểm.` : `Chọn từ ${min} đến ${max} điểm.`;
  } else if (!errors.map_id) {
    const { endpoints, groups } = patrolChoices(catalog, map_id);
    checkpoints.forEach((point, index) => {
      const valid = point && Object.keys(point).length === 1 && (point.endpoint_group_id
        ? groups.some(group => group.endpointGroupId === point.endpoint_group_id)
        : endpoints.some(endpoint => endpoint.endpointId === point.endpoint_id));
      if (!valid) errors[`point${index}`] = 'Chọn một điểm hoặc nhóm điểm khả dụng trên bản đồ.';
    });
  }
  if (!Number.isInteger(patrol_repeat_count) || patrol_repeat_count < 0 || patrol_repeat_count > 1000) {
    errors.patrol_repeat_count = 'Nhập số nguyên từ 0 đến 1000.';
  }
  if (!Number.isFinite(max_speed_mps) || max_speed_mps < .05 || max_speed_mps > .35) {
    errors.max_speed_mps = 'Nhập tốc độ từ 0,05 đến 0,35 m/s.';
  }
  return errors;
}

export function patrolSummary(workflow, inputs, catalog) {
  if (!isPatrolDispatch(workflow)) return [];
  return [
    ['Bản đồ', catalog.maps.find(map => map.mapId === inputs.map_id)?.mapName || inputs.map_id],
    ...inputs.checkpoints.map((point, index) => [`Điểm ${index + 1}`, patrolCheckpointLabel(point, catalog)]),
    ['Số vòng', inputs.patrol_repeat_count === 0 ? 'Liên tục đến khi dừng' : String(inputs.patrol_repeat_count)],
    ['Tốc độ tối đa', `${inputs.max_speed_mps.toLocaleString('vi-VN')} m/s`],
  ];
}
