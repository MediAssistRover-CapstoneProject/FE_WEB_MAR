import { useEffect, useState } from 'react';
import { imageAlignment } from './mapDisplayAlignment.js';
import { fullMapOutline, maskExteriorUnknown, visibleMapOutline } from './mapDisplayImage.js';

const emptyImage = { url: '', angle: null, outline: fullMapOutline };

export default function useMapImageAlignment(url) {
  const [result, setResult] = useState(emptyImage);
  useEffect(() => {
    if (!url) return;
    let active = true, displayUrl;
    const image = new Image();
    image.onload = () => {
      if (!active) return;
      try {
        const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = window.document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.imageSmoothingEnabled = false; context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const angle = imageAlignment(context.getImageData(0, 0, canvas.width, canvas.height));
        canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
        context.drawImage(image, 0, 0);
        const cleaned = maskExteriorUnknown(context.getImageData(0, 0, canvas.width, canvas.height));
        const outline = visibleMapOutline(cleaned);
        if (!cleaned.removed) { setResult({ source: url, url, angle, outline }); return; }
        context.putImageData(new ImageData(cleaned.data, cleaned.width, cleaned.height), 0, 0);
        canvas.toBlob(blob => {
          if (!active) return;
          displayUrl = blob ? URL.createObjectURL(blob) : null;
          setResult({ source: url, url: displayUrl || url, angle, outline });
        }, 'image/png');
      } catch { setResult({ ...emptyImage, source: url, url }); }
    };
    image.onerror = () => { if (active) setResult({ ...emptyImage, source: url, url }); };
    image.src = url;
    return () => { active = false; image.onload = null; image.onerror = null; if (displayUrl) URL.revokeObjectURL(displayUrl); };
  }, [url]);
  return result.source === url ? result : emptyImage;
}
