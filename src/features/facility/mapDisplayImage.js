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
