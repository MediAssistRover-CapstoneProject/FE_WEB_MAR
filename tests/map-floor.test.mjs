import test from 'node:test';
import assert from 'node:assert/strict';
import { endpointFloorIssue, mapFloor, onMapFloor, pathOnFloor, polygonOnFloor } from '../src/features/facility/mapFloor.js';

function floorFromRows(rows, overrides = {}) {
  const metadata = { map_id: 'a', width_px: rows[0].length, height_px: rows.length, origin_x_m: 0, origin_y_m: 0,
    origin_yaw_rad: 0, resolution_m_per_pixel: 1, ...overrides };
  const rgba = new Uint8Array(rows.flat().flatMap(gray => [gray, gray, gray, 255]));
  return mapFloor(metadata, rgba);
}

test('source pixels map to the right floor cells at a rotated origin, including its four boundaries', () => {
  const floor = floorFromRows([[0, 205, 254], [254, 0, 205]], { origin_x_m: -3, origin_y_m: 4,
    origin_yaw_rad: Math.PI / 2, resolution_m_per_pixel: .25 });
  assert.ok(onMapFloor(floor, -3.125, 4.125));
  assert.ok(onMapFloor(floor, -3.375, 4.625));
  assert.equal(onMapFloor(floor, -3.375, 4.375), false);
  assert.equal(onMapFloor(floor, -3.375, 4.125), false);
  for (const point of [[-2.99,4.1],[-3.51,4.1],[-3.1,3.99],[-3.1,4.76]]) assert.equal(onMapFloor(floor,...point),false);
  assert.ok(endpointFloorIssue(floor, 'b', { xM: -3.125, yM: 4.125 }), 'A previous map cannot approve a save');
});

test('known, unobserved and occupied pixels respect saved occupancy settings', () => {
  const floor = floorFromRows([[254, 205, 0]], { free_thresh: .25, mode: 'trinary', negate: 0 });
  assert.deepEqual([...floor.free], [1,0,0]);
  const inverted = floorFromRows([[0, 205, 254]], { free_thresh: .1, mode: 'scale', negate: 1 });
  assert.deepEqual([...inverted.free], [1,0,0]);
  assert.deepEqual([...floorFromRows([[254,205,0]]).free],[1,0,0]);
});

test('manual endpoint coordinates remain on free floor at database precision', () => {
  const floor=floorFromRows([[254, 0]], {origin_x_m: -2});
  assert.ok(onMapFloor(floor,-1.00001,0.5));
  assert.ok(endpointFloorIssue(floor,'a',{xM:-1.00001,yM:0.5}));
  assert.equal(endpointFloorIssue(floor,'a',{xM:-1.00005,yM:0.5}),'');
  const positive=floorFromRows([[254, 0]]);
  assert.ok(endpointFloorIssue(positive,'a',{xM:0.99995,yM:0.5}));
  assert.equal(endpointFloorIssue(positive,'a',{xM:0.99994,yM:0.5}),'');
});

test('the open path, closing edge, and filled interior must each fit the floor', () => {
  const rows = Array.from({length:7},()=>Array(7).fill(254));
  rows[3][3]=0;rows[0][0]=205;
  const floor=floorFromRows(rows);
  assert.equal(pathOnFloor(floor,[[2.5,3.5],[4.5,3.5]]),false);
  assert.equal(pathOnFloor(floor,[[1.5,1.5],[5.5,1.5],[5.5,5.5]]),true);
  assert.equal(polygonOnFloor(floor,[[1.5,1.5],[5.5,1.5],[5.5,5.5]]),false,'The implicit closing side crosses the wall');
  const surround=[[1.5,1.5],[5.5,1.5],[5.5,5.5],[1.5,5.5]];
  assert.ok(pathOnFloor(floor,[...surround,surround[0]]));
  assert.equal(polygonOnFloor(floor,surround),false,'A one-pixel island in the interior is blocked');
  const concave=[[1.5,1.5],[5.5,1.5],[5.5,2.5],[2.5,2.5],[2.5,5.5],[1.5,5.5]];
  assert.ok(polygonOnFloor(floor,concave),'The wall in the notch is outside this concave zone');
  assert.equal(polygonOnFloor(floor,[[0.5,6.5],[2.5,5.5],[2.5,4.5]]),false);
  assert.equal(polygonOnFloor(floor,[[0.5,5.5],[-0.01,6],[1.5,5.5]]),false);
  assert.equal(pathOnFloor(floor,[[2,3.001],[4,2.9991]]),false,'A short sliver entering the wall is blocked');
});
