import { planPatrolPaths } from './patrolPath.js';

self.onmessage = async ({ data: { imageUrl, geometry, metadata, stops, keepOut } }) => {
  try {
    const response = await fetch(imageUrl);
    if (!response.ok) throw new Error('Saved map image unavailable');
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
    try {
      const { width, height } = bitmap;
      if (width !== metadata.width_px || height !== metadata.height_px || width * height > 4_000_000) {
        throw new Error('Invalid saved map image dimensions');
      }
      const context = new OffscreenCanvas(width, height).getContext('2d');
      context.drawImage(bitmap, 0, 0);
      const image = context.getImageData(0, 0, width, height);
      self.postMessage({ paths: planPatrolPaths(image, geometry, metadata, stops, keepOut) });
    } finally {
      bitmap.close();
    }
  } catch {
    self.postMessage({ error: true });
  }
};
