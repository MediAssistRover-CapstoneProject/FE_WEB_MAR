import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseShiftMap, shiftMapGeometry, shiftMaps, shiftRoomLocations } from '../src/features/operations/shiftRoomMap.js';
import { fitRoomName, shiftRoomTitle } from '../src/features/operations/shiftRoomLabels.js';
import { contentBounds } from '../src/features/facility/mapPresentationView.js';

const metadata = {
  map_id: 'm', asset_hash: 'a', frame_id: 'map', width_px: 100, height_px: 80,
  width_m: 10, height_m: 8, resolution_m_per_pixel: .1, origin_x_m: 3, origin_y_m: -1, origin_yaw_rad: 0,
};
const source = {
  mapId: 'm', assetHash: 'a', frameId: 'map', widthPx: 100, heightPx: 80, widthM: 10, heightM: 8,
  resolutionMPerPixel: .1, originXM: 3, originYM: -1, originYawRad: 0,
};
const rooms = ['A', 'B', 'C', 'D'].map(roomId => ({ roomId, floorId: 'f', roomCode: 'P' + roomId, active: true }));
const point = (roomId, extra = {}) => ({ endpointId: 'e' + roomId, roomId, mapId: 'm', active: true, xM: 5, yM: 2, ...extra });
const map = { mapId: 'm', mapName: 'Điều trị', floorId: 'f', status: 'ACTIVE' };
const catalog = { maps: [map], floors: [{ floorId: 'f', floorName: 'Tầng 1', active: true }], endpoints: rooms.map(r => point(r.roomId)) };
const room = (id, link) => ({ id, type: 'ROOM', points: [{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 5 }, { x: 1, y: 5 }], ...link });
const presentation = features => ({ source, document: { schemaVersion: 1, features, rotationDegrees: 90 } });
const asset = (published, meta = metadata) => ({ metadata: meta, mapId: meta.map_id, ...shiftMapGeometry(meta, published) });

test('the plan shows Vietnamese titles and keeps published names when the catalog only contains a code', () => {
  assert.equal(shiftRoomTitle({ roomName: '  lễ   tân ', roomCode: 'ROOM_LETAN' }), 'Lễ tân');
  assert.equal(shiftRoomTitle({ roomName: 'ROOM_THUOC', roomCode: 'ROOM_THUOC' }, { label: 'Phòng thuốc' }), 'Phòng thuốc');
  assert.equal(shiftRoomTitle({ roomType: 'SOS', roomCode: 'SOS_06' }), 'SOS');
  const measure = word => word.length * .5;
  assert.deepEqual(fitRoomName('Phòng tiêm chủng', 85, 75, measure).lines, ['Phòng', 'tiêm chủng']);
  assert.deepEqual(fitRoomName('Vật lý trị liệu', 139, 94, measure).lines, ['Vật lý trị liệu']);
  assert.equal(fitRoomName('Phòng thuốc', 15, 18, measure), null);
});

test('the shift map can fit a drawing tightly without changing other views', () => {
  const features = [room('a')];
  const tight = contentBounds(source, features, [], 0, { tight: true });
  assert.deepEqual(tight, { x: 1, y: 3, width: 2, height: 4 });
  assert.ok(contentBounds(source, features, [], 0).width > tight.width);
  assert.equal(contentBounds(source, features, [], 90, { tight: true }).width, 4);
});

test('assignment maps honor active floors, operational rooms, active endpoints and room presets', () => {
  const rows = shiftMaps({
    maps: [map, { ...map, mapId: 'other', floorId: 'f2' }, { ...map, mapId: 'old', status: 'ARCHIVED' },
      { ...map, mapId: 'closed', floorId: 'f3' }],
    floors: [...catalog.floors, { floorId: 'f3', active: false }],
    endpoints: [...catalog.endpoints, point('A', { active: false }), point('B', { mapId: 'old' })],
  }, [...rooms, { roomId: 'E', floorId: 'f2' }, { roomId: 'F', floorId: 'f3' },
    { roomId: 'G', floorId: 'f', operational: false }, { roomId: 'H', floorId: 'f', active: false }]);
  assert.deepEqual(rows.map(m => m.mapId), ['m', 'other']);
  assert.equal(rows[0].label, 'Tầng 1 · Điều trị');
  assert.deepEqual(rows[0].rooms, rooms);
  assert.deepEqual(rows[0].endpoints, catalog.endpoints);
  assert.equal(chooseShiftMap(rows, '', 'E').mapId, 'other');
  assert.equal(chooseShiftMap(rows, 'other', 'A').mapId, 'm');
  assert.equal(chooseShiftMap(rows, 'other', '').mapId, 'other');
  const alternative = { ...rows[0], mapId: 'parallel', endpoints: [] };
  assert.equal(chooseShiftMap([alternative, ...rows], '', 'A').mapId, 'm');
});

test('published polygons use stable ids, unique room codes or active linked endpoints and retain rotation', () => {
  const [active] = shiftMaps(catalog, rooms);
  const data = asset(presentation([
    room('1', { roomId: 'A', roomCode: 'PB', labelPosition: { x: 2.3, y: 3.5 } }),
    room('2', { roomCode: 'PB' }), room('3', { endpointId: 'eC' }),
    room('4', { roomId: 'deleted', roomCode: 'PD' }), room('5', { label: 'D' }),
    room('6', { roomId: 'D', points: [null, null, null] }),
  ]));
  const { outlines, markers } = shiftRoomLocations(active, data);
  assert.equal(data.document.rotationDegrees, 90);
  assert.deepEqual(outlines.map(o => o.room.roomId), ['A', 'B', 'C']);
  assert.deepEqual(outlines[0].at, { x: 2.3, y: 3.5 });
  assert.deepEqual(outlines[1].at, { x: 2, y: 3 });
  assert.deepEqual(markers.map(o => o.room.roomId), ['D']);
  assert.deepEqual(markers[0].at, { x: 2, y: 3 });
});

test('map-edge rounding does not discard a room polygon, but invalid geometry is omitted', () => {
  const data = asset(presentation([
    room('one', { points: [{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 8 + 1e-14 }] }),
    room('two', { points: [{ x: 1, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 8.5 }] }),
  ]));
  assert.deepEqual(data.document.features.map(f => f.id), ['one']);
});

test('duplicate codes, cross-map endpoints and inactive endpoint links do not assign a room', () => {
  const [active] = shiftMaps({ ...catalog, endpoints: [point('A', { mapId: 'alt' }), point('C', { active: false })] },
    [...rooms, { ...rooms[1], roomId: 'different' }]);
  const data = asset(presentation([room('a', { endpointId: 'eA' }), room('b', { roomCode: 'PB' }), room('c', { endpointId: 'eC' })]));
  assert.deepEqual(shiftRoomLocations(active, data), { outlines: [], markers: [] });
});

test('wrong map versions fall back to the matching scan and valid endpoint positions only', () => {
  const [active] = shiftMaps({ ...catalog, endpoints: [point('A'), point('B', { xM: null }), point('C', { xM: 100 })] }, rooms);
  const data = asset(presentation([room('1', { roomId: 'A' })]), {
    ...metadata, asset_hash: 'new', pixel_center_to_map: [[.1, 0, 4.05], [0, -.1, 7.95]],
  });
  assert.deepEqual(data.document.features, []);
  assert.equal(data.document.rotationDegrees, 0);
  const { markers } = shiftRoomLocations(active, data);
  assert.equal(markers.length, 1);
  assert.ok(Math.abs(markers[0].at.x - 1) < 1e-9 && Math.abs(markers[0].at.y - 2) < 1e-9);
  assert.deepEqual(shiftRoomLocations(active, { ...data, mapId: 'previous' }), { outlines: [], markers: [] });
  assert.throws(() => asset(null, { ...metadata, width_px: 0 }));
});
