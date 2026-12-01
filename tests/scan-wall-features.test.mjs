import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScanWallFeatures } from '../src/features/facility/scanWallFeatures.js';

const source = { widthM: 10, heightM: 6, resolutionMPerPixel: .05 };
const p = (x, y) => ({ x, y });
const wall = (id, points) => ({ type: 'WALL', id, points });

test('manual walls cover only the overlapping portion of a traced wall', () => {
  const path = [p(1, 1), p(7, 1), p(7, 4)];
  const manual = [wall('manual', [p(5, 1.02), p(3, 1.02)]), wall('crossing', [p(2, 0), p(2, 2)])];
  const { added, omitted } = buildScanWallFeatures([path], manual, source);
  assert.deepEqual(added.map(f => f.points), [[p(1, 1), p(3, 1)], [p(5, 1), p(7, 1), p(7, 4)]]);
  assert.equal(omitted, 0);
  assert.ok(added.every(feature => feature.type === 'WALL' && feature.label === ''));
  const edited = added.map(feature => ({ ...feature, points: feature.points.map(pt => p(pt.x, pt.y + 1)) }));
  assert.deepEqual(buildScanWallFeatures([path], [...manual, ...edited], source).added, []);
});

test('multiple collinear manual segments cover the scan while distinct parallel walls remain', () => {
  const manual = [wall('drawn', [p(1, 2), p(2, 2), p(5, 2)])];
  const paths = [[p(5, 2), p(1, 2)], [p(1, 2.2), p(5, 2.2)]];
  assert.deepEqual(buildScanWallFeatures(paths, manual, source).added.map(f => f.points), [paths[1]]);
});

test('remaining capacity goes to the longest outlines and counts omitted walls', () => {
  const features = Array.from({ length: 499 }, (_, i) => ({ type: 'LABEL', id: String(i), points: [p(1, 2)] }));
  const paths = [[p(1, 2), p(2, 2)], [p(1, 4), p(7, 4)]];
  const result = buildScanWallFeatures(paths, features, source);
  assert.equal(result.omitted, 1);
  assert.deepEqual(result.added.map(f => f.points), [paths[1]]);
  assert.deepEqual(buildScanWallFeatures(paths, [...features, ...result.added], source), { added: [], omitted: 1 });
});
