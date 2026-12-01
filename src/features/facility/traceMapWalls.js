// Neighbour bits run clockwise from north. A padded border lets walls touch
// the edge of the image without joining pixels on opposite sides of a row.
const bitCount = new Uint8Array(256);
const thin = [new Uint8Array(256), new Uint8Array(256)];
for (let mask = 1; mask < 256; mask++) {
  bitCount[mask] = bitCount[mask >> 1] + (mask & 1);
  const rotated = ((mask << 1) | (mask >> 7)) & 255;
  const starts = mask & ~rotated;
  if (bitCount[mask] < 2 || bitCount[mask] > 6 || !starts || (starts & (starts - 1))) continue;
  // The two Zhang-Suen thinning passes remove opposite boundaries while
  // preserving connectivity, stroke endpoints and the holes in closed walls.
  const north = mask & 1, east = mask & 4, south = mask & 16, west = mask & 64;
  thin[0][mask] = !(north && east && south) && !(east && south && west);
  thin[1][mask] = !(north && east && west) && !(north && south && west);
}

function neighbours(pixels, i, offsets) {
  let mask = 0;
  for (let d = 0; d < 8; d++) mask |= pixels[i + offsets[d]] << d;
  return mask;
}

function centerlines(pixels, offsets) {
  const boundary = new Set();
  for (let i = 0; i < pixels.length; i++) {
    if (pixels[i] && neighbours(pixels, i, offsets) !== 255) boundary.add(i);
  }
  const pending = [boundary, new Set(boundary)];
  while (pending[0].size || pending[1].size) {
    for (let pass = 0; pass < 2; pass++) {
      const remove = [];
      for (const i of pending[pass]) {
        if (pixels[i] && thin[pass][neighbours(pixels, i, offsets)]) remove.push(i);
      }
      pending[pass].clear();
      for (const i of remove) pixels[i] = 0;
      for (const i of remove) {
        for (const offset of offsets) {
          const next = i + offset;
          if (pixels[next]) {
            pending[0].add(next);
            pending[1].add(next);
          }
        }
      }
    }
  }
}

function skeletonLinks(pixels, offsets) {
  const links = new Uint8Array(pixels.length);
  for (let i = 0; i < pixels.length; i++) {
    if (!pixels[i]) continue;
    let mask = neighbours(pixels, i, offsets);
    // A stair-step has only one path around its corner. Keeping the diagonal
    // shortcut as well would turn every bend into a tiny triangular junction.
    for (let d = 1; d < 8; d += 2) {
      if (mask & ((1 << (d - 1)) | (1 << ((d + 1) % 8)))) mask &= ~(1 << d);
    }
    links[i] = mask;
  }
  return links;
}

const direction = mask => 31 - Math.clz32(mask & -mask);
const reverseBit = d => 1 << ((d + 4) % 8);

function trimSpurs(links, offsets, minLength) {
  for (let start = 0; start < links.length; start++) {
    if (bitCount[links[start]] !== 1) continue;
    const branch = [];
    let i = start, available = links[i], length = 0;
    while (available && length < minLength) {
      const d = direction(available);
      branch.push(i);
      i += offsets[d];
      length += d % 2 ? Math.SQRT2 : 1;
      if (bitCount[links[i]] !== 2) {
        if (length < minLength && bitCount[links[i]] > 2) {
          for (const cell of branch) links[cell] = 0;
          links[i] &= ~reverseBit(d);
        }
        break;
      }
      available = links[i] & ~reverseBit(d);
    }
  }
}

function traceChains(links, offsets, minLength) {
  const remaining = links.slice(), chains = [], groups = new Map();
  function walk(start) {
    const cells = [start];
    let i = start, length = 0;
    do {
      const d = direction(remaining[i]), next = i + offsets[d];
      remaining[i] &= ~(1 << d);
      remaining[next] &= ~reverseBit(d);
      cells.push(next);
      length += d % 2 ? Math.SQRT2 : 1;
      i = next;
    } while (bitCount[links[i]] === 2 && remaining[i]);
    if (length >= minLength) {
      chains.push({ cells, length });
    } else if (bitCount[links[start]] > 2 && bitCount[links[i]] > 2 && start !== i) {
      // A noisy junction can have several branch pixels joined by tiny edges.
      // Collapse only physically connected branches, keeping door gaps open.
      const first = groups.get(start) ?? new Set([start]), second = groups.get(i) ?? new Set([i]);
      if (first !== second) {
        const [large, small] = first.size >= second.size ? [first, second] : [second, first];
        for (const cell of small) large.add(cell);
        groups.set(start, large);
        groups.set(i, large);
        for (const cell of small) groups.set(cell, large);
      }
    }
  }
  for (let i = 0; i < links.length; i++) {
    if (bitCount[links[i]] !== 2) while (remaining[i]) walk(i);
  }
  // The only unused edges now belong to loops without any junction.
  for (let i = 0; i < links.length; i++) if (remaining[i]) walk(i);
  return { chains, groups };
}

function simplify(points, tolerance) {
  // Iterative Ramer-Douglas-Peucker also handles loops (first == last).
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const pending = [[0, points.length - 1]];
  while (pending.length) {
    const [first, last] = pending.pop(), a = points[first], b = points[last];
    const dx = b.x - a.x, dy = b.y - a.y, squared = dx * dx + dy * dy;
    let worst = tolerance * tolerance, split = -1;
    for (let i = first + 1; i < last; i++) {
      const x = points[i].x - a.x, y = points[i].y - a.y;
      const t = squared ? Math.max(0, Math.min(1, (x * dx + y * dy) / squared)) : 0;
      const distance = (x - t * dx) ** 2 + (y - t * dy) ** 2;
      if (distance > worst) {
        worst = distance;
        split = i;
      }
    }
    if (split !== -1) {
      keep[split] = 1;
      pending.push([first, split], [split, last]);
    }
  }
  const corners = [];
  keep.forEach((value, i) => { if (value) corners.push(i); });
  return corners;
}

function dominantAngle(paths) {
  let cosine = 0, sine = 0, total = 0;
  const directions = [];
  for (const { points, corners } of paths) for (let i = 1; i < corners.length; i++) {
    const first = corners[i - 1], last = corners[i], a = points[first], b = points[last];
    const length = Math.hypot(a.x - b.x, a.y - b.y);
    if (length < 8) continue;
    // Use the interior of the stroke to estimate its direction. The skeleton
    // often drifts a couple of pixels just where it meets another wall.
    const trim = Math.floor((last - first) / 8), n = last - first + 1 - 2 * trim;
    let sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
    for (let j = first + trim; j <= last - trim; j++) {
      const x = points[j].x - a.x, y = points[j].y - a.y;
      sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y;
    }
    const angle = .5 * Math.atan2(2 * (xy - sx * sy / n), xx - yy - (sx * sx - sy * sy) / n);
    const weight = length * Math.min(length, 60);
    cosine += weight * Math.cos(4 * angle);
    sine += weight * Math.sin(4 * angle);
    total += weight;
    directions.push({ angle, weight });
  }
  if (!total || Math.hypot(cosine, sine) / total < .8) return null;
  // The weighted median prevents a genuine diagonal wall from skewing the
  // reference axes of an otherwise rectangular building.
  const center = Math.atan2(sine, cosine) / 4, quarter = Math.PI / 2;
  for (const d of directions) d.angle -= quarter * Math.round((d.angle - center) / quarter);
  directions.sort((a, b) => a.angle - b.angle);
  let weight = 0;
  return directions.find(d => (weight += d.weight) >= total / 2).angle;
}

const fitTolerance = 2.8; // Maximum perpendicular adjustment in source pixels.

function fitRun(points, first, last) {
  const a = points[first], b = points[last];
  const du = Math.abs(a.u - b.u), dv = Math.abs(a.v - b.v);
  const span = Math.max(du, dv), axis = du > dv ? 'v' : 'u';
  if (span < 3 || Math.min(du, dv) > Math.max(1, span * .24)) return null;
  let low = Infinity, high = -Infinity, sum = 0;
  for (let i = first; i <= last; i++) {
    const n = points[i][axis];
    sum += n;
    low = Math.min(low, n);
    high = Math.max(high, n);
    if (high - low > fitTolerance * 2) return null;
  }
  const count = last - first + 1, mean = sum / count;
  return Math.max(high - mean, mean - low) <= fitTolerance ? { axis, sum, count } : null;
}

function followsInk(path, occupied, width, height) {
  const stride = width + 2, radius = 1.4;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
    for (let j = 0; j <= steps; j++) {
      const t = steps ? j / steps : 0, x = a.x + t * (b.x - a.x), y = a.y + t * (b.y - a.y);
      const col = Math.floor(x), row = Math.floor(y);
      if (occupied[(row + 1) * stride + col + 1]) continue;
      let hit = false;
      for (let cy = Math.max(0, row - 2); !hit && cy <= Math.min(height - 1, row + 2); cy++) {
        for (let cx = Math.max(0, col - 2); cx <= Math.min(width - 1, col + 2); cx++) {
          if (!occupied[(cy + 1) * stride + cx + 1]) continue;
          const dx = Math.max(0, cx - x, x - cx - 1), dy = Math.max(0, cy - y, y - cy - 1);
          if (dx * dx + dy * dy <= radius * radius) { hit = true; break; }
        }
      }
      if (!hit) return false;
    }
  }
  return true;
}

function straightenPaths(paths, occupied, width, height) {
  const original = paths.map(({ points, corners }) => corners.map(i => points[i]));
  const angle = dominantAngle(paths);
  if (angle === null) return original;
  const c = Math.cos(angle), s = Math.sin(angle), nodes = new Map(), runs = [];
  function node(p) {
    const key = p.x + ',' + p.y;
    if (!nodes.has(key)) nodes.set(key, { ...p });
    return nodes.get(key);
  }
  const fitted = paths.map(({ points, corners }) => {
    const rotated = points.map(p => ({ ...p, u: c * p.x + s * p.y, v: -s * p.x + c * p.y }));
    let start = 0;
    const vertices = [node(rotated[0])];
    while (start < corners.length - 1) {
      let end = start + 1, fit = fitRun(rotated, corners[start], corners[end]);
      // Absorb short bevels and raster wobbles only when the entire run stays
      // close to one line and travels in one direction along it.
      while (end + 1 < corners.length) {
        const next = fitRun(rotated, corners[start], corners[end + 1]);
        if (!next) break;
        const axis = next.axis === 'u' ? 'v' : 'u';
        const a = rotated[corners[start]][axis], b = rotated[corners[end]][axis], d = rotated[corners[end + 1]][axis];
        if ((b - a) * (d - b) < -1) break;
        fit = next;
        end++;
      }
      const a = vertices.at(-1), b = node(rotated[corners[end]]);
      if (fit) runs.push({ ...fit, a, b });
      vertices.push(b);
      start = end;
    }
    return vertices;
  });
  for (const axis of ['u', 'v']) {
    const attached = new Map();
    for (const run of runs) if (run.axis === axis) for (const p of [run.a, run.b]) {
      if (!attached.has(p)) attached.set(p, []);
      attached.get(p).push(run);
    }
    // Collinear segments on both sides of a T must agree on one position.
    // Door jambs have independent endpoints and are never joined across gaps.
    for (const first of attached.keys()) {
      const group = [], pending = [first];
      let sum = 0, count = 0;
      while (pending.length) {
        const p = pending.pop(), adjacent = attached.get(p);
        if (!adjacent) continue;
        group.push(p);
        attached.delete(p);
        for (const run of adjacent) {
          if (run.a === p) { sum += run.sum; count += run.count; }
          pending.push(run.a === p ? run.b : run.a);
        }
      }
      for (const p of group) p[axis] += Math.max(-fitTolerance, Math.min(fitTolerance, sum / count - p[axis]));
    }
  }
  for (const p of nodes.values()) {
    p.x = Math.max(.5, Math.min(width - .5, c * p.u - s * p.v));
    p.y = Math.max(.5, Math.min(height - .5, s * p.u + c * p.v));
  }
  // A scan can drift across a floor even if its local angles look orthogonal.
  // Accept the fit as a whole so every incident wall keeps the same junction.
  return fitted.every(path => followsInk(path, occupied, width, height)) ? fitted : original;
}

/** Trace opaque black scan pixels into editable WALL polylines in local metres. */
export function traceMapWalls({ data, width, height }, source) {
  if (!data || !Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 ||
      data.length !== width * height * 4 || !Number.isFinite(source?.widthM) || !Number.isFinite(source?.heightM) ||
      source.widthM <= 0 || source.heightM <= 0) return [];
  const stride = width + 2;
  const occupied = new Uint8Array(stride * (height + 2));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = 4 * (y * width + x);
    if (data[i + 3] >= 128 && Math.max(data[i], data[i + 1], data[i + 2]) <= 90) occupied[(y + 1) * stride + x + 1] = 1;
  }
  const offsets = [-stride, 1 - stride, 1, 1 + stride, stride, stride - 1, -1, -stride - 1];
  const pixels = occupied.slice();
  centerlines(pixels, offsets);
  const links = skeletonLinks(pixels, offsets);
  const scaleX = source.widthM / width, scaleY = source.heightM / height;
  const pixelM = Math.max(scaleX, scaleY);
  const minLength = Math.max(3, Math.min(12, .12 / pixelM));
  trimSpurs(links, offsets, minLength);
  const { chains, groups } = traceChains(links, offsets, minLength);
  const point = i => ({ x: i % stride - .5, y: Math.floor(i / stride) - .5 });
  const junctions = new Map();
  for (const group of new Set(groups.values())) {
    const center = { x: 0, y: 0 };
    for (const cell of group) {
      const p = point(cell);
      center.x += p.x / group.size;
      center.y += p.y / group.size;
    }
    for (const cell of group) junctions.set(cell, center);
  }
  const paths = [];
  for (const { cells, length } of chains) {
    const points = cells.map(cell => junctions.get(cell) ?? point(cell));
    const a = points[0], b = points.at(-1), closed = a.x === b.x && a.y === b.y;
    if (closed && length < minLength * 2) continue;
    const corners = simplify(points, Math.max(1.25, Math.min(3, .015 / pixelM)));
    if (closed && corners.length < 4) continue;
    paths.push({ points, corners });
  }
  const walls = [];
  for (const vertices of straightenPaths(paths, occupied, width, height)) {
    const local = vertices.map(p => ({ x: p.x * scaleX, y: (height - p.y) * scaleY }));
    // The presentation API accepts at most 128 vertices per feature.
    for (let first = 0; first < local.length - 1; first += 127) walls.push(local.slice(first, first + 128));
  }
  return walls;
}
