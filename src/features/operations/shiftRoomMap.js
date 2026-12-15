import { mapGeometry } from '../facility/mapCoordinates.js';
import { insideMap, roomLabelPosition, worldToLocal } from '../facility/mapPresentation.js';
import { imagePoint } from './monitorGeometry.js';
import { matchingPresentation, pixelToLocal } from './monitorPresentation.js';

export function shiftMaps({ maps, floors, endpoints }, rooms) {
  const available = rooms.filter(room => room.roomId && room.active !== false && room.operational !== false);
  const byFloor = new Map(floors.map(floor => [floor.floorId, floor]));
  return maps.filter(map => map.status === 'ACTIVE' && map.mapId && map.floorId && byFloor.get(map.floorId)?.active !== false)
    .map(map => {
      const floor = byFloor.get(map.floorId);
      return {
        ...map,
        label: [floor?.floorName || floor?.floorCode, map.mapName || map.mapCode].filter(Boolean).join(' · ') || 'Bản đồ đang hoạt động',
        rooms: available.filter(room => room.floorId === map.floorId),
        endpoints: endpoints.filter(point => point.mapId === map.mapId && point.active !== false && point.roomId),
      };
    }).filter(map => map.rooms.length);
}

export function chooseShiftMap(maps, mapId, roomId) {
  const selected = maps.find(map => map.mapId === mapId);
  if (!roomId) return selected || maps[0];
  const sameFloor = maps.filter(map => map.rooms.some(room => room.roomId === roomId));
  if (sameFloor.includes(selected)) return selected;
  return sameFloor.find(map => map.endpoints.some(point => point.roomId === roomId)) || sameFloor[0] || selected || maps[0];
}

// The published drawing is optional. A mismatched version must never be
// superimposed on the current scan, even if room identifiers still match.
export function shiftMapGeometry(metadata, presentation) {
  const geometry = mapGeometry(metadata);
  const published = matchingPresentation(presentation, metadata);
  const source = published?.source || { ...geometry, widthPx: metadata.width_px, heightPx: metadata.height_px };
  const document = published?.document;
  if (!document) return { source, document: { features: [], rotationDegrees: 0, backgroundColor: '#fff' } };
  // Decimal additions at the map edge can differ from the stored bounds by
  // a fraction of a nanometre (e.g. 4.2 + 2.6 vs. 6.8).
  const within = (n, limit) => Number.isFinite(n) && n >= -1e-9 && n <= limit + 1e-9;
  const features = document.features.filter(f => f?.id && Array.isArray(f.points)
    && f.points.length >= (f.type === 'ROOM' ? 3 : 1)
    && f.points.every(p => within(p?.x, source.widthM) && within(p?.y, source.heightM)));
  return { source, document: { ...document, features } };
}

export function shiftRoomLocations(map, asset) {
  const outlines = [], markers = [];
  if (!asset || !map || asset.mapId !== map.mapId) return { outlines, markers };
  const { source, document, metadata } = asset;
  const byId = new Map(map.rooms.map(room => [room.roomId, room]));
  const byCode = new Map();
  for (const room of map.rooms) {
    if (room.roomCode) byCode.set(room.roomCode, byCode.has(room.roomCode) ? null : room);
  }
  const byEndpoint = new Map(map.endpoints.map(point => [point.endpointId, byId.get(point.roomId)]));
  const drawn = new Set();
  for (const feature of document.features) {
    if (feature.type !== 'ROOM') continue;
    // Explicit IDs take precedence. Never reassign an obsolete ID by matching
    // a recycled code or a room name. Older drawings can link by endpoint.
    const room = feature.roomId ? byId.get(feature.roomId)
      : byCode.get(feature.roomCode) || (feature.endpointId && byEndpoint.get(feature.endpointId));
    if (!room) continue;
    outlines.push({ room, feature, at: roomLabelPosition(feature) });
    drawn.add(room.roomId);
  }
  for (const endpoint of map.endpoints) {
    const room = byId.get(endpoint.roomId);
    if (!room || drawn.has(room.roomId) || ![endpoint.xM, endpoint.yM].every(Number.isFinite)) continue;
    const pixel = imagePoint(endpoint, metadata);
    const at = metadata.pixel_center_to_map ? pixel && pixelToLocal(pixel, source) : worldToLocal(endpoint, source);
    if (at && insideMap(at, source)) markers.push({ room, endpoint, at });
  }
  return { outlines, markers };
}
