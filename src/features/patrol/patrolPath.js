const DIAGONAL = Math.SQRT2;
const INFLATION_RADIUS_M = .45;
const COST_SCALING_PER_M = 3;
const DEFAULT_FREE_THRESHOLD = .196;
const SMOOTHING_TOLERANCE_M = .12;
const MAX_BEND_LOOKBACK = 8;
const MAX_PIVOT_SAMPLES = 16;

const MOVES = [
  [1, 0, 1], [0, 1, 1], [-1, 0, 1], [0, -1, 1],
  [1, 1, DIAGONAL], [-1, 1, DIAGONAL], [-1, -1, DIAGONAL], [1, -1, DIAGONAL],
];

function projectMap(geometry) {
  const { originXM, originYM, originYawRad, heightM, resolutionMPerPixel: resolution } = geometry;
  const c = Math.cos(originYawRad), s = Math.sin(originYawRad);
  return {
    toPixel([x, y]) {
      const dx = x - originXM, dy = y - originYM;
      return [(c * dx + s * dy) / resolution, (heightM + s * dx - c * dy) / resolution];
    },
    toWorld(x, y) {
      const a = x * resolution, b = heightM - y * resolution;
      return [originXM + c * a - s * b, originYM + s * a + c * b];
    },
  };
}

function markKeepOut(blocked, width, height, polygon) {
  // Like the Pi mask, include a cell's half diagonal so thin boundaries stay closed.
  const padding = DIAGONAL / 2;
  const left = Math.max(0, Math.floor(Math.min(...polygon.map(([x]) => x)) - padding));
  const right = Math.min(width, Math.ceil(Math.max(...polygon.map(([x]) => x)) + padding));
  const top = Math.max(0, Math.floor(Math.min(...polygon.map(([, y]) => y)) - padding));
  const bottom = Math.min(height, Math.ceil(Math.max(...polygon.map(([, y]) => y)) + padding));
  const edges = polygon.map(([x, y], index) => {
    const [nextX, nextY] = polygon[(index + 1) % polygon.length];
    const dx = nextX - x, dy = nextY - y;
    return { x, y, nextY, dx, dy, lengthSquared: dx * dx + dy * dy };
  });
  for (let row = top; row < bottom; row++) {
    for (let col = left; col < right; col++) {
      const cell = row * width + col;
      if (blocked[cell]) continue;
      const x = col + .5, y = row + .5;
      let inside = false;
      for (const edge of edges) {
        const dx = x - edge.x, dy = y - edge.y;
        const t = Math.max(0, Math.min(1, (dx * edge.dx + dy * edge.dy) / (edge.lengthSquared || 1)));
        const gapX = dx - t * edge.dx, gapY = dy - t * edge.dy;
        if (gapX * gapX + gapY * gapY <= .5 + 1e-10) { inside = true; break; }
        if ((edge.y > y) !== (edge.nextY > y) && dx < edge.dx * dy / edge.dy) inside = !inside;
      }
      if (inside) blocked[cell] = 1;
    }
  }
}

function travelWeights(blocked, width, height, resolution) {
  const weights = new Float32Array(blocked.length);
  // Two passes approximate distance to the closest wall, keep-out or map edge.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (blocked[i]) continue;
      let distance = Math.min(x + 1, y + 1, width - x, height - y);
      if (x) distance = Math.min(distance, weights[i - 1] + 1);
      if (y) {
        distance = Math.min(distance, weights[i - width] + 1);
        if (x) distance = Math.min(distance, weights[i - width - 1] + DIAGONAL);
        if (x + 1 < width) distance = Math.min(distance, weights[i - width + 1] + DIAGONAL);
      }
      weights[i] = distance;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (blocked[i]) continue;
      let distance = weights[i];
      if (x + 1 < width) distance = Math.min(distance, weights[i + 1] + 1);
      if (y + 1 < height) {
        distance = Math.min(distance, weights[i + width] + 1);
        if (x) distance = Math.min(distance, weights[i + width - 1] + DIAGONAL);
        if (x + 1 < width) distance = Math.min(distance, weights[i + width + 1] + DIAGONAL);
      }
      weights[i] = distance;
    }
  }
  const cutoff = Math.exp(-COST_SCALING_PER_M * INFLATION_RADIUS_M);
  for (let i = 0; i < weights.length; i++) {
    if (blocked[i]) continue;
    const distanceM = weights[i] * resolution;
    weights[i] = 1 + 1.5 * Math.max(0, Math.exp(-COST_SCALING_PER_M * distanceM) - cutoff);
  }
  return weights;
}

class MinHeap {
  entries = [];

  push(entry) {
    const entries = this.entries;
    let index = entries.length;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (entries[parent].priority <= entry.priority) break;
      entries[index] = entries[parent];
      index = parent;
    }
    entries[index] = entry;
  }

  pop() {
    const entries = this.entries;
    const first = entries[0], last = entries.pop();
    if (!entries.length) return first;
    let index = 0;
    while (index * 2 + 1 < entries.length) {
      const left = index * 2 + 1, right = left + 1;
      const child = right < entries.length && entries[right].priority < entries[left].priority ? right : left;
      if (entries[child].priority >= last.priority) break;
      entries[index] = entries[child];
      index = child;
    }
    entries[index] = last;
    return first;
  }
}

function searchGrid(width, height, weights, start, goal, costs, previous) {
  const goalX = goal % width, goalY = Math.floor(goal / width);
  const estimate = (x, y) => {
    const dx = Math.abs(goalX - x), dy = Math.abs(goalY - y);
    return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy);
  };
  costs.fill(Infinity);
  costs[start] = 0;
  const open = new MinHeap();
  open.push({ cell: start, cost: 0, priority: estimate(start % width, Math.floor(start / width)) });
  for (let entry = open.pop(); entry; entry = open.pop()) {
    const { cell, cost } = entry;
    if (cost !== costs[cell]) continue;
    if (cell === goal) return true;
    const x = cell % width, y = Math.floor(cell / width);
    for (const [dx, dy, length] of MOVES) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const next = ny * width + nx;
      if (!weights[next]) continue;
      // A diagonal touching a blocked side cell would cut through its corner.
      if (dx && dy && (!weights[cell + dx] || !weights[cell + dy * width])) continue;
      const candidate = cost + length * (weights[cell] + weights[next]) / 2;
      if (candidate >= costs[next]) continue;
      costs[next] = candidate;
      previous[next] = cell;
      open.push({ cell: next, cost: candidate, priority: candidate + estimate(nx, ny) });
    }
  }
  return false;
}

function clearShortcut(start, end, width, weights, maxWeight) {
  const dx = end % width - start % width;
  const dy = Math.floor(end / width) - Math.floor(start / width);
  const stepsX = Math.abs(dx), stepsY = Math.abs(dy);
  const stepX = Math.sign(dx), stepY = Math.sign(dy) * width;
  let cell = start, passedX = 0, passedY = 0;
  while (cell !== end) {
    // Compare the next grid boundary crossings using integers. At a corner,
    // check both side cells as well as the next cell on the line.
    const nextX = (2 * passedX + 1) * stepsY;
    const nextY = (2 * passedY + 1) * stepsX;
    if (nextX === nextY && (!weights[cell + stepX] || !weights[cell + stepY])) return false;
    if (nextX <= nextY) { cell += stepX; passedX++; }
    if (nextY <= nextX) { cell += stepY; passedY++; }
    if (!weights[cell] || weights[cell] > maxWeight) return false;
  }
  return true;
}

function smoothPath(cells, width, weights, resolution) {
  const toleranceSquared = (SMOOTHING_TOLERANCE_M / resolution) ** 2;
  function requiredBend(first, last) {
    if (last - first <= 1) return null;
    const start = cells[first], end = cells[last];
    const x = start % width, y = Math.floor(start / width);
    const dx = end % width - x, dy = Math.floor(end / width) - y;
    const lengthSquared = dx * dx + dy * dy;
    let split = (first + last) >> 1;
    let maxDeviation = 0, maxWeight = Math.max(weights[start], weights[end]);
    for (let i = first + 1; i < last; i++) {
      const offsetX = cells[i] % width - x, offsetY = Math.floor(cells[i] / width) - y;
      const t = Math.max(0, Math.min(1, (offsetX * dx + offsetY * dy) / lengthSquared));
      const deviation = (offsetX - t * dx) ** 2 + (offsetY - t * dy) ** 2;
      if (deviation > maxDeviation) { maxDeviation = deviation; split = i; }
      maxWeight = Math.max(maxWeight, weights[cells[i]]);
    }
    // Allow longer shortcuts in open space. Close to walls, keep the bend and
    // clearance preference unless the shortcut is within the smoothing tolerance.
    const limit = maxDeviation <= toleranceSquared ? maxWeight + .03 : 1.08;
    return weights[start] <= limit && clearShortcut(start, end, width, weights, limit) ? null : split;
  }

  // A straight corridor can straddle several splits. Join across them only
  // when the same deviation, clearance and corner checks pass on the raw path.
  const bends = [0];
  function appendBend(last) {
    let anchor = Math.max(0, bends.length - MAX_BEND_LOOKBACK);
    while (anchor < bends.length - 1 && requiredBend(bends[anchor], last) !== null) anchor++;
    bends.length = anchor + 1;

    // A short zigzag at a turn may need one bend instead of two. Only try
    // points on the original path and bound the work for long corridors.
    if (bends.length >= 3) {
      const first = bends.at(-3);
      const step = Math.ceil((last - first) / MAX_PIVOT_SAMPLES);
      for (let mid = first + step; mid < last; mid += step) {
        if (requiredBend(first, mid) === null && requiredBend(mid, last) === null) {
          bends.splice(-2, 2, mid);
          break;
        }
      }
    }
    bends.push(last);
  }

  const pending = [cells.length - 1];
  while (pending.length) {
    const last = pending.pop();
    const split = requiredBend(bends.at(-1), last);
    if (split === null) appendBend(last);
    else pending.push(last, split);
  }
  return bends.map(index => cells[index]);
}

function worldPath(start, goal, previous, width, weights, resolution, toWorld, from, to) {
  const cells = [goal];
  for (let cell = goal; cell !== start;) {
    cell = previous[cell];
    cells.push(cell);
  }
  cells.reverse();
  const path = smoothPath(cells, width, weights, resolution)
    .map(cell => toWorld(cell % width + .5, Math.floor(cell / width) + .5));
  // The short connectors at the endpoints both lie inside their starting cells.
  if (Math.hypot(from[0] - path[0][0], from[1] - path[0][1]) <= 1e-9) path[0] = from;
  else path.unshift(from);
  if (Math.hypot(to[0] - path.at(-1)[0], to[1] - path.at(-1)[1]) <= 1e-9) path[path.length - 1] = to;
  else path.push(to);
  return path;
}

// Return one independent path per pair of consecutive stops. Null marks an unreachable leg.
export function planPatrolPaths(image, geometry, metadata, stops, keepOut) {
  const { width, height, data } = image;
  const threshold = metadata.free_thresh ?? DEFAULT_FREE_THRESHOLD;
  if ((metadata.mode && metadata.mode !== 'trinary') || !Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new Error('Invalid occupancy metadata');
  }
  const negate = metadata.negate === true || metadata.negate === 1;
  const blocked = new Uint8Array(width * height);
  for (let i = 0; i < blocked.length; i++) {
    const offset = i * 4;
    const shade = Math.round(.299 * data[offset] + .587 * data[offset + 1] + .114 * data[offset + 2]);
    const occupancy = (negate ? shade : 255 - shade) / 255;
    // Older scans may have a loose threshold despite using gray 205 for unknown.
    blocked[i] = data[offset + 3] !== 255 || (!negate && shade === 205) || occupancy >= threshold;
  }
  const { toPixel, toWorld } = projectMap(geometry);
  for (const polygon of keepOut) markKeepOut(blocked, width, height, polygon.map(toPixel));
  const cells = stops.map(point => {
    if (!point) return -1;
    const [x, y] = toPixel(point).map(Math.floor);
    return x >= 0 && x < width && y >= 0 && y < height && !blocked[y * width + x] ? y * width + x : -1;
  });
  const weights = travelWeights(blocked, width, height, geometry.resolutionMPerPixel);
  const costs = new Float64Array(blocked.length), previous = new Int32Array(blocked.length);
  return cells.slice(1).map((goal, index) => {
    const start = cells[index];
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [stops[index], stops[index + 1]];
    if (!searchGrid(width, height, weights, start, goal, costs, previous)) return null;
    return worldPath(start, goal, previous, width, weights, geometry.resolutionMPerPixel, toWorld, stops[index], stops[index + 1]);
  });
}
