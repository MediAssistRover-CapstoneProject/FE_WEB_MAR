import { mapGeometry } from './mapCoordinates.js';

export const pointFloorWarning = 'Chỉ được đặt điểm đích trên phần sàn trắng đã quét.';
export const zoneEdgeWarning = 'Đỉnh và cạnh vùng phải nằm trên phần sàn trắng đã quét.';
export const zoneFloorWarning = 'Toàn bộ vùng phải nằm trên sàn trắng. Hãy chỉnh các đỉnh để vùng không cắt tường hoặc phủ phần chưa quét.';
export const floorUnavailable = 'Chưa đọc được phần sàn của bản đồ để kiểm tra tọa độ.';
const storedMetres = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 4 });

// Keep the floor grid in map order (row zero at the bottom), independent of the SVG viewport.
export function mapFloor(metadata, rgba) {
  const { width_px: width, height_px: height } = metadata;
  const geometry = mapGeometry(metadata);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width * height > 4_000_000 || rgba.length !== width * height * 4) {
    throw Error(floorUnavailable);
  }
  // Older image metadata omits YAML occupancy settings. Its standard scan palette
  // uses white for floor, black for walls and 205 for unexplored space.
  const threshold = metadata.free_thresh ?? 0.196;
  const negate = metadata.negate === 1 || metadata.negate === true;
  const trinary = (metadata.mode ?? 'trinary') === 'trinary';
  const free = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    let src = (height - 1 - row) * width * 4;
    for (let col = 0; col < width; col++, src += 4) {
      const gray = rgba[src];
      const occupancy = negate ? gray / 255 : 1 - gray / 255;
      free[row * width + col] = rgba[src + 3] === 255 && rgba[src + 1] === gray && rgba[src + 2] === gray
        && !(trinary && !negate && gray === 205) && occupancy < threshold;
    }
  }
  return { mapId: metadata.map_id, width, height, free, geometry };
}

export async function readMapFloor(metadata, blob) {
  const image = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  try {
    if (image.width !== metadata.width_px || image.height !== metadata.height_px) throw Error(floorUnavailable);
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw Error(floorUnavailable);
    ctx.drawImage(image, 0, 0);
    return mapFloor(metadata, ctx.getImageData(0, 0, image.width, image.height).data);
  } finally {
    image.close();
  }
}

function gridPoint(floor, x, y) {
  const { originXM, originYM, originYawRad, resolutionMPerPixel } = floor.geometry;
  const dx = x - originXM, dy = y - originYM, c = Math.cos(originYawRad), s = Math.sin(originYawRad);
  return [(c * dx + s * dy) / resolutionMPerPixel, (-s * dx + c * dy) / resolutionMPerPixel];
}

function freeCell(floor, [x, y]) {
  return x >= 0 && x < floor.width && y >= 0 && y < floor.height
    && floor.free[Math.floor(y) * floor.width + Math.floor(x)] === 1;
}

export function onMapFloor(floor, x, y) {
  return !!floor && freeCell(floor, gridPoint(floor, x, y));
}

export function endpointFloorIssue(floor, mapId, point) {
  if (point?.xM == null || point?.yM == null || point.xM === '' || point.yM === '') return '';
  if (!floor || floor.mapId !== mapId) return floorUnavailable;
  const x = Number(point.xM), y = Number(point.yM);
  // The API stores endpoint coordinates with four decimal places. A position
  // very close to a wall must still be free after it is saved.
  return onMapFloor(floor, x, y) && onMapFloor(floor, Number(storedMetres.format(x)), Number(storedMetres.format(y)))
    ? '' : pointFloorWarning;
}

function freeSpan(floor, row, first, last) {
  if (last < first) return true;
  const offset = row * floor.width;
  return !floor.free.subarray(offset + first, offset + last + 1).includes(0);
}

function xAt(a, b, y) {
  if (y === a[1]) return a[0];
  if (y === b[1]) return b[0];
  return a[0] + (b[0] - a[0]) * ((y - a[1]) / (b[1] - a[1]));
}

// Clip each edge to each pixel row it crosses, including sub-pixel slivers.
function freeEdge(floor, start, end) {
  const [a, b] = start[1] <= end[1] ? [start, end] : [end, start];
  for (let row = Math.floor(a[1]); row <= Math.floor(b[1]); row++) {
    const left = xAt(a, b, Math.max(row, a[1]));
    const right = a[1] === b[1] ? b[0] : xAt(a, b, Math.min(row + 1, b[1]));
    if (!freeSpan(floor, row, Math.floor(Math.min(left, right)), Math.floor(Math.max(left, right)))) return false;
  }
  return true;
}

function freePath(floor, points) {
  return points.every((p, i) => freeCell(floor, p) && (!i || freeEdge(floor, points[i - 1], p)));
}

export function pathOnFloor(floor, vertices) {
  return !!floor && vertices.length <= 256 && freePath(floor, vertices.map(([x, y]) => gridPoint(floor, x, y)));
}

export function polygonOnFloor(floor, vertices) {
  if (!floor || vertices.length < 3 || vertices.length > 256) return false;
  const points = vertices.map(([x, y]) => gridPoint(floor, x, y));
  if (!freePath(floor, points) || !freeEdge(floor, points.at(-1), points[0])) return false;
  // Boundary cells are already checked. Even/odd scanline spans cover the
  // remaining interior cells, including obstacles entirely enclosed by the zone.
  const rows = points.map(p => Math.floor(p[1]));
  const lastRow = Math.max(...rows);
  for (let row = Math.min(...rows); row <= lastRow; row++) {
    const y = row + 0.5, cuts = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      if ((a[1] > y) !== (b[1] > y)) cuts.push(xAt(a, b, y));
    }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length; i += 2) {
      if (!freeSpan(floor, row, Math.ceil(cuts[i] - 0.5), Math.floor(cuts[i + 1] - 0.5))) return false;
    }
  }
  return true;
}
