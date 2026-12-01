import { normalizeRotation } from '../facility/mapPresentationView.js';

export function mapRotation3D(saved, detected = 0) {
  return normalizeRotation(Number.isFinite(saved) ? saved : Number.isFinite(detected) ? detected : 0);
}

// SVG/image +Y points down; a Three.js map uses +Z for the same direction.
// Rotating the common XZ group by -degrees preserves all pixel/ROS relationships.
export function mapPoint3D(point, metadata, degrees = 0) {
  const scale = metadata.resolution_m_per_pixel;
  const x = (point.x - metadata.width_px / 2) * scale;
  const z = (point.y - metadata.height_px / 2) * scale;
  const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: c * x - s * z, z: s * x + c * z };
}

// The editor measures metres from the bottom-left corner of the map.
export function localPoint3D(point, source) {
  return { x: point.x - source.widthM / 2, z: source.heightM / 2 - point.y };
}

export function visibleFloorBounds(image, scale, degrees = 0) {
  const { data, width, height } = image;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const metadata = { width_px: width, height_px: height, resolution_m_per_pixel: scale };
  const angle = degrees * Math.PI / 180;
  const margin = scale / 2 * (Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle)));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] < 128) continue;
    const point = mapPoint3D({ x: x + .5, y: y + .5 }, metadata, degrees);
    minX = Math.min(minX, point.x - margin); maxX = Math.max(maxX, point.x + margin);
    minZ = Math.min(minZ, point.z - margin); maxZ = Math.max(maxZ, point.z + margin);
  }
  if (!Number.isFinite(minX)) return { minX: -width * scale / 2, maxX: width * scale / 2, minZ: -height * scale / 2, maxZ: height * scale / 2 };
  return { minX, maxX, minZ, maxZ };
}
