import { traceMapWalls } from './traceMapWalls.js';

self.onmessage = async ({ data: { imageUrl, source } }) => {
  try {
    const response = await fetch(imageUrl);
    if (!response.ok) {
      self.postMessage({ error: 'Không đọc được ảnh quét của bản đồ.' });
      return;
    }
    const bitmap = await createImageBitmap(await response.blob());
    let image;
    try {
      const { width, height } = bitmap;
      if (width !== source.widthPx || height !== source.heightPx) {
        self.postMessage({ error: 'Kích thước ảnh quét đã thay đổi. Hãy tải lại bản đồ để vẽ tường.' });
        return;
      }
      const context = new OffscreenCanvas(width, height).getContext('2d');
      context.drawImage(bitmap, 0, 0);
      image = context.getImageData(0, 0, width, height);
    } finally {
      bitmap.close();
    }
    self.postMessage({ paths: traceMapWalls(image, source) });
  } catch {
    self.postMessage({ error: 'Không thể đọc nét tường từ ảnh quét. Hãy tải lại bản đồ và thử lại.' });
  }
};
