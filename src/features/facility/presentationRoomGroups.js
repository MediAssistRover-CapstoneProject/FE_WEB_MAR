import { getSession } from '../../shared/session/session.js';
import { allFacilityPages, facilityApi } from './facilityApi.js';
import { groupFromApi, groupPayload } from './facilityContract.js';
import {
  endpointRoomPayload, groupMatchesRoom, roomFallbackBindings, roomForm, roomGroupTargets, roomPayload,
} from './roomEditing.js';

// Pending room assignments belong to one account, map asset and presentation revision.
function roomGroupDraftKey(mapId) {
  return `mediassist-map-room-groups:${getSession()?.account?.accountId || ''}:${mapId}`;
}

export function readRoomGroupDraft(entry) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(roomGroupDraftKey(entry.source.mapId)));
    if (draft?.revision === entry.revision && draft.assetHash === entry.source.assetHash) return draft;
  } catch { /* The browser can disable session storage. */ }
  return null;
}

export function rememberRoomGroupDraft(entry, draft) {
  try {
    const key = roomGroupDraftKey(entry.source.mapId);
    if (draft) {
      sessionStorage.setItem(key, JSON.stringify({ ...draft, revision: entry.revision, assetHash: entry.source.assetHash }));
    } else sessionStorage.removeItem(key);
  } catch { /* Keep the open editor usable when session storage is unavailable. */ }
}

export async function loadRoomGroupCatalog(signal) {
  try {
    const [groups, members] = await Promise.all([facilityApi.listEndpointGroups, facilityApi.listEndpointGroupMembers]
      .map(list => allFacilityPages(params => list(params, { signal }))));
    return { groups, members, failed: false };
  } catch {
    return { groups: [], members: [], failed: true };
  }
}

export async function bindPublishedRoomFallbacks(draft, selections, rooms, endpoints, catalog, map) {
  const groups = roomGroupTargets(catalog.groups, catalog.members, endpoints, map.mapId);
  const bindings = roomFallbackBindings(draft, selections, { groups, rooms, endpoints }, true);
  const endpointsById = new Map(endpoints.map(point => [point.endpointId, point]));
  const groupsById = new Map(catalog.groups.map(group => [group.endpointGroupId, group]));
  for (const { room, group } of bindings) {
    if (room.floorId !== map.floorId) throw Error(`Phòng “${room.roomName}” và nhóm điểm cần cùng tầng.`);
    for (const point of group.points) {
      if (point.roomId === room.roomId) continue;
      const updated = await facilityApi.updateEndpoint(point.endpointId, endpointRoomPayload(point, room.roomId));
      if (updated?.endpointId !== point.endpointId || updated.mapId !== map.mapId || updated.roomId !== room.roomId
        || !updated.active || !updated.accessible) {
        throw Error(`Máy chủ chưa xác nhận gắn điểm “${point.endpointName}” vào phòng.`);
      }
      endpointsById.set(point.endpointId, updated);
    }
    if (group.roomId === room.roomId) continue;
    const body = groupPayload({ ...groupFromApi(group, group.members), roomId: room.roomId }, map.mapId);
    const updated = await facilityApi.updateEndpointGroup(group.endpointGroupId, body);
    if (updated?.endpointGroupId !== group.endpointGroupId || updated.mapId !== map.mapId || updated.roomId !== room.roomId
      || !updated.active || updated.selectionPolicy !== 'PRIORITY' || !updated.allowFallback) {
      throw Error(`Máy chủ chưa xác nhận gắn nhóm “${group.groupName}” vào phòng.`);
    }
    groupsById.set(group.endpointGroupId, updated);
  }
  return { endpoints: [...endpointsById.values()], catalog: { ...catalog, groups: [...groupsById.values()] } };
}

export async function savePublishedRoomGroups(draft, selections, rooms, groups, map) {
  const roomsById = new Map(rooms.map(room => [room.roomId, room]));
  for (const feature of draft.features) {
    if (feature.type !== 'ROOM' || !Object.hasOwn(selections, feature.id)) continue;
    const groupId = selections[feature.id];
    const room = roomsById.get(feature.roomId);
    if (!room) throw Error(`Không tìm thấy phòng "${feature.roomName || feature.label}" sau khi áp dụng.`);
    if (groupId === (room.defaultEndpointGroupId ?? null)) continue;
    if (!groupId && !groups.some(group => group.endpointGroupId === room.defaultEndpointGroupId && groupMatchesRoom(group, room.roomId))) continue;
    const body = roomPayload({ ...roomForm(room), defaultEndpointGroupId: groupId }, room.roomId, rooms, groups, [map]);
    const updated = await facilityApi.updateRoom(room.roomId, body);
    if (updated?.roomId !== room.roomId || (updated.defaultEndpointGroupId ?? null) !== groupId) {
      throw Error(`Máy chủ chưa xác nhận nhóm điểm của phòng "${room.roomName}".`);
    }
    roomsById.set(room.roomId, updated);
  }
  return [...roomsById.values()];
}
