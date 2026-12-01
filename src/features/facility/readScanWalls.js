// The URL belongs to the original PNG already loaded by the map editor.
// Terminating the worker also cancels an in-progress trace when the map changes.
export async function readScanWalls(imageUrl, source, signal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./scanWalls.worker.js', import.meta.url), { type: 'module' });
  let onAbort;
  try {
    return await new Promise((resolve, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.paths);
      worker.onerror = () => reject(new Error('Không thể đọc tường từ ảnh quét. Vui lòng thử lại.'));
      worker.postMessage({ imageUrl, source });
    });
  } finally {
    signal.removeEventListener('abort', onAbort);
    worker.terminate();
  }
}
