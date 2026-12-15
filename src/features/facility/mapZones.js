export const zoneColors = { KEEP_OUT: '#e11d48', SPEED: '#2563eb', NO_STOP: '#d97706' };
export const zoneFillOpacity = .2;

export function polygonPoints(value) {
  try {
    const polygon = typeof value === 'string' ? JSON.parse(value) : value;
    const points = Array.isArray(polygon) ? polygon : polygon?.points;
    return Array.isArray(points) && points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) ? points : [];
  } catch { return []; }
}

// A saved zone can cross the map boundary even if all its original vertices are outside.
export function clipPolygonEdge(points, distance) {
  const clipped = [];
  let previous = points.at(-1);
  for (const point of points) {
    const from = distance(previous), to = distance(point);
    if (from * to < 0) {
      const t = from / (from - to);
      clipped.push({ x: previous.x + t * (point.x - previous.x), y: previous.y + t * (point.y - previous.y) });
    }
    if (to >= 0) clipped.push(point);
    previous = point;
  }
  return clipped;
}

export function clipMapPolygon(points, width, height) {
  if (points.length < 3 || points.some(p => !Number.isFinite(p?.x) || !Number.isFinite(p?.y))) return [];
  return [p => p.x, p => width - p.x, p => p.y, p => height - p.y].reduce(clipPolygonEdge, points);
}

export function mapZoneShapes(rows, mapId, project) {
  return rows.filter(zone => zone?.mapId === mapId && zone.active !== false)
    .map(zone => ({
      id: zone.zoneId, name: zone.zoneName || zone.zoneCode, type: zone.zoneType,
      color: zoneColors[zone.zoneType] ?? '#7c3aed', points: project(polygonPoints(zone.polygonJson)),
    }))
    .filter(zone => zone.points.length >= 3);
}
