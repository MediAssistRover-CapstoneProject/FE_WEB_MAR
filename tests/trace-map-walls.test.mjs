import assert from 'node:assert/strict';
import test from 'node:test';
import { traceMapWalls } from '../src/features/facility/traceMapWalls.js';

function scan(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const color = paint(x, y);
    if (color) data.set(color, 4 * (y * width + x));
  }
  return { width, height, data };
}
const black = [0, 0, 0, 255];
const trace = (image, metersPerPixel = .05) =>
  traceMapWalls(image, { widthM: image.width * metersPerPixel, heightM: image.height * metersPerPixel });
const near = (a, b, tolerance = 1e-8) => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance;

test('doorway with two thick walls yields two centerlines and leaves the opening clear', () => {
  const image = scan(80, 25, (x, y) => {
    if (y >= 7 && y <= 9 && (x < 30 || x > 39)) return black;
    if (y === 8 && x === 33) return black;
    if (y === 16) return [205, 205, 205, 255];
    if (y === 19) return [0, 0, 0, 0];
    if (y === 22) return [0, 0, 230, 255];
  });
  const original = image.data.slice();
  const paths = trace(image);
  assert.deepEqual(image.data, original);
  assert.deepEqual(paths.map(path => path.length), [2, 2]);
  assert.ok(paths.flat().every(p => Math.abs(p.y - .825) <= .001));
  assert.ok(paths[0].every(p => p.x < 1.5));
  assert.ok(paths[1].every(p => p.x > 2));
  assert.ok(paths[0].some(p => p.x <= .1) && paths[1].some(p => p.x >= 3.85));
});

test('three branches share the same T junction and short spurs disappear', () => {
  const image = scan(64, 45, (x, y) => {
    if (y === 8 && x >= 4 && x <= 59 || x === 32 && y >= 8 && y <= 40 || x === 12 && y === 7) return black;
  });
  const paths = trace(image);
  const joint = { x: 32.5 * .05, y: (45 - 8.5) * .05 };
  assert.deepEqual(paths.map(p => p.length), [2, 2, 2]);
  assert.ok(paths.every(p => p.some(v => near(v, joint))));
});

test('a noisy intersection with a tiny black loop becomes one shared editable joint', () => {
  const image = scan(50, 35, (x, y) => {
    if (y === 20 && x >= 4 && x <= 22 || y === 22 && x >= 20 && x <= 45 ||
        x === 22 && y >= 4 && y <= 22 || x === 20 && y >= 20 && y <= 22) return black;
  });
  const paths = trace(image, .025);
  assert.deepEqual(paths.map(p => p.length), [2, 2, 2]);
  assert.ok(paths[0].some(a => paths.every(path => path.some(b => near(a, b)))));
});

test('rasterized tilted and diagonal strokes simplify to individual straight segments', () => {
  for (const slope of [.034, .45, 1]) {
    const image = scan(105, 115, (x, y) => {
      if (x >= 3 && x <= 99 && Math.abs(y - Math.round(8 + slope * x)) <= 1) return black;
    });
    const paths = trace(image);
    assert.equal(paths.length, 1, 'slope ' + slope);
    assert.equal(paths[0].length, 2, 'slope ' + slope);
    const [a, b] = paths[0];
    assert.ok(Math.abs((b.y - a.y) / (b.x - a.x) + slope) < .025);
  }
});

test('noisy rotated walls share straight axes at a T while a doorway and slanted wall survive', () => {
  const width = 150, height = 100, angle = 12 * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const image = scan(width, height, (x, y) => {
    const u = (x - 70) * c + (y - 45) * s, v = -(x - 70) * s + (y - 45) * c;
    const rough = .8 * Math.sin(u * .22);
    if (u >= -57 && u <= 60 && (u < 25 || u > 33) && Math.abs(v - rough) <= 1.9 ||
        v >= -28 && v <= 25 && Math.abs(u + 20 + .7 * Math.cos(v * .23)) < 1.9 ||
        v >= -28 && v <= -25 && u >= -20 && u <= 24 ||
        u >= -2 && u <= 41 && Math.abs(v - 16 - .27 * u) < 1.2) return black;
  });
  const meter = .025;
  const paths = trace(image, meter).map(path => path.map(p => {
    const x = p.x / meter - 70.5, y = height - p.y / meter - 45.5;
    return { x: c * x + s * y, y: -s * x + c * y };
  }));
  const flat = paths.filter(path => path.every(p => Math.abs(p.y) < 3));
  assert.equal(flat.length, 3);
  assert.ok(flat.every(path => path.length === 2 && Math.abs(path[0].y - path[1].y) < 1));
  assert.ok(flat.every(path => Math.max(...path.map(p => p.x)) < 26 || Math.min(...path.map(p => p.x)) > 32));
  const main = flat.filter(path => path.some(p => Math.abs(p.x + 20) < 2));
  assert.equal(main.length, 2);
  const junction = main[0].find(p => main[1].some(q => near(p, q)));
  assert.ok(junction && paths.filter(path => path.some(p => near(p, junction))).length === 4);
  const diagonal = paths.find(path => path.every(p => p.x >= -5 && p.y > 12));
  assert.ok(diagonal && diagonal.length === 2);
  assert.ok(Math.abs((diagonal[1].y - diagonal[0].y) / (diagonal[1].x - diagonal[0].x) - .27) < .04);
});

test('a thin drifting scan keeps its centerline where straightening would leave the black pixels', () => {
  const image = scan(160, 58, (x, y) => {
    const row = 32 + Math.round(3 * Math.sin(x / 22));
    if (x >= 3 && x <= 156 && (y === row || y === 8 || x % 20 === 10 && y > row && y <= row + 12)) return black;
  });
  let samples = 0, hits = 0;
  for (const path of trace(image, .025)) for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / .025);
    for (let j = 0; j <= steps; j++) {
      const col = Math.floor((a.x + (b.x - a.x) * j / steps) / .025);
      const row = Math.floor(image.height - (a.y + (b.y - a.y) * j / steps) / .025);
      if (row < 20) continue;
      samples++;
      if (!image.data[4 * (row * image.width + col)]) hits++;
    }
  }
  assert.ok(samples > 150);
  assert.ok(hits / samples > .8);
});

test('border-touching rectangular wall stays a single closed editable outline', () => {
  const image = scan(40, 32, (x, y) => {
    if ((y === 0 || y === 29) && x <= 37 || (x === 0 || x === 37) && y <= 29) return black;
  });
  const paths = trace(image);
  assert.equal(paths.length, 1);
  assert.equal(paths[0].length, 5);
  assert.deepEqual(paths[0][0], paths[0].at(-1));
  assert.deepEqual(trace(image), paths);
  assert.ok(paths[0].every(p => p.x > 0 && p.x < 2 && p.y > 0 && p.y < 1.6));
});

test('unoccupied scan, solid square obstacle and isolated black specks have no wall strokes', () => {
  const image = scan(40, 30, (x, y) => {
    if (x >= 5 && x < 15 && y >= 5 && y < 15 || y === 21 && x % 7 < 2) return black;
  });
  assert.deepEqual(trace(image), []);
  assert.deepEqual(trace(scan(15, 15, () => null)), []);
});

test('long polylines fit the API vertex limit with a continuous join between features', () => {
  const image = scan(1060, 19, (x, y) => {
    if (x < 3 || x > 1050) return;
    const cycle = (x - 3) % 12;
    if (y === 3 + (cycle <= 6 ? cycle : 12 - cycle)) return black;
  });
  const paths = trace(image);
  assert.ok(paths.length >= 2);
  assert.ok(paths.every(p => p.length >= 2 && p.length <= 128));
  assert.ok(paths.slice(1).every((p, i) => near(p[0], paths[i].at(-1))));
});
