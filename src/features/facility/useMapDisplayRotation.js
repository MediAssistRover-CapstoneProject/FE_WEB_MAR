import { useEffect, useState } from 'react';
import { mapPresentationApi } from './mapPresentation.js';
import { matchingPresentation } from '../operations/monitorPresentation.js';
import useMapImageAlignment from './useMapImageAlignment.js';
import { featureAlignment, nearestAlignment } from './mapDisplayAlignment.js';

export default function useMapDisplayRotation(asset) {
  const image = useMapImageAlignment(asset?.url), imageAngle = image.angle;
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!asset) return;
    const controller = new AbortController();
    mapPresentationApi.get(asset.mapId, controller.signal).then(entry => {
      if (controller.signal.aborted) return;
      const metadata = { ...asset.metadata, width_m: asset.geometry.widthM, height_m: asset.geometry.heightM };
      const match = !entry.sourceChanged && matchingPresentation({ source: entry.source, document: entry.draft }, metadata);
      setState({ url: asset.url, entry: match ? entry : null });
    }).catch(() => { if (!controller.signal.aborted) setState({ url: asset.url, entry: null }); });
    return () => controller.abort();
  }, [asset?.url]);
  const entry = state?.url === asset?.url ? state?.entry : null;
  const saved = entry && (entry.revision > 0 || entry.draft.features.length || entry.draft.rotationDegrees);
  const rotation = saved && Number.isFinite(entry.draft.rotationDegrees) ? entry.draft.rotationDegrees : imageAngle ?? 0;
  const alignment = current => featureAlignment(entry?.draft.features, current) ?? nearestAlignment(imageAngle, current);
  return { rotation, alignment, hasAlignment: alignment(rotation) !== null, imageUrl: image.url, outline: image.outline };
}
