// Hide only the exterior unknown-grey padding of a ROS map in the UI.
// Pixel dimensions, occupied walls, free cells and the navigation asset stay intact.
export function maskExteriorUnknown({ data, width, height }) {
  const pixels = new Uint8ClampedArray(data);
  const queue = new Int32Array(width * height);
  let read = 0, write = 0;
  const add = index => {
    const i = index * 4;
    if (!pixels[i + 3] || Math.abs(pixels[i] - 205) > 3 || Math.abs(pixels[i + 1] - 205) > 3 || Math.abs(pixels[i + 2] - 205) > 3) return;
    pixels[i + 3] = 0; queue[write++] = index;
  };
  for (let x = 0; x < width; x++) { add(x); add((height - 1) * width + x); }
  for (let y = 1; y < height - 1; y++) { add(y * width); add(y * width + width - 1); }
  while (read < write) {
    const i = queue[read++], x = i % width, y = Math.floor(i / width);
    if (x) add(i - 1); if (x + 1 < width) add(i + 1);
    if (y) add(i - width); if (y + 1 < height) add(i + width);
  }
  return { data: pixels, width, height, removed: write };
}

// Unit coordinates follow the local map axes: origin at the bottom left.
export const fullMapOutline = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

export function visibleMapOutline({ data, width, height }) {
  const opaque = (x, y) => data[(y * width + x) * 4 + 3] >= 128;
  if (opaque(0, 0) && opaque(width - 1, 0) && opaque(0, height - 1) && opaque(width - 1, height - 1)) return fullMapOutline;

  // The two ends of each row suffice to fit every visible cell at any rotation.
  // Merge equal adjacent rows so an axis-aligned room needs just four corners.
  const strips = [];
  for (let y = 0; y < height; y++) {
    let left = 0, right = width;
    while (left < right && !opaque(left, y)) left++;
    if (left === right) continue;
    while (!opaque(right - 1, y)) right--;
    const last = strips.at(-1);
    if (last?.bottom === y && last.left === left && last.right === right) last.bottom++;
    else strips.push({ left, right, top: y, bottom: y + 1 });
  }
  return strips.length ? strips.flatMap(({ left, right, top, bottom }) => [
    { x: left / width, y: 1 - top / height }, { x: right / width, y: 1 - top / height },
    { x: left / width, y: 1 - bottom / height }, { x: right / width, y: 1 - bottom / height },
  ]) : fullMapOutline;
}
