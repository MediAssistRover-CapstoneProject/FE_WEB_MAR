import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Map, MapPin, Layers, ChevronDown } from 'lucide-react';
import { allFacilityPages, facilityApi } from '../../../features/facility/facilityApi.js';
import { endpointAvailable } from '../../../features/patrol/patrolModel.js';
import { patrolMapSignature } from '../../../features/patrol/patrolMapSelection.js';
import PatrolMapPreview from './PatrolMapPreview.jsx';

// Check only map metadata on focus and while the page is visible. A changed
// version needs a full catalog refresh so pins and groups come from the same map.
export function usePatrolMapUpdates(maps, enabled, refresh) {
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const previous = patrolMapSignature(maps);
    let pending = false;
    async function check() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const latest = await allFacilityPages(query => facilityApi.listMaps(query, { signal: controller.signal }));
        if (!controller.signal.aborted && previous !== patrolMapSignature(latest)) refresh();
      } catch { /* Keep the last complete read. The refresh button reports catalog failures. */ }
      finally { pending = false; }
    }
    const timer = setInterval(check, 15000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('mediassist-facility-updated', refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('mediassist-facility-updated', refresh);
    };
  }, [maps, enabled, refresh]);
}

export function PatrolMapBar({ catalog, map, loading, onChange }) {
  const active = catalog.maps.filter(item => item.status === 'ACTIVE');
  const floor = map?.floorName || catalog.floors.find(item => item.floorId === map?.floorId)?.floorName;
  const count = map && catalog.endpoints.filter(item => endpointAvailable(item, map.mapId)).length;
  return <section className="pt-area-bar" aria-label="Bản đồ tuần tra" aria-busy={loading}>
    <span className="pt-area-icon"><Map size={21} aria-hidden="true" /></span>
    {map ? <>
      <div className="pt-area-copy">
        <div className="pt-area-title"><strong>{map.mapName || map.mapCode || 'Bản đồ tuần tra'}</strong>
          <span className="pt-area-status">Đang hoạt động</span>
        </div>
        <div className="pt-area-meta">
          {floor && <span><Layers size={14} />{floor}</span>}
          {map.versionNo != null && <span>Phiên bản v{map.versionNo}</span>}
          <span><MapPin size={14} />{catalog.endpointsFailed ? 'Chưa tải được điểm đến' : count + ' điểm đến khả dụng'}</span>
        </div>
      </div>
      {active.length > 1 && <label className="pt-area-switch">
        Đổi bản đồ <ChevronDown size={16} aria-hidden="true" />
        <select value={map.mapId} aria-label="Bản đồ tuần tra" disabled={loading} onChange={e => onChange(e.target.value)}>
          {active.map(item => <option value={item.mapId} key={item.mapId}>
            {[item.mapName || item.mapCode, item.floorName || catalog.floors.find(f => f.floorId === item.floorId)?.floorName,
              item.versionNo != null && 'v' + item.versionNo].filter(Boolean).join(' · ')}
          </option>)}
        </select>
      </label>}
    </> : loading || catalog.mapsFailed
      ? <strong>{loading ? 'Đang tải bản đồ…' : 'Chưa tải được bản đồ tuần tra'}</strong>
      : <><strong>Chưa có bản đồ đang hoạt động</strong><Link className="pt-area-link" to="/admin/map">Kích hoạt bản đồ</Link></>}
  </section>;
}

export function PatrolAreaPreview({ catalog, map }) {
  const available = catalog.endpoints.filter(point => endpointAvailable(point, map.mapId));
  return <section className="pt-card pt-area-preview" aria-label="Xem trước bản đồ tuần tra">
    <PatrolMapPreview map={map} availableEndpoints={available} zones={catalog.zones} />
  </section>;
}
