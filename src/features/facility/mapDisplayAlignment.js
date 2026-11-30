import { normalizeRotation } from './mapPresentationView.js';

// Choose the nearest quarter-turn equivalent so auto alignment never flips a map.
export function nearestAlignment(angle, current = 0) {
  if (!Number.isFinite(angle)) return null;
  return normalizeRotation(current + ((angle - current + 45) % 90 + 90) % 90 - 45);
}

export function featureAlignment(features = [], current = 0) {
  let x = 0, y = 0, length = 0;
  for (const feature of features) {
    if (!['WALL', 'ROOM', 'CORRIDOR'].includes(feature.type) || !Array.isArray(feature.points)) continue;
    const points = feature.points;
    const count = feature.type === 'WALL' ? points.length - 1 : points.length;
    for (let i = 0; i < count; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      const dx = b?.x - a?.x, dy = a?.y - b?.y, weight = Math.hypot(dx, dy);
      if (!Number.isFinite(weight) || weight < .05) continue;
      const angle = Math.atan2(dy, dx) * 4;
      x += Math.cos(angle) * weight; y += Math.sin(angle) * weight; length += weight;
    }
  }
  if (length < .5 || Math.hypot(x, y) / length < .7) return null;
  return nearestAlignment(-Math.atan2(y, x) * 180 / Math.PI / 4, current);
}

// Radon-style projections of occupied/free boundaries find the dominant wall axes.
// Unknown grey cells, solid black areas and the image border are not reference walls.
export function imageAlignment({ data, width, height }) {
  if (!data || width < 16 || height < 16) return null;
  const points = [], light = (x, y) => {
    const i = (y * width + x) * 4;
    return data[i + 3] > 127 && (data[i] + data[i + 1] + data[i + 2]) / 3 > 225;
  };
  for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 128 || (data[i] + data[i + 1] + data[i + 2]) / 3 > 90) continue;
    if (light(x - 1, y) || light(x + 1, y) || light(x, y - 1) || light(x, y + 1)) points.push([x - width / 2, y - height / 2]);
  }
  if (points.length < 60) return null;
  const stride = Math.max(1, Math.ceil(points.length / 6000)), size = Math.ceil(Math.hypot(width, height)) + 4, center = size / 2;
  const score = degrees => {
    const angle = degrees * Math.PI / 180, c = Math.cos(angle), s = Math.sin(angle);
    const xs = new Uint32Array(size), ys = new Uint32Array(size);
    for (let i = 0; i < points.length; i += stride) {
      const [x, y] = points[i]; xs[Math.round(center + c * x - s * y)]++; ys[Math.round(center + s * x + c * y)]++;
    }
    let sum = 0;
    for (let i = 0; i < size; i++) sum += xs[i] ** 2 + ys[i] ** 2;
    return sum;
  };
  const samples = [];
  for (let angle = -45; angle < 45; angle += .5) samples.push({ angle, score: score(angle) });
  samples.sort((a, b) => b.score - a.score);
  if (samples[0].score < samples[Math.floor(samples.length / 2)].score * 1.35) return null;
  let best = samples[0];
  for (let angle = best.angle - .5; angle <= samples[0].angle + .5; angle += .1) {
    const value = score(angle); if (value > best.score) best = { angle, score: value };
  }
  return nearestAlignment(Math.round(best.angle * 10) / 10);
}

export function geometryDisplay(map, rotation = 0) {
  const x = Number(map.originXM), y = Number(map.originYM), w = Number(map.widthM), h = Number(map.heightM), yaw = Number(map.originYawRad || 0);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const corners = [[0, 0], [w, 0], [w, h], [0, h]].map(([a, b]) => [x + c * a - s * b, -(y + s * a + c * b)]);
  const center = [x + c * w / 2 - s * h / 2, -(y + s * w / 2 + c * h / 2)];
  const angle = normalizeRotation(rotation + yaw * 180 / Math.PI), r = angle * Math.PI / 180;
  const rotated = corners.map(([a, b]) => [center[0] + Math.cos(r) * (a - center[0]) - Math.sin(r) * (b - center[1]), center[1] + Math.sin(r) * (a - center[0]) + Math.cos(r) * (b - center[1])]);
  const xs = rotated.map(p => p[0]), ys = rotated.map(p => p[1]);
  return { angle, center, corners, x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}
