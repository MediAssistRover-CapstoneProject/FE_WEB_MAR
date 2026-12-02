import { normalizeRotation } from '../facility/mapPresentationView.js';
import { visibleMapOutline } from '../facility/mapDisplayImage.js';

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
  const { width, height } = image;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const metadata = { width_px: width, height_px: height, resolution_m_per_pixel: scale };
  for (const vertex of visibleMapOutline(image)) {
    const pixel = { x: Math.round(vertex.x * width), y: Math.round((1 - vertex.y) * height) };
    const point = mapPoint3D(pixel, metadata, degrees);
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minZ = Math.min(minZ, point.z); maxZ = Math.max(maxZ, point.z);
  }
  return { minX, maxX, minZ, maxZ };
}
