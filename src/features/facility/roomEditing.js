import { DEFAULT_ROOM_DEPARTMENT_CODE, isSosRoom, nextRoomCode, validateSosRoom } from './roomDefaults.js';
import { isPriorityFallbackPair } from './endpointGroups.js';

export function newRoomForm(rooms, floorId = '') {
  return roomForm({ floorId, roomCode: nextRoomCode(rooms), roomType: 'GENERAL',
    departmentCode: DEFAULT_ROOM_DEPARTMENT_CODE, active: true, publicVisible: false });
}

export function roomForm(room) {
  return {
    floorId: room.floorId,
    defaultEndpointGroupId: room.defaultEndpointGroupId || '',
    roomCode: room.roomCode || '',
    roomName: room.roomName || '',
    roomType: room.roomType || '',
    departmentCode: room.departmentCode || '',
    description: room.description || '',
    active: !!room.active,
    publicVisible: !!room.publicVisible,
  };
}

export function roomPayload(form, roomId, rooms, groups, maps) {
  if (!form.floorId) throw Error('Vui lòng chọn tầng cho phòng.');
  validateSosRoom(form, rooms.find(room => room.roomId === roomId));
  const roomName = form.roomName.trim(), roomCode = form.roomCode.trim();
  if (!roomName || roomName.length > 160) throw Error('Tên phòng bắt buộc, tối đa 160 ký tự.');
  if (!roomCode || roomCode.length > 64) throw Error('Mã phòng bắt buộc, tối đa 64 ký tự.');
  if (!form.roomType.trim() || form.roomType.length > 64) throw Error('Vui lòng chọn loại phòng hợp lệ.');
  if (rooms.some(room => room.roomId !== roomId && room.roomCode?.trim().toLowerCase() === roomCode.toLowerCase())) {
    throw Error('Mã phòng đã được sử dụng, kể cả ở tầng khác hoặc phòng đã ngừng hoạt động.');
  }
  if (form.defaultEndpointGroupId) {
    const group = groups.find(group => group.endpointGroupId === form.defaultEndpointGroupId);
    if (!group || !maps.some(map => map.mapId === group.mapId && map.floorId === form.floorId)) {
      throw Error('Nhóm điểm mặc định phải thuộc bản đồ cùng tầng với phòng.');
    }
  }
  return { ...form, roomName, roomCode, roomType: isSosRoom(form.roomType) ? 'SOS' : form.roomType.trim(),
    departmentCode: form.departmentCode.trim() || null, description: form.description.trim() || null,
    defaultEndpointGroupId: form.defaultEndpointGroupId || null };
}

// Explicitly retain navigation fields when only changing a room association.
export function endpointRoomPayload(point, roomId) {
  return { mapId: point.mapId, zoneId: point.zoneId || null, roomId: roomId || null,
    endpointCode: point.endpointCode, endpointName: point.endpointName, endpointType: point.endpointType,
    xM: point.xM, yM: point.yM, yawRad: point.yawRad,
    active: point.active, accessible: point.accessible, publicVisible: point.publicVisible,
    description: point.description || '' };
}

export const roomTypeLabel = (value, types) => types.find(([code]) => code === value)?.[1] || value || 'Chưa phân loại';

export function roomGroupTargets(groups, members, endpoints, mapId) {
  const usablePoints = new Map(endpoints.filter(point => point.mapId === mapId && point.active && point.accessible)
    .map(point => [point.endpointId, point]));
  const byGroup = new Map();
  for (const member of members) {
    const groupMembers = byGroup.get(member.endpointGroupId);
    if (groupMembers) groupMembers.push(member);
    else byGroup.set(member.endpointGroupId, [member]);
  }
  return groups.filter(group => group.mapId === mapId && group.active).flatMap(group => {
    const groupMembers = byGroup.get(group.endpointGroupId) ?? [];
    const activeMembers = groupMembers.filter(member => member.active).sort((a, b) => a.sequenceNo - b.sequenceNo);
    const usableMembers = activeMembers.filter(member => member.mapId === mapId && usablePoints.has(member.endpointId));
    if (!usableMembers.length || (group.roomId && (group.selectionPolicy !== 'PRIORITY'
      || usableMembers.length !== 2 || usableMembers.some((member, index) => member.sequenceNo !== index + 1)))) return [];
    return [{ ...group, members: groupMembers, points: usableMembers.map(member => usablePoints.get(member.endpointId)),
      fallbackPair: usableMembers.length === 2 && isPriorityFallbackPair(group, activeMembers) }];
  });
}

export function groupMatchesRoom(group, roomId) {
  return (!group.roomId || group.roomId === roomId) && group.points.every(point => !point.roomId || point.roomId === roomId);
}

export function roomGroupSelections(document) {
  return Object.fromEntries(document.features.filter(feature => feature.type === 'ROOM' && Object.hasOwn(feature, 'endpointGroupId'))
    .map(feature => [feature.id, feature.endpointGroupId ?? null]));
}

export function applyRoomGroupSelections(document, selections) {
  return { ...document, features: document.features.map(feature => {
    if (feature.type !== 'ROOM' || !Object.hasOwn(selections, feature.id)) return feature;
    const endpointGroupId = selections[feature.id];
    return endpointGroupId ? { ...feature, endpointGroupId, endpointId: null, endpointName: null } : { ...feature, endpointGroupId };
  }) };
}

export function roomFallbackSelections(document) {
  return Object.fromEntries(document.features.filter(feature => feature.type === 'ROOM' && feature.bindRoomFallback && feature.endpointGroupId)
    .map(feature => [feature.id, feature.endpointGroupId]));
}

export function applyRoomFallbackSelections(document, selections) {
  return { ...document, features: document.features.map(feature =>
    feature.type === 'ROOM' && feature.endpointGroupId && Object.hasOwn(selections, feature.id) && selections[feature.id] === feature.endpointGroupId
      ? { ...feature, bindRoomFallback: true } : feature) };
}

export function roomFallbackBindings(document, selections, { groups, rooms, endpoints }, requireSavedRoom = false) {
  const groupsById = new Map(groups.map(group => [group.endpointGroupId, group]));
  const endpointsById = new Map(endpoints.map(point => [point.endpointId, point]));
  const features = document.features.filter(feature => feature.type === 'ROOM');
  return features.filter(feature => Object.hasOwn(selections, feature.id)).map(feature => {
    const group = groupsById.get(selections[feature.id]);
    const room = rooms.find(room => feature.roomId ? room.roomId === feature.roomId
      : feature.roomCode && room.roomCode?.trim().toUpperCase() === feature.roomCode.trim().toUpperCase());
    const roomId = feature.roomId || room?.roomId;
    const roomName = feature.roomName || feature.label;
    if (requireSavedRoom && (!feature.roomId || !room?.active)) throw Error(`Phòng “${roomName}” cần được lưu và đang hoạt động.`);
    if (group?.endpointGroupId !== feature.endpointGroupId || !group?.fallbackPair) {
      throw Error(`Nhóm của phòng “${roomName}” cần hai điểm đang bật, có thể tiếp cận và theo thứ tự 1, 2.`);
    }
    if (!groupMatchesRoom(group, roomId)) throw Error(`Nhóm hoặc điểm đích của phòng “${roomName}” đã thuộc phòng khác.`);
    if (rooms.some(room => room.roomId !== roomId && room.defaultEndpointGroupId === group.endpointGroupId)) {
      throw Error(`Nhóm “${group.groupName}” đang là nhóm mặc định của phòng khác.`);
    }
    const pairIds = new Set(group.points.map(point => point.endpointId));
    if (features.some(other => other.id !== feature.id && (pairIds.has(other.endpointId)
      || groupsById.get(other.endpointGroupId)?.points.some(point => pairIds.has(point.endpointId))))) {
      throw Error(`Một điểm của nhóm “${group.groupName}” đang được chọn cho phòng khác trên bản vẽ.`);
    }
    if (!group.roomId && group.members.some(member => {
      if (member.mapId !== group.mapId) return true;
      if (pairIds.has(member.endpointId)) return false;
      const point = endpointsById.get(member.endpointId);
      return !roomId || (point ? point.mapId !== group.mapId || point.roomId !== roomId : requireSavedRoom);
    })) {
      throw Error(`Nhóm “${group.groupName}” có thành viên khác chưa thuộc phòng “${roomName}”.`);
    }
    return { room, group };
  });
}

export function hydrateRoomGroupSelections(document, rooms, groups) {
  const selections = Object.create(null);
  const roomsById = new Map(rooms.map(room => [room.roomId, room]));
  for (const feature of document.features) {
    if (feature.type !== 'ROOM' || Object.hasOwn(feature, 'endpointGroupId') || !feature.roomId || !feature.endpointId) continue;
    const groupId = roomsById.get(feature.roomId)?.defaultEndpointGroupId;
    const group = groups.find(group => group.endpointGroupId === groupId && groupMatchesRoom(group, feature.roomId));
    if (group?.points.some(point => point.endpointId === feature.endpointId)) selections[feature.id] = groupId;
  }
  return applyRoomGroupSelections(document, selections);
}

export function presentationWithRoomGroupEndpoints(document, groups) {
  return { ...document, features: document.features.map(feature => {
    if (feature.type !== 'ROOM' || !feature.endpointGroupId) return feature;
    const group = groups.find(group => group.endpointGroupId === feature.endpointGroupId && groupMatchesRoom(group, feature.roomId));
    if (!group) throw Error(`Kiểm tra lại nhóm điểm của phòng "${feature.roomName || feature.label}".`);
    const { endpointGroupId, ...room } = feature;
    return { ...room, endpointId: group.points[0].endpointId };
  }) };
}

// Compare room identity rather than drawing identity: redrawing the same room
// or moving its shape is not a request to retire it.
export function removedPublishedRooms(published, draft, endpoints = []) {
  const roomId = feature => feature.roomId || endpoints.find(point => point.endpointId === feature.endpointId)?.roomId;
  const retained = new Set((draft?.features || []).filter(feature => feature.type === 'ROOM').map(roomId).filter(Boolean));
  const removed = new Map();
  for (const feature of published?.features || []) {
    const id = feature.type === 'ROOM' && roomId(feature);
    if (id && !retained.has(id)) removed.set(id, feature);
  }
  return [...removed.values()];
}

// Merge catalog edits into unchanged published fields without discarding an
// administrator's newer, unpublished edits in Map Studio.
export function hydrateRoomFeatures(document, endpoints, rooms, published) {
  return { ...document, features: document.features.map(feature => {
    if (feature.type !== 'ROOM') return feature;
    const endpoint = endpoints.find(point => point.endpointId === feature.endpointId);
    const room = rooms.find(room => room.roomId === feature.roomId || room.roomId === endpoint?.roomId);
    if (!room) return feature;
    const base = published?.features.find(item => item.id === feature.id);
    const next = { ...feature, roomId: room.roomId };
    const fields = { roomCode: room.roomCode, roomName: room.roomName, roomType: room.roomType,
      departmentCode: room.departmentCode ?? '', roomDescription: room.description ?? '', roomPublicVisible: room.publicVisible };
    for (const [key, value] of Object.entries(fields)) {
      if (feature[key] == null || (base && feature[key] === base[key])) next[key] = value;
    }
    if (!feature.label || (base && feature.label === base.label && base.label === (base.roomName || base.label))) next.label = next.roomName;
    if (!feature.endpointGroupId && base && feature.endpointId === base.endpointId && endpoint?.roomId !== room.roomId) {
      next.endpointId = endpoints.find(point => point.roomId === room.roomId && point.active && point.accessible)?.endpointId || null;
    }
    return next;
  }) };
}
