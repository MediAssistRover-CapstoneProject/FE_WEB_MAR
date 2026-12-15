import { insideMap, presentationFeatureKind, worldToLocal } from './mapPresentation.js';
import { fullMapOutline } from './mapDisplayImage.js';

// Presentation transforms never change the map's local grid or ROS coordinates.
// Positive angles follow SVG's clockwise rotation in its x-right / y-down plane.
export function normalizeRotation(degrees) {
  if (!Number.isFinite(degrees)) throw new RangeError('Góc xoay phải là số hữu hạn.');
  let value = Math.round((((degrees + 180) % 360 + 360) % 360 - 180) * 1e6) / 1e6;
  if (value >= 180) value -= 360;
  return value === 0 ? 0 : value;
}

function dimensions(source) {
  if (!Number.isFinite(source?.widthM) || !Number.isFinite(source?.heightM) || source.widthM <= 0 || source.heightM <= 0) {
    throw new RangeError('Kích thước map phải là số dương hữu hạn.');
  }
  return { width: source.widthM, height: source.heightM };
}

function finitePoint(point) {
  if (!Number.isFinite(point?.x) || !Number.isFinite(point?.y)) throw new TypeError('Tọa độ phải là số hữu hạn.');
}

function rotateSvg(point, width, height, degrees) {
  const radians = normalizeRotation(degrees) * Math.PI / 180;
  const cosine = Math.cos(radians), sine = Math.sin(radians);
  // Exact quarter-turns must not leave a tiny negative vertex outside the map.
  const c = Math.abs(cosine) < 1e-12 ? 0 : cosine, s = Math.abs(sine) < 1e-12 ? 0 : sine;
  const dx = point.x - width / 2, dy = point.y - height / 2;
  return { x: width / 2 + c * dx - s * dy, y: height / 2 + s * dx + c * dy };
}

export function toView(point, source, degrees = 0) {
  const { width, height } = dimensions(source);
  finitePoint(point);
  return rotateSvg({ x: point.x, y: height - point.y }, width, height, degrees);
}

export function fromView(point, source, degrees = 0) {
  const { width, height } = dimensions(source);
  finitePoint(point);
  const raw = rotateSvg(point, width, height, -degrees), epsilon = Math.max(1, width, height) * 1e-10;
  const snap = (value, maximum) => Math.abs(value) < epsilon ? 0 : Math.abs(value - maximum) < epsilon ? maximum : value;
  return { x: snap(raw.x, width), y: snap(height - raw.y, height) };
}

export function rotationBounds(source, degrees = 0) {
  const { width, height } = dimensions(source);
  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }].map(point => toView(point, source, degrees));
  const minX = Math.min(...corners.map(point => point.x)), maxX = Math.max(...corners.map(point => point.x));
  const minY = Math.min(...corners.map(point => point.y)), maxY = Math.max(...corners.map(point => point.y));
  return { x: minX === 0 ? 0 : minX, y: minY === 0 ? 0 : minY, width: maxX - minX, height: maxY - minY };
}

export const isVisibleMapFeature = feature => !['DOOR', 'CORRIDOR', 'LANDMARK'].includes(presentationFeatureKind(feature));

export function contentBounds(source, features = [], endpoints = [], degrees = 0, { outline = [], localPoints = [], tight = false } = {}) {
  const full = rotationBounds(source, degrees);
  if (outline === fullMapOutline) return full;

  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, count = 0;
  const include = point => {
    if (!point || !insideMap(point, source)) return;
    const { x, y } = toView(point, source, degrees);
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y); count++;
  };
  for (const point of outline) include({ x: point.x * source.widthM, y: point.y * source.heightM });
  const visible = features.filter(isVisibleMapFeature);
  if (!outline.length && !visible.length && !localPoints.length) return full;
  for (const feature of visible) for (const point of feature.points ?? []) include(point);
  if (endpoints.length) {
    const origin = { originXM: source.originXM ?? 0, originYM: source.originYM ?? 0, originYawRad: source.originYawRad ?? 0 };
    for (const endpoint of endpoints) include(worldToLocal(endpoint, origin));
  }
  for (const point of localPoints) include(point);
  if (count < 3) return full;
  if (tight && right > left && bottom > top) return { x: left, y: top, width: right - left, height: bottom - top };

  const padX = outline.length ? Math.max(full.width * .01, (right - left) * .04) : Math.max(.25, (right - left) * .07);
  const padY = outline.length ? Math.max(full.height * .01, (bottom - top) * .04) : Math.max(.25, (bottom - top) * .07);
  left = Math.max(full.x, left - padX); right = Math.min(full.x + full.width, right + padX);
  top = Math.max(full.y, top - padY); bottom = Math.min(full.y + full.height, bottom + padY);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function viewRectangle(a, b, source, degrees = 0) {
  const start = toView(a, source, degrees), end = toView(b, source, degrees);
  const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x), top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
  return [{ x: left, y: bottom }, { x: right, y: bottom }, { x: right, y: top }, { x: left, y: top }].map(point => fromView(point, source, degrees));
}

export function straightenRotation(a, b, source, currentDegrees = 0) {
  const start = toView(a, source, currentDegrees), end = toView(b, source, currentDegrees);
  if (Math.hypot(end.x - start.x, end.y - start.y) <= Math.max(1, source.widthM, source.heightM) * 1e-10) return null;
  const angle = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI;
  // Treat a wall as an undirected line, so reversing the picked points gives
  // the same correction, including a diagonal exactly between the two axes.
  const misalignment = ((angle + 45) % 90 + 90) % 90 - 45;
  return normalizeRotation(currentDegrees - misalignment);
}
