import test from 'node:test';
import assert from 'node:assert/strict';
import { fillPatrolDraftMap, patrolMapSignature, patrolRobotMapId, preferredPatrolMap } from '../src/features/patrol/patrolMapSelection.js';

const offline = { mapId: 'old', status: 'ARCHIVED' };
const first = { mapId: 'a', status: 'ACTIVE', versionNo: 2 };
const second = { mapId: 'b', status: 'ACTIVE', versionNo: 3 };
const maps = [offline, first, second];

test('new patrols prefer an active choice, then the robot map, then the first active map', () => {
  assert.equal(preferredPatrolMap(maps, { selectedId: 'a', robotMapId: 'b' }), first);
  assert.equal(preferredPatrolMap(maps, { selectedId: 'old', robotMapId: 'b' }), second);
  assert.equal(preferredPatrolMap(maps, { robotMapId: 'old' }), first);
  assert.equal(preferredPatrolMap([offline], { selectedId: 'old' }), undefined);
  assert.equal(preferredPatrolMap([]), undefined);
});

test('the default robot has priority, with a fallback to an eligible idle robot', () => {
  const idle = { status: 'IDLE', currentMapId: 'a' };
  const defaultRobot = { robotCode: ' MAR-V1 ', currentMapId: 'b' };
  assert.equal(patrolRobotMapId([idle, defaultRobot], maps), 'b');
  assert.equal(patrolRobotMapId([{ currentMapId: 'b' }, idle], maps), 'a');
  assert.equal(patrolRobotMapId([idle, { ...defaultRobot, active: false }], maps), 'a');
  assert.equal(patrolRobotMapId([{ ...defaultRobot, archivedAt: '2026-01-01' }, { currentMapId: 'old' }], maps), undefined);
});

test('only unbound drafts on inactive maps follow a new activation', () => {
  const draft = { mapId: 'old', name: 'Khu A', checkpoints: [{}] };
  assert.deepEqual(fillPatrolDraftMap(draft, maps, 'b'), { ...draft, mapId: 'b' });
  assert.equal(fillPatrolDraftMap({ ...draft, mapId: 'a' }, maps, 'b').mapId, 'a');
  for (const target of [{ endpointId: '1' }, { endpointGroupId: '2' }, { zoneId: '3' }]) {
    const bound = { ...draft, checkpoints: [{}, target] };
    assert.equal(fillPatrolDraftMap(bound, maps, 'b'), bound);
  }
});

test('map refresh ignores page order but picks up activation, version and floor changes', () => {
  const original = patrolMapSignature(maps);
  assert.equal(patrolMapSignature([...maps].reverse()), original);
  for (const patch of [{ status: 'INACTIVE' }, { versionNo: 4 }, { floorId: 'new' }, { assetHash: 'updated' }]) {
    assert.notEqual(patrolMapSignature([offline, first, { ...second, ...patch }]), original);
  }
});
