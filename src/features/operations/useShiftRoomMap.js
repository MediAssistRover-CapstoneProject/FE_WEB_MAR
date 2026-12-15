import { useEffect, useMemo, useState } from 'react';
import { readCatalog } from '../../shared/api/contractRequest.js';
import { request } from '../robotOperations/api.js';
import { loadSavedMap } from '../robotOperations/savedMap.js';
import { chooseShiftMap, shiftMapGeometry, shiftMaps, shiftRoomLocations } from './shiftRoomMap.js';

export function useShiftRoomMap({ rooms, roomId, enabled = true }) {
  const [catalog, setCatalog] = useState(null);
  const [selectedId, selectMap] = useState('');
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);

  // The shift form owns this hook. Changing the shift, staff or room does
  // not refetch catalogs, and other pages never open a map subscription.
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    setCatalog(null);
    Promise.all([
      readCatalog('GET /api/v1/maps', { signal }),
      readCatalog('GET /api/v1/floors', { signal }).catch(() => []),
      readCatalog('GET /api/v1/endpoints', { signal }).catch(() => []),
    ]).then(([maps, floors, endpoints]) => {
      if (!signal.aborted) setCatalog({ maps, floors, endpoints });
    }).catch(() => {
      if (!signal.aborted) setCatalog({ error: 'Chưa tải được danh sách bản đồ. Bạn có thể chọn phòng trong danh sách.' });
    });
    return () => controller.abort();
  }, [enabled, revision]);

  const maps = useMemo(() => enabled && catalog?.maps ? shiftMaps(catalog, rooms) : [], [enabled, catalog, rooms]);
  const map = chooseShiftMap(maps, selectedId, roomId) || null;
  const mapId = map?.mapId, assetHash = map?.assetHash;

  useEffect(() => {
    setResult(null);
    if (!mapId) return;
    const controller = new AbortController();
    const { signal } = controller;
    let url;
    Promise.all([
      loadSavedMap(mapId, request, signal),
      request(`/api/v1/maps/${encodeURIComponent(mapId)}/presentation/published`, { signal }).catch(() => null),
    ]).then(([{ metadata, blob }, presentation]) => {
      if (signal.aborted) return;
      if (assetHash && metadata.asset_hash !== assetHash) throw Error('Phiên bản bản đồ không khớp.');
      const geometry = shiftMapGeometry(metadata, presentation);
      url = URL.createObjectURL(blob);
      setResult({ mapId, assetHash, asset: { ...geometry, mapId, metadata, url } });
    }).catch(() => {
      if (!signal.aborted) setResult({ mapId, assetHash, error: 'Không tải được bản đồ. Bạn có thể chọn phòng trong danh sách.' });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [mapId, assetHash]);

  const current = result?.mapId === mapId && result?.assetHash === assetHash ? result : null;
  const asset = current?.asset || null;
  const locations = useMemo(() => shiftRoomLocations(map, asset), [map, asset]);
  const loading = enabled && (!catalog || (!!map && !current));
  const error = enabled ? catalog?.error || current?.error || '' : '';
  const retry = () => setRevision(value => value + 1);
  return { maps, map, selectMap, asset, ...locations, loading, error, retry };
}
