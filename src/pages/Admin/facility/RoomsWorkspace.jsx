import { confirmAction } from '../../../shared/ui/appDialog.js';
import { toast } from '../../../shared/notifications/toast.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, DoorOpen, List, Plus, RefreshCw } from 'lucide-react';
import AdminNotificationLink from '../../../app/layouts/AdminNotificationLink.jsx';
import { useNavigate } from 'react-router-dom';
import { allFacilityPages, facilityApi as api } from '../../../features/facility/facilityApi.js';
import { getSession } from '../../../shared/session/session.js';
import { isSosRoom, ROOM_TYPES, ROOM_DEPARTMENTS } from '../../../features/facility/roomDefaults.js';
import { saveValidatedEndpoint } from '../../../features/facility/navigationPoint.js';
import { endpointFloorIssue } from '../../../features/facility/mapFloor.js';
import { endpointRoomPayload, newRoomForm, roomForm, roomPayload, roomTypeLabel } from '../../../features/facility/roomEditing.js';
import { roomIsOperational } from '../../../features/facility/roomAvailability.js';
import RoomDirectory, { searchText } from './RoomDirectory.jsx';
import RoomSummary from './RoomSummary.jsx';
import RoomMap from './RoomMap.jsx';
import { LinkForm, PointForm, RoomForm } from './RoomForms.jsx';
import './roomsWorkspace.css';

const emptyPoints = [];
const emptyCatalog = { rooms: [], endpoints: emptyPoints, maps: [], floors: [], groups: [], zones: [] };
const departments = new Map(ROOM_DEPARTMENTS);
const initialFilters = { search: '', floor: '', type: '', status: 'active' };
const allRooms = { ...initialFilters, status: '' };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// An explicit map selection is respected even when the room has no points on that version.
function preferredMap(maps, endpoints, roomId, currentId) {
  if (!roomId) return maps.find(m => m.status === 'ACTIVE') || maps[0];
  const ids = new Set(endpoints.filter(p => p.roomId === roomId).map(p => p.mapId));
  const linked = maps.filter(m => ids.has(m.mapId));
  const choices = linked.length ? linked : maps;
  return choices.find(m => m.mapId === currentId) || choices.find(m => m.status === 'ACTIVE') || choices[0];
}

export default function RoomsWorkspace({ tabs, onReload, onCountChange, onDirtyChange, onBusyChange, refreshKey = 0 }) {
  const navigate = useNavigate();
  const canEdit = getSession()?.account?.role === 'ADMIN';
  const [catalog, setCatalog] = useState(emptyCatalog);
  const [selectedId, setSelectedId] = useState(''), [chosenMapId, setChosenMapId] = useState('');
  const [expanded, setExpanded] = useState(false);
  const board = useRef(null), mapPane = useRef(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [reload, setReload] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [filters, setFilters] = useState(initialFilters);
  const [form, setForm] = useState(null), [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false), [catalogStale, setCatalogStale] = useState(false);
  const [pointId, setPointId] = useState(''), [pointForm, setPointForm] = useState(null), [drawing, setDrawing] = useState(false);
  const [floor, setFloor] = useState(null);
  const [linkMode, setLinkMode] = useState(''), [targetId, setTargetId] = useState('');
  const writeLock = useRef(false), mounted = useRef(true);
  const { rooms, maps, floors, endpoints, groups, zones } = catalog;
  const room = creating ? null : rooms.find(item => item.roomId === selectedId);
  const floorId = creating ? form.floorId : room?.floorId || filters.floor || maps.find(m => m.mapId === chosenMapId)?.floorId
    || maps.find(m => m.status === 'ACTIVE')?.floorId || floors[0]?.floorId;
  const roomFloor = floors.find(item => item.floorId === floorId);
  const roomMaps = useMemo(() => maps.filter(item => item.floorId === floorId), [maps, floorId]);
  const floorRooms = useMemo(() => rooms.filter(item => item.floorId === floorId), [rooms, floorId]);
  const map = roomMaps.find(item => item.mapId === chosenMapId) || preferredMap(roomMaps, endpoints, room?.roomId);
  const mapId = map?.mapId;
  const floorIssue = endpointFloorIssue(floor, mapId, pointForm);
  const mapEndpoints = useMemo(() => endpoints.filter(item => item.mapId === mapId), [endpoints, mapId]);
  const mapZones = useMemo(() => zones.filter(item => item.mapId === mapId), [zones, mapId]);
  const pointsByRoom = useMemo(() => {
    const byRoom = new Map();
    for (const item of mapEndpoints) {
      if (!item.roomId) continue;
      if (!byRoom.has(item.roomId)) byRoom.set(item.roomId, []);
      byRoom.get(item.roomId).push(item);
    }
    return byRoom;
  }, [mapEndpoints]);
  const linked = pointsByRoom.get(room?.roomId) || emptyPoints;
  const point = linked.find(item => item.endpointId === pointId) || linked[0];
  const roomDirty = creating || (editing && !!room && !!form && !same(form, roomForm(room)));
  const pointDirty = !!point && !!pointForm && !same(pointForm, point);
  const dirty = roomDirty || pointDirty || !!targetId;
  const locked = busy || loading || catalogStale || !!loadError || !canEdit;
  const pointLocked = locked || !map || map.status === 'ARCHIVED';
  const panel = editing || !!pointForm || !!linkMode;
  const activeIds = useMemo(() => new Set(rooms.filter(item => roomIsOperational(item, maps, endpoints, floors))
    .map(item => item.roomId)), [rooms, maps, endpoints, floors]);
  const visible = useMemo(() => {
    const { search, floor, type, status } = filters;
    const query = searchText(search);
    const withPoint = new Set(endpoints.map(item => item.roomId));
    const searchHits = new Set(query && endpoints.filter(item => searchText(item.endpointName).includes(query))
      .map(item => item.roomId) || []);
    return rooms.filter(item => {
      if (floor && floor !== item.floorId || type && type !== item.roomType) return false;
      if (status === 'active' && !activeIds.has(item.roomId) || status === 'inactive' && activeIds.has(item.roomId)
        || status === 'private' && item.publicVisible || status === 'unlinked' && withPoint.has(item.roomId)) return false;
      return !query || searchHits.has(item.roomId)
        || searchText([item.roomName, item.roomCode, item.roomType, roomTypeLabel(item.roomType, ROOM_TYPES), item.departmentCode, departments.get(item.departmentCode)].join(' ')).includes(query);
    });
  }, [filters, rooms, endpoints, activeIds]);

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { onDirtyChange?.(dirty || busy); }, [dirty, busy, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => { onBusyChange?.(busy); return () => onBusyChange?.(false); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!loading && !loadError) onCountChange?.({ total: rooms.length, active: activeIds.size });
  }, [rooms, activeIds, loading, loadError, onCountChange]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    const guardLink = event => {
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || anchor.target === '_blank') return;
      event.preventDefault(); event.stopPropagation();
      if (busy) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      void confirmAction('Bạn có thay đổi chưa lưu. Bỏ thay đổi và rời trang?').then(accepted => {
        if (accepted) navigate(destination.pathname + destination.search + destination.hash);
      });
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', guardLink, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', guardLink, true); };
  }, [dirty, busy]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError('');
    const load = resource => allFacilityPages(params => api[resource]({ ...params, ...(canEdit ? { includeDeleted: true } : {}) }, { signal: controller.signal }));
    Promise.all(['listRooms', 'listEndpoints', 'listMaps', 'listFloors', 'listEndpointGroups', 'listZones'].map(load))
      .then(([rooms, endpoints, maps, floors, groups, zones]) => {
        if (controller.signal.aborted) return;
        setCatalog({ rooms, endpoints, maps, floors, groups, zones });
        setCreating(false); setCatalogStale(false);
        setSelectedId(current => rooms.some(room => room.roomId === current) ? current : rooms.find(room => roomIsOperational(room, maps, endpoints, floors))?.roomId || rooms[0]?.roomId || '');
        setEditing(false); setLinkMode(''); setTargetId(''); setPointForm(null); setDrawing(false); setChosenMapId('');
      })
      .catch(error => { if (!controller.signal.aborted) setLoadError(error.message || 'Không tải được danh mục phòng.'); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [reload, refreshKey, canEdit]);

  useEffect(() => {
    if (panel || busy || loading || loadError) return;
    const controller = new AbortController();
    let pending = false;
    const signature = values => JSON.stringify(values.map(map => [map.mapId, map.floorId, map.status]).sort());
    const checkMaps = async () => {
      if (pending || document.visibilityState !== 'visible') return;
      pending = true;
      try {
        const latest = await allFacilityPages(params => api.listMaps({ ...params, ...(canEdit ? { includeDeleted: true } : {}) }, { signal: controller.signal }));
        if (!controller.signal.aborted && signature(latest) !== signature(maps)) setReload(value => value + 1);
      } catch { /* Keep the last complete catalog; the manual reload reports failures. */ }
      finally { pending = false; }
    };
    const timer = setInterval(checkMaps, 15000);
    window.addEventListener('focus', checkMaps);
    document.addEventListener('visibilitychange', checkMaps);
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener('focus', checkMaps); document.removeEventListener('visibilitychange', checkMaps); };
  }, [panel, busy, loading, loadError, maps, canEdit]);

  useEffect(() => {
    if (panel || loading || busy || (!visible.length && !selectedId) || visible.some(item => item.roomId === selectedId)) return;
    setSelectedId(visible[0]?.roomId || '');
    setChosenMapId('');
    setPointId('');
  }, [visible, selectedId, panel, loading, busy]);

  const confirmLeave = async () => !busy && (!dirty || await confirmAction('Bạn có thay đổi chưa lưu. Bỏ thay đổi và tiếp tục?'));
  const resetPoint = () => { setPointForm(null); setDrawing(false); setLinkMode(''); setTargetId(''); };
  const showOnMobile = ref => {
    if (board.current?.clientWidth <= 680) requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'start' }));
  };
  const chooseRoom = async (id, pickedPoint, fromMap = false) => {
    if (busy || linkMode) return;
    const next = rooms.find(item => item.roomId === id);
    if (!next) return;
    if (id === room?.roomId && !panel) {
      if (pickedPoint) setPointId(pickedPoint.endpointId);
      if (!fromMap) showOnMobile(mapPane);
      return;
    }
    if (!await confirmLeave()) return;
    if (fromMap && !visible.some(item => item.roomId === id)) setFilters(allRooms);
    const nextMap = fromMap ? map : preferredMap(maps.filter(m => m.floorId === next.floorId), endpoints, id, mapId);
    setCreating(false); setEditing(false); resetPoint(); setSelectedId(id);
    setChosenMapId(nextMap?.mapId || ''); setPointId(pickedPoint?.endpointId || '');
    if (!fromMap) showOnMobile(mapPane);
  };
  const choosePoint = item => {
    if (busy || item.mapId !== mapId) return;
    if (linkMode) {
      if (!pointLocked && !item.roomId && item.active && item.accessible) setTargetId(item.endpointId);
      return;
    }
    if (item.roomId) return chooseRoom(item.roomId, item, true);
  };
  const chooseMap = async id => {
    if (busy || ((pointDirty || targetId) && !await confirmAction('Bỏ thay đổi điểm chưa lưu để chuyển bản đồ?'))) return;
    resetPoint(); setChosenMapId(id); setPointId('');
  };
  const cancelPanel = async () => {
    if (!await confirmLeave()) return;
    setCreating(false); setEditing(false); resetPoint();
  };
  const openPanel = action => { setExpanded(false); action(); showOnMobile(board); };
  const showDirectory = () => {
    setExpanded(false);
    requestAnimationFrame(() => board.current?.querySelector('.rw-directory')?.scrollIntoView({ block: 'start' }));
  };
  const startCreate = async () => {
    if (locked || !await confirmLeave()) return;
    setForm(newRoomForm(rooms, floors.find(floor => floor.floorId === filters.floor && floor.active)?.floorId || floors.find(floor => floor.active)?.floorId || ''));
    openPanel(() => { setCreating(true); setEditing(true); resetPoint(); });
  };
  const refresh = async () => { if (await confirmLeave()) onReload(); };
  const updateRoom = value => {
    setCatalog(current => ({ ...current, rooms: current.rooms.some(room => room.roomId === value.roomId)
      ? current.rooms.map(room => room.roomId === value.roomId ? value : room) : [...current.rooms, value] }));
  };
  const updatePoint = value => {
    setCatalog(current => ({ ...current, endpoints: current.endpoints.map(point => point.endpointId === value.endpointId ? value : point) }));
    window.dispatchEvent(new Event('mediassist-facility-updated'));
  };
  const write = async action => {
    if (writeLock.current || !canEdit) return;
    writeLock.current = true; setBusy(true);
    try { await action(); }
    catch (error) { if (mounted.current) toast.error(`Chưa lưu được${error.status ? ` (HTTP ${error.status})` : ''}`, error.message); }
    finally { writeLock.current = false; if (mounted.current) setBusy(false); }
  };
  const saveRoom = event => {
    event.preventDefault();
    if (locked) return;
    write(async () => {
      const body = roomPayload(form, creating ? null : room.roomId, rooms, groups, maps);
      const affectsSos = isSosRoom(body.roomType) || (!creating && isSosRoom(room.roomType));
      const result = await (creating ? api.createRoom(body) : api.updateRoom(room.roomId, body));
      if (!result?.roomId || (!creating && result.roomId !== room.roomId)) {
        setCreating(false); setEditing(false); setCatalogStale(true);
        toast.warning('Chưa xác nhận được kết quả lưu phòng.', 'Tải lại danh mục để kiểm tra trước khi gửi yêu cầu khác.');
        return;
      }
      if (!mounted.current) return;
      updateRoom(result); setCreating(false); setSelectedId(result.roomId); setForm(roomForm(result)); setEditing(false);
      setFilters(allRooms); resetPoint();
      window.dispatchEvent(new Event('mediassist-facility-updated'));
      if (affectsSos) {
        try {
          const [rooms, endpoints] = await Promise.all(['listRooms', 'listEndpoints'].map(resource => allFacilityPages(params => api[resource]({ ...params, includeDeleted: true }))));
          if (!mounted.current) return;
          setCatalog(current => ({ ...current, rooms, endpoints }));
        } catch (error) {
          if (mounted.current) {
            setCatalogStale(true);
            toast.warning('Đã lưu, chưa tải lại được dữ liệu', 'Bấm Tải lại phòng để kiểm tra trước khi chỉnh sửa tiếp.');
          }
          return;
        }
      }
      toast.success('Đã lưu thông tin phòng.', 'Mở Map Studio và áp dụng bản vẽ để cập nhật nhãn trên bản đồ đã xuất bản.');
    });
  };
  const savePoint = event => {
    event.preventDefault();
    if (floorIssue) return;
    write(async () => {
      const result = await saveValidatedEndpoint(api, pointForm, map, zones, rooms);
      if (result?.endpointId !== point.endpointId || result.mapId !== mapId || result.roomId !== selectedId) throw Error('Máy chủ chưa xác nhận đúng điểm của phòng. Hãy tải lại để kiểm tra.');
      if (!mounted.current) return;
      updatePoint(result); resetPoint(); toast.success('Đã lưu điểm đến của phòng.');
    });
  };
  const togglePointActive = () => {
    if (!point || pointDirty || pointLocked) return;
    const target = point, active = !point.active;
    write(async () => {
      const result = await (active ? api.activateEndpoint(target.endpointId) : api.deactivateEndpoint(target.endpointId));
      if (result?.endpointId !== target.endpointId || result.mapId !== target.mapId || result.roomId !== selectedId || result.active !== active) {
        throw Error('Máy chủ chưa xác nhận trạng thái của đúng điểm đích. Hãy tải lại để kiểm tra.');
      }
      if (!mounted.current) return;
      updatePoint(result); setPointForm({ ...result }); setDrawing(false);
      toast.success(active ? 'Đã kích hoạt lại điểm đích.' : 'Đã ngừng sử dụng điểm đích.');
    });
  };
  const saveLink = event => {
    event.preventDefault();
    write(async () => {
      const target = endpoints.find(point => point.endpointId === targetId);
      if (!target || target.mapId !== mapId || target.roomId || !target.active || !target.accessible) throw Error('Chọn điểm đang hoạt động, có thể tiếp cận và chưa thuộc phòng khác trên đúng bản đồ.');
      const result = await saveValidatedEndpoint(api, { ...target, roomId: selectedId }, map, zones, rooms);
      if (result?.endpointId !== targetId || result.mapId !== mapId || result.roomId !== selectedId) throw Error('Chưa xác nhận được liên kết điểm. Tải lại để kiểm tra trước khi thử tiếp.');
      updatePoint(result);
      if (linkMode === 'replace' && point) {
        try {
          const detached = await api.updateEndpoint(point.endpointId, endpointRoomPayload(point, null));
          if (detached?.endpointId !== point.endpointId || detached.mapId !== mapId || detached.roomId) throw Error('Chưa xác nhận được việc bỏ liên kết điểm cũ.');
          updatePoint(detached);
        } catch (error) {
          if (!mounted.current) return;
          resetPoint(); setPointId(targetId);
          toast.warning(`Đã gắn điểm “${target.endpointName}”`, 'Chưa xác nhận bỏ điểm cũ. Tải lại danh mục để kiểm tra liên kết.');
          return;
        }
      }
      if (!mounted.current) return;
      resetPoint(); setPointId(result.endpointId); toast.success('Đã cập nhật liên kết điểm đến.');
    });
  };
  const detachPoint = async () => {
    if (!point || !await confirmAction(`Bỏ liên kết “${point.endpointName}” khỏi phòng? Điểm vẫn được giữ trên bản đồ.`)) return;
    write(async () => {
      const result = await api.updateEndpoint(point.endpointId, endpointRoomPayload(point, null));
      if (result?.endpointId !== point.endpointId || result.mapId !== mapId || result.roomId) throw Error('Máy chủ chưa xác nhận bỏ liên kết. Tải lại để kiểm tra.');
      if (!mounted.current) return;
      updatePoint(result); resetPoint(); toast.success('Đã bỏ liên kết.', 'Điểm vẫn được giữ trên bản đồ.');
    });
  };

  return <section className="rw-workspace" aria-label="Thông tin bệnh viện">
    <header className="rw-line rw-header">
      <div>
        <div className="rw-path">Bản đồ &amp; điều hướng <ChevronRight /> Danh sách phòng</div>
        <h1>Thông tin bệnh viện</h1>
      </div>
      <div className="rw-actions">
        {!panel && <button className="rw-btn rw-jump" type="button" disabled={loading || !!loadError}
          aria-label="Xem danh sách phòng" onClick={showDirectory}><List />Danh sách</button>}
        <button type="button" className="rw-btn rw-refresh" disabled={busy || loading} onClick={refresh} aria-label="Tải lại phòng">
          <RefreshCw aria-hidden="true" /><span>Làm mới</span>
        </button>
        {canEdit && <button type="button" className="rw-btn rw-primary" disabled={locked} onClick={startCreate}>
          <Plus aria-hidden="true" />Thêm phòng
        </button>}
        <AdminNotificationLink />
      </div>
    </header>
    {tabs}
    {catalogStale && <p className="rw-hint" role="status">Tải lại danh mục phòng để tiếp tục chỉnh sửa.</p>}
    {loading ? <div className="rw-empty rw-card" role="status">Đang tải phòng và điểm đến…</div>
      : loadError ? <div className="rw-card rw-empty" role="alert">
        <p>Không tải được danh mục phòng. {loadError}</p>
        <button type="button" className="rw-btn" onClick={refresh}>Thử lại</button>
      </div> : <article ref={board} className={`rw-board${expanded ? ' is-expanded' : ''}${panel ? ' is-editing' : ''}`} aria-label="Chi tiết phòng">
        {panel ? <div className="rw-card rw-editor">
          {editing && <RoomForm catalog={catalog} room={room} creating={creating} form={form} setForm={setForm}
            dirty={roomDirty} busy={busy} locked={locked} onCancel={cancelPanel} onSave={saveRoom} />}
          {pointForm && <PointForm point={point} draft={pointForm} setDraft={setPointForm} room={room}
            rooms={floorRooms} zones={mapZones} busy={busy} locked={pointLocked} dirty={pointDirty} drawing={drawing} floorIssue={floorIssue}
            onDraw={() => { setDrawing(!drawing); if (!drawing) showOnMobile(mapPane); }}
            onCancel={cancelPanel} onSave={savePoint} onToggleActive={togglePointActive} />}
          {linkMode && <LinkForm replace={linkMode === 'replace'} room={room} rooms={rooms} endpoints={mapEndpoints}
            selected={targetId} onChange={setTargetId} busy={busy} locked={pointLocked} onCancel={cancelPanel} onSave={saveLink} />}
        </div> : <RoomDirectory rooms={rooms} visible={visible} floors={floors} filters={filters} onFilters={setFilters}
          activeIds={activeIds} pointsByRoom={pointsByRoom} selectedId={selectedId} busy={busy} onChoose={chooseRoom} />}
        <div ref={mapPane} className="rw-card rw-map-pane">
          <RoomMap key={mapId || 'no-map'} map={map} maps={roomMaps} floor={roomFloor} rooms={floorRooms} zones={mapZones}
            endpoints={mapEndpoints} room={room} point={point} linked={linked} draft={pointForm} drawing={drawing}
            onMapChange={chooseMap} onPickRoom={id => chooseRoom(id, null, true)} onPickPoint={choosePoint}
            busy={busy} locked={pointLocked} linking={!!linkMode} targetId={targetId}
            expanded={expanded} onToggleExpand={() => setExpanded(value => !value)}
            onFloorChange={setFloor} onPlacementEnd={() => setDrawing(false)}
            onDraftChange={patch => setPointForm(current => current && { ...current, ...patch })} />
          {panel ? <div className="rw-edit-info rw-line">
            <div>
              <strong>{creating ? form.roomName || 'Phòng mới' : room.roomName}</strong>
              <p>{drawing ? 'Chọn vị trí trên sàn, kéo để đặt hướng đến rồi thả.'
                : pointForm ? 'Kéo điểm đang chỉnh để đổi vị trí và giữ nguyên hướng.'
                : linkMode ? 'Chọn điểm khả dụng để liên kết với phòng.'
                : 'Thông tin phòng và bản đồ được lưu riêng. Áp dụng bản vẽ trong Map Studio để cập nhật nhãn.'}</p>
            </div>
            <button type="button" className="rw-link" onClick={() => {
              setExpanded(false); requestAnimationFrame(() => board.current?.scrollIntoView({ block: 'start' }));
            }}>Trở lại biểu mẫu</button>
          </div> : room ? <RoomSummary key={room.roomId} room={room} operational={activeIds.has(room.roomId)} floor={roomFloor}
            map={map} linked={linked} point={point} editable={canEdit} locked={locked} busy={busy}
            onEditRoom={() => openPanel(() => { setForm(roomForm(room)); setEditing(true); })}
            onEditPoint={() => openPanel(() => setPointForm({ ...point }))}
            onLink={mode => openPanel(() => setLinkMode(mode))} onDetach={detachPoint} onSelect={choosePoint} />
            : <div className="rw-empty"><DoorOpen />{rooms.length ? 'Chọn một phòng trên bản đồ hoặc đổi bộ lọc.' : 'Chưa có phòng trên tầng này.'}</div>}
        </div>
      </article>}
  </section>;
}
