import { newFeature } from './mapPresentation.js';

const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const parallelTolerance = Math.sin(12 * Math.PI / 180);

// Divide larger drawings into bounding boxes so nearby walls can be found
// without comparing every traced segment with every saved vertex.
function wallBounds(edges) {
  if (!edges.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { start, end } of edges) {
    minX = Math.min(minX, start.x, end.x); maxX = Math.max(maxX, start.x, end.x);
    minY = Math.min(minY, start.y, end.y); maxY = Math.max(maxY, start.y, end.y);
  }
  const bounds = { minX, minY, maxX, maxY };
  if (edges.length <= 24) return { ...bounds, edges };
  const axis = maxX - minX >= maxY - minY ? 'x' : 'y';
  edges.sort((a, b) => (a.start[axis] + a.end[axis]) - (b.start[axis] + b.end[axis]));
  const middle = Math.floor(edges.length / 2);
  return { ...bounds, left: wallBounds(edges.slice(0, middle)), right: wallBounds(edges.slice(middle)) };
}

function nearbyEdges(tree, a, b, tolerance) {
  const minX = Math.min(a.x, b.x) - tolerance, maxX = Math.max(a.x, b.x) + tolerance;
  const minY = Math.min(a.y, b.y) - tolerance, maxY = Math.max(a.y, b.y) + tolerance;
  const candidates = [];
  function visit(node) {
    if (minX > node.maxX || maxX < node.minX || minY > node.maxY || maxY < node.minY) return;
    if (node.edges) candidates.push(...node.edges);
    else { visit(node.left); visit(node.right); }
  }
  visit(tree);
  return candidates;
}

// Project an already drawn wall onto the scan segment only where both follow
// the same line. A perpendicular crossing must leave both walls intact.
function uncoveredSpans(a, b, edges, tolerance) {
  const length = distance(a, b);
  if (!length) return [];
  const dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
  const covered = [];
  for (const { start, end } of edges) {
    const ex = end.x - start.x, ey = end.y - start.y;
    const edgeLength = Math.hypot(ex, ey);
    if (!edgeLength || Math.abs(dx * ey - dy * ex) > parallelTolerance * edgeLength) continue;
    const projection = (start.x - a.x) * dx + (start.y - a.y) * dy;
    const along = ex * dx + ey * dy;
    const left = Math.max(0, Math.min(projection, projection + along));
    const right = Math.min(length, Math.max(projection, projection + along));
    if (right <= left) continue;
    const offset = (start.y - a.y) * dx - (start.x - a.x) * dy;
    const slope = (ey * dx - ex * dy) / along;
    if (Math.abs(offset + (left - projection) * slope) > tolerance
      || Math.abs(offset + (right - projection) * slope) > tolerance) continue;
    covered.push([left, right]);
  }
  if (!covered.length) return [[a, b]];
  const pointAt = t => t === 0 ? a : t === length ? b : { x: a.x + dx * t, y: a.y + dy * t };
  const spans = [];
  let cursor = 0;
  for (const [left, right] of covered.sort((first, second) => first[0] - second[0])) {
    if (left - cursor > tolerance) spans.push([pointAt(cursor), pointAt(left)]);
    cursor = Math.max(cursor, right);
  }
  if (length - cursor > tolerance) spans.push([pointAt(cursor), b]);
  return spans;
}

function uncoveredPaths(points, tree, tolerance) {
  if (!tree) return [points];
  const paths = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    for (const [start, end] of uncoveredSpans(a, b, nearbyEdges(tree, a, b, tolerance), tolerance)) {
      const previous = paths.at(-1);
      if (previous?.at(-1) === start) previous.push(end);
      else paths.push([start, end]);
    }
  }
  return paths;
}

function pathLength(points) {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
  return length;
}

export function buildScanWallFeatures(paths, features, source) {
  const traced = new Set(), edges = [];
  for (const feature of features) {
    if (feature.type !== 'WALL') continue;
    const match = /^scan-wall-(\d+)-\d+$/.exec(feature.id);
    // Keep user corrections when the same immutable scan is traced again.
    if (match) traced.add(Number(match[1]));
    for (let i = 1; i < feature.points.length; i++) {
      edges.push({ start: feature.points[i - 1], end: feature.points[i] });
    }
  }
  const cellSize = source.resolutionMPerPixel || source.widthM / source.widthPx || 0;
  const tolerance = 1.25 * cellSize;
  const groups = [];
  const tree = paths.some((_, i) => !traced.has(i)) ? wallBounds(edges) : null;
  paths.forEach((points, index) => {
    if (traced.has(index)) return;
    const parts = uncoveredPaths(points, tree, tolerance);
    if (!parts.length) return;
    const length = parts.reduce((sum, line) => sum + pathLength(line), 0);
    groups.push({ parts, length, index });
  });
  const added = [];
  let omitted = 0;
  for (const { parts, index } of groups.sort((a, b) => b.length - a.length)) {
    if (features.length + added.length + parts.length > 500) {
      omitted += parts.length;
      continue;
    }
    parts.forEach((points, part) => added.push({
      ...newFeature('WALL', points, source, `scan-wall-${index}-${part}`), label: '',
    }));
  }
  return { added, omitted };
}
