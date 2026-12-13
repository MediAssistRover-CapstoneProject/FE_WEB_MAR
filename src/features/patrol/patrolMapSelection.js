// A route can be viewed on its saved map, but only active maps can be used for new work.
export function preferredPatrolMap(maps, { selectedId, robotMapId } = {}) {
  const active = maps.filter(map => map.status === 'ACTIVE');
  return active.find(map => map.mapId === selectedId)
    ?? active.find(map => map.mapId === robotMapId)
    ?? active[0];
}

export function hasPatrolTargets(checkpoints) {
  return checkpoints.some(point => point.endpointId || point.endpointGroupId || point.zoneId);
}

// An open draft may follow activation changes until it has map-specific data.
export function fillPatrolDraftMap(draft, maps, preferredId) {
  if (!preferredId || hasPatrolTargets(draft.checkpoints)
    || maps.some(map => map.status === 'ACTIVE' && map.mapId === draft.mapId)) return draft;
  return { ...draft, mapId: preferredId };
}

export function patrolRobotMapId(robots, maps) {
  const active = new Set(maps.filter(map => map.status === 'ACTIVE').map(map => map.mapId));
  const candidates = robots.filter(robot => active.has(robot.currentMapId) && robot.active !== false && !robot.archivedAt);
  const defaultRobot = candidates.find(robot => robot.robotCode?.trim().toLowerCase() === 'mar-v1');
  return (defaultRobot ?? candidates.find(robot => robot.status === 'IDLE') ?? candidates[0])?.currentMapId;
}

// Page order can vary between reads, so compare the relevant map data by ID.
export function patrolMapSignature(maps) {
  return JSON.stringify(maps.map(({ mapId, status, versionNo, assetHash, mapName, floorId }) =>
    [mapId, status, versionNo, assetHash, mapName, floorId]).sort(([a], [b]) => a.localeCompare(b)));
}
