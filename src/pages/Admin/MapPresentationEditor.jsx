import { confirmAction } from '../../components/appDialog.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../../features/api/client.js';
import { getSession } from '../../features/auth/session.js';
import { allFacilityPages, facilityApi } from '../../features/facility/facilityApi.js';
import { groupFromApi, groupPayload } from '../../features/facility/facilityContract.js';
import { clampRoomLabel, insideMap, mapPresentationApi, newFeature, newFeatureId, pointInRoom, presentationFeatureKind, presentationIssues, roomLabelPosition, worldToLocal } from '../../features/facility/mapPresentation.js';
import { clipMapPolygon, mapZoneShapes } from '../../features/facility/mapZones.js';
import { fromView, normalizeRotation, rotationBounds, straightenRotation, toView, viewRectangle, contentBounds, isVisibleMapFeature } from '../../features/facility/mapPresentationView.js';
import { featureAlignment, nearestAlignment } from '../../features/facility/mapDisplayAlignment.js';
import useMapImageAlignment from '../../features/facility/useMapImageAlignment.js';
import { snapDrawingPoint } from '../../features/facility/mapDrawingAssist.js';
import { readScanWalls } from '../../features/facility/readScanWalls.js';
import { buildScanWallFeatures } from '../../features/facility/scanWallFeatures.js';
import { nextRoomColor, nextRoomName, persistRoomColors, preserveRoomColors } from '../../features/facility/roomAppearance.js';
import { isSosRoom, nextRoomCode, roomTypePatch } from '../../features/facility/roomDefaults.js';
import {
  applyRoomFallbackSelections, applyRoomGroupSelections, endpointRoomPayload, groupMatchesRoom, hydrateRoomFeatures,
  hydrateRoomGroupSelections, presentationWithRoomGroupEndpoints, removedPublishedRooms, roomFallbackBindings,
  roomFallbackSelections, roomForm, roomGroupSelections, roomGroupTargets, roomPayload,
} from '../../features/facility/roomEditing.js';
import MapPresentationWorkspace, { toolShortcuts } from './MapPresentationWorkspace.jsx';
import './mapPresentation.css';

const arrowSteps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const samePosition = (a, b) => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) < 1e-8;

function roomGroupDraftKey(mapId) {
  return `mediassist-map-room-groups:${getSession()?.account?.accountId || ''}:${mapId}`;
}

function readRoomGroupDraft(entry) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(roomGroupDraftKey(entry.source.mapId)));
    if (draft?.revision === entry.revision && draft.assetHash === entry.source.assetHash) return draft;
  } catch { /* The browser can disable session storage. */ }
  return null;
}

function rememberRoomGroupDraft(entry, draft) {
  try {
    const key = roomGroupDraftKey(entry.source.mapId);
    if (draft) {
      sessionStorage.setItem(key, JSON.stringify({ ...draft, revision: entry.revision, assetHash: entry.source.assetHash }));
    } else sessionStorage.removeItem(key);
  } catch { /* Keep the open editor usable when session storage is unavailable. */ }
}

async function loadRoomGroupCatalog(signal) {
  try {
    const [groups, members] = await Promise.all([facilityApi.listEndpointGroups, facilityApi.listEndpointGroupMembers]
      .map(list => allFacilityPages(params => list(params, { signal }))));
    return { groups, members, failed: false };
  } catch {
    return { groups: [], members: [], failed: true };
  }
}

async function bindPublishedRoomFallbacks(draft, selections, rooms, endpoints, catalog, map) {
  const groups = roomGroupTargets(catalog.groups, catalog.members, endpoints, map.mapId);
  const bindings = roomFallbackBindings(draft, selections, { groups, rooms, endpoints }, true);
  const endpointsById = new Map(endpoints.map(point => [point.endpointId, point]));
  const groupsById = new Map(catalog.groups.map(group => [group.endpointGroupId, group]));
  for (const { room, group } of bindings) {
    if (room.floorId !== map.floorId) throw Error(`Phòng “${room.roomName}” và nhóm điểm cần cùng tầng.`);
    for (const point of group.points) {
      if (point.roomId === room.roomId) continue;
      const updated = await facilityApi.updateEndpoint(point.endpointId, endpointRoomPayload(point, room.roomId));
      if (updated?.endpointId !== point.endpointId || updated.mapId !== map.mapId || updated.roomId !== room.roomId
        || !updated.active || !updated.accessible) {
        throw Error(`Máy chủ chưa xác nhận gắn điểm “${point.endpointName}” vào phòng.`);
      }
      endpointsById.set(point.endpointId, updated);
    }
    if (group.roomId === room.roomId) continue;
    const body = groupPayload({ ...groupFromApi(group, group.members), roomId: room.roomId }, map.mapId);
    const updated = await facilityApi.updateEndpointGroup(group.endpointGroupId, body);
    if (updated?.endpointGroupId !== group.endpointGroupId || updated.mapId !== map.mapId || updated.roomId !== room.roomId
      || !updated.active || updated.selectionPolicy !== 'PRIORITY' || !updated.allowFallback) {
      throw Error(`Máy chủ chưa xác nhận gắn nhóm “${group.groupName}” vào phòng.`);
    }
    groupsById.set(group.endpointGroupId, updated);
  }
  return { endpoints: [...endpointsById.values()], catalog: { ...catalog, groups: [...groupsById.values()] } };
}

async function savePublishedRoomGroups(draft, selections, rooms, groups, map) {
  const roomsById = new Map(rooms.map(room => [room.roomId, room]));
  for (const feature of draft.features) {
    if (feature.type !== 'ROOM' || !Object.hasOwn(selections, feature.id)) continue;
    const groupId = selections[feature.id];
    const room = roomsById.get(feature.roomId);
    if (!room) throw Error(`Không tìm thấy phòng "${feature.roomName || feature.label}" sau khi áp dụng.`);
    if (groupId === (room.defaultEndpointGroupId ?? null)) continue;
    if (!groupId && !groups.some(group => group.endpointGroupId === room.defaultEndpointGroupId && groupMatchesRoom(group, room.roomId))) continue;
    const body = roomPayload({ ...roomForm(room), defaultEndpointGroupId: groupId }, room.roomId, rooms, groups, [map]);
    const updated = await facilityApi.updateRoom(room.roomId, body);
    if (updated?.roomId !== room.roomId || (updated.defaultEndpointGroupId ?? null) !== groupId) {
      throw Error(`Máy chủ chưa xác nhận nhóm điểm của phòng "${room.roomName}".`);
    }
    roomsById.set(room.roomId, updated);
  }
  return [...roomsById.values()];
}

function reshapeFeature(feature, points, offset) {
  const next = { ...feature, points };
  if (feature.type === 'ROOM' && feature.labelPosition) {
    const { x, y } = feature.labelPosition;
    next.labelPosition = offset ? { x: x + offset.x, y: y + offset.y } : clampRoomLabel(feature.labelPosition, points);
  }
  return next;
}

function constrainLabel(target, previous, points, corners) {
  const next = clampRoomLabel(target, points);
  if (!next) return previous;
  const fits = anchor => pointInRoom(anchor, points) && corners.every(corner => pointInRoom({ x: anchor.x + corner.x, y: anchor.y + corner.y }, points));
  if (fits(next) || !fits(previous)) return next;
  // Slide along the edge when the pointer moves beyond it.
  let shifted = next;
  for (const corner of corners) {
    const vertex = { x: shifted.x + corner.x, y: shifted.y + corner.y };
    const clipped = clampRoomLabel(vertex, points);
    shifted = { x: shifted.x + (clipped.x - vertex.x), y: shifted.y + (clipped.y - vertex.y) };
  }
  if (fits(shifted)) return shifted;
  // At concave notches fall back to the nearest admissible step from the previous position.
  let inside = previous, outside = next;
  for (let i = 0; i < 16; i++) {
    const middle = { x: (inside.x + outside.x) / 2, y: (inside.y + outside.y) / 2 };
    if (fits(middle)) inside = middle;
    else outside = middle;
  }
  return inside;
}

export default function MapPresentationEditor({ mapId, onOpenLibrary, onDirtyChange }) {
  const [entry, setEntry] = useState(null), [document, setDocument] = useState(null), [saved, setSaved] = useState('');
  const [zoneCatalog, setZoneCatalog] = useState({ rows: [], failed: false });
  const [zoneRetry, setZoneRetry] = useState(0);
  const [targetCatalog, setTargetCatalog] = useState({ groups: [], members: [], failed: false });
  const [endpoints, setEndpoints] = useState([]), [rooms, setRooms] = useState([]), [imageUrl, setImageUrl] = useState(''), [imageError, setImageError] = useState('');
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [saving, setSaving] = useState(false), [loading, setLoading] = useState(true);
  const [tracingWalls, setTracingWalls] = useState(false);
  const traceRequest = useRef(null);
  const busy = saving || tracingWalls;
  const [tool, setTool] = useState('select'), [selectedId, setSelectedId] = useState(''), [opacity, setOpacity] = useState(1), [preview, setPreview] = useState(false), [points, setPoints] = useState([]);
  const [history, setHistory] = useState([]), [future, setFuture] = useState([]), [reload, setReload] = useState(0);
  const [manualView, setView] = useState(null);
  const [expanded, setExpanded] = useState(false), [spacePanning, setSpacePanning] = useState(false), [showEndpoints, setShowEndpoints] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true), [drawingAssist, setDrawingAssist] = useState(null);
  const [drawingPreview, setDrawingPreview] = useState([]);
  const svgRef = useRef(null), contentRef = useRef(null), drag = useRef(null), current = useRef(document), rotationGesture = useRef(null);
  const lastPointer = useRef(null), roomCatalog = useRef([]), roomFloorId = useRef(null), actionLock = useRef(false);
  const legacyRoomGroups = useRef(false), refreshRoomGroups = useRef(null);
  const [catalogStale, setCatalogStale] = useState(false);
  current.current = document;
  const dirty = document && JSON.stringify(document) !== saved;
  const destinationGroups = useMemo(() => roomGroupTargets(targetCatalog.groups, targetCatalog.members, endpoints, mapId), [targetCatalog, endpoints, mapId]);
  const selected = document?.features.find(f => f.id === selectedId && isVisibleMapFeature(f));
  const removedRooms = removedPublishedRooms(entry?.published, document, endpoints);
  const rotation = document?.rotationDegrees ?? 0;
  const displayImage = useMapImageAlignment(imageUrl), imageAngle = displayImage.angle;
  const autoRotation = featureAlignment(document?.features, rotation) ?? nearestAlignment(imageAngle, rotation);
  const initialAlignment = useRef('');
  useEffect(() => {
    const key = `${mapId}:${reload}`;
    if (!entry || imageAngle === null || initialAlignment.current === key) return;
    initialAlignment.current = key;
    // Only a brand-new scan is automatically oriented. Saved/manual edits win.
    const draft = current.current;
    if (entry.revision || draft?.features.length || draft?.rotationDegrees || !imageAngle) return;
    const next = { ...draft, rotationDegrees: imageAngle };
    current.current = next; setDocument(next);
    setNotice('Đã căn thẳng góc nhìn theo map quét. Lưu nháp để giữ hướng này.');
  }, [entry, imageAngle, mapId, reload]);
  const outline = opacity > 0 ? displayImage.outline : undefined;
  const source = entry?.source;
  const zones = useMemo(() => {
    if (!source || source.mapId !== mapId) return [];
    return mapZoneShapes(zoneCatalog.rows, mapId, vertices => clipMapPolygon(
      vertices.map(([xM, yM]) => worldToLocal({ xM, yM }, source)), source.widthM, source.heightM));
  }, [source, mapId, zoneCatalog.rows]);
  const fitBounds = useMemo(() => {
    if (!source) return null;
    return contentBounds(source, document?.features, endpoints.filter(e => e.active && e.accessible), rotation,
      { outline, localPoints: zones.flatMap(zone => zone.points) });
  }, [source, document?.features, endpoints, zones, rotation, outline]);
  const view = manualView ?? fitBounds;
  const clearDrawingHints = () => { setDrawingAssist(null); setDrawingPreview(values => values.length ? [] : values); };
  useEffect(() => {
    lastPointer.current = null; clearDrawingHints();
  }, [tool, preview, snapEnabled, rotation, mapId, reload]);
  useEffect(() => { lastPointer.current = null; clearDrawingHints(); }, [spacePanning]);
  useEffect(() => { onDirtyChange?.(!!dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    setTracingWalls(false); setNotice('');
    if (!mapId) { setLoading(false); return; }
    const controller = new AbortController(); let url;
    setLoading(true); setError(''); setImageError(''); setEntry(null); setDocument(null); setImageUrl(''); setPoints([]); setSelectedId(''); setHistory([]); setFuture([]);
    Promise.all([mapPresentationApi.get(mapId, controller.signal), allFacilityPages(facilityApi.listEndpoints), allFacilityPages(params => facilityApi.listRooms({ ...params, ...(getSession()?.account?.role === 'ADMIN' ? { includeDeleted: true } : {}) })), allFacilityPages(facilityApi.listMaps), loadRoomGroupCatalog(controller.signal)]).then(([value, rows, roomRows, maps, targets]) => {
      if (controller.signal.aborted) return;
      const mapEndpoints = rows.filter(e => e.mapId === mapId);
      const floorId = maps.find(map => map.mapId === mapId)?.floorId;
      roomFloorId.current = floorId; setCatalogStale(false);
      const mapRooms = roomRows.filter(room => !floorId || room.floorId === floorId);
      roomCatalog.current = roomRows;
      const localRoomGroupDraft = readRoomGroupDraft(value);
      const savedSelections = localRoomGroupDraft?.selections;
      const groups = roomGroupTargets(targets.groups, targets.members, mapEndpoints, mapId);
      const draftWithGroups = savedSelections ? applyRoomGroupSelections(value.draft, savedSelections)
        : hydrateRoomGroupSelections(value.draft, mapRooms, groups);
      legacyRoomGroups.current = !!savedSelections || draftWithGroups.features.some((feature, index) =>
        feature.endpointGroupId && !value.draft.features[index].endpointGroupId);
      const restoredDraft = applyRoomFallbackSelections(draftWithGroups, localRoomGroupDraft?.fallbacks ?? {});
      const hydratedDraft = hydrateRoomFeatures(restoredDraft, mapEndpoints, mapRooms, value.published);
      setTargetCatalog(targets);
      setEntry(value); setDocument(hydratedDraft); setSaved(JSON.stringify(localRoomGroupDraft?.pending ? value.draft : restoredDraft)); setEndpoints(mapEndpoints); setRooms(mapRooms);
      setView(null);
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    apiRequest(`/api/v1/maps/${encodeURIComponent(mapId)}/image.png`, { signal: controller.signal, responseType: 'blob' }).then(blob => {
      if (!controller.signal.aborted) { url = URL.createObjectURL(blob); setImageUrl(url); }
    }).catch(e => { if (!controller.signal.aborted) setImageError(e.message); });
    return () => {
      controller.abort();
      traceRequest.current?.abort(); traceRequest.current = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [mapId, reload]);
  useEffect(() => {
    if (!mapId) return;
    const controller = new AbortController();
    setZoneCatalog({ rows: [], failed: false });
    allFacilityPages(params => facilityApi.listZones(params, { signal: controller.signal })).then(rows => {
      if (!controller.signal.aborted) setZoneCatalog({ rows, failed: false });
    }).catch(() => {
      if (!controller.signal.aborted) setZoneCatalog({ rows: [], failed: true });
    });
    return () => controller.abort();
  }, [mapId, reload, zoneRetry]);
  useEffect(() => {
    if (!mapId || loading) return;
    let controller;
    const load = async () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const result = await loadRoomGroupCatalog(signal);
      if (!signal.aborted) setTargetCatalog(previous => result.failed ? { ...previous, failed: true } : result);
    };
    refreshRoomGroups.current = load;
    window.addEventListener('focus', load);
    return () => { controller?.abort(); refreshRoomGroups.current = null; window.removeEventListener('focus', load); };
  }, [mapId, loading]);
  useEffect(() => {
    setView(null);
  }, [rotation, opacity > 0]);
  useEffect(() => {
    if (!dirty) return;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const change = next => { const previous = current.current, normalized = preserveRoomColors(previous, next); setHistory(h => [...h.slice(-49), previous]); setFuture([]); current.current = normalized; setDocument(normalized); setNotice(''); };
  const beginRotation = () => { if (!rotationGesture.current) rotationGesture.current = current.current; };
  const endRotation = () => {
    const before = rotationGesture.current;
    rotationGesture.current = null;
    if (before && JSON.stringify(before) !== JSON.stringify(current.current)) { setHistory(h => [...h.slice(-49), before]); setFuture([]); }
  };
  const rotate = value => {
    if (busy || preview || entry.sourceChanged || !Number.isFinite(value)) return;
    const angle = normalizeRotation(value);
    if (angle === (current.current.rotationDegrees ?? 0)) return;
    const next = preserveRoomColors(current.current, { ...current.current, rotationDegrees: angle });
    drag.current = null; setPoints([]);
    if (rotationGesture.current) { current.current = next; setDocument(next); setNotice(''); }
    else change(next);
  };
  const update = patch => {
    if (isSosRoom(patch.roomType) && current.current.features.some(feature => feature.id !== selectedId && feature.type === 'ROOM' && isSosRoom(feature.roomType))) {
      setNotice('Mỗi bản vẽ chỉ được có một phòng SOS. Đổi phòng SOS cũ về loại thường trước khi chọn phòng mới.');
      return;
    }
    if (selected?.type === 'ROOM' && Object.hasOwn(patch, 'roomType') && !Object.hasOwn(patch, 'roomCode')) {
      patch = { ...patch, ...roomTypePatch(selected, patch.roomType, [...roomCatalog.current, ...current.current.features], selected) };
    }
    const next = patch.points ? reshapeFeature({ ...selected, ...patch }, patch.points) : { ...selected, ...patch };
    if (patch.color && next.type === 'ROOM') next.color = patch.color.toUpperCase();
    change({ ...document, features: document.features.map(f => f.id === selectedId ? next : f) });
  };
  const add = (type, values, { continueDrawing = false } = {}) => {
    if (current.current.features.length >= 500) { setError('Tối đa 500 đối tượng.'); return false; }
    if (values.some(point => !insideMap(point, entry.source))) return false;
    if (type === 'WALL' && Math.hypot(values[1].x - values[0].x, values[1].y - values[0].y) < 1e-8) return false;
    const feature = newFeature(type, values, entry.source);
    if (type === 'ROOM') {
      feature.color = nextRoomColor(values, current.current.features); feature.label = nextRoomName(current.current.features);
      feature.roomCode = nextRoomCode([...roomCatalog.current, ...current.current.features]); feature.roomName = feature.label;
      feature.roomType = 'GENERAL'; feature.roomDescription = ''; feature.roomPublicVisible = true;
    }
    if (type === 'WALL') feature.label = '';
    change({ ...current.current, features: [...current.current.features, feature] }); setSelectedId(feature.id);
    setPoints(continueDrawing ? [values.at(-1)] : []); if (!continueDrawing) setTool('select');
    clearDrawingHints(); return true;
  };
  const traceWalls = async () => {
    if (!imageUrl || !source || source.mapId !== mapId || busy || preview || entry.sourceChanged
      || actionLock.current || traceRequest.current) return;
    if (current.current.features.length >= 500) {
      setNotice('Bản vẽ đã đủ 500 đối tượng. Xóa bớt đối tượng để có thể thêm tường.');
      return;
    }
    const controller = new AbortController();
    traceRequest.current = controller;
    setTracingWalls(true); setError(''); setNotice('');
    try {
      const paths = await readScanWalls(imageUrl, source, controller.signal);
      if (controller.signal.aborted) return;
      if (!paths.length) { setNotice('Không tìm thấy nét đen đủ rõ để vẽ tường.'); return; }
      const draft = current.current;
      const { added, omitted } = buildScanWallFeatures(paths, draft.features, source);
      if (!added.length && !omitted) { setNotice('Các nét tường nhận diện được đã có trong bản vẽ.'); return; }
      if (added.length) {
        change({ ...draft, features: [...draft.features, ...added] });
        setPoints([]); setSelectedId(''); setTool('select'); clearDrawingHints();
      }
      setNotice(omitted
        ? `Đã thêm ${added.length} nét tường. Còn ${omitted} nét vượt giới hạn 500 đối tượng của bản vẽ.`
        : `Đã thêm ${added.length} nét tường theo bản quét. Bấm vào tường để chỉnh hoặc chọn Hoàn tác để bỏ lần vẽ này.`);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause.message || 'Không thể nhận diện tường từ ảnh quét.');
    } finally {
      if (traceRequest.current === controller) { traceRequest.current = null; setTracingWalls(false); }
    }
  };
  const finish = () => {
    if (tool === 'WALL') { setPoints([]); setTool('select'); clearDrawingHints(); }
    else if (points.length >= 3) add('ROOM', points);
  };
  const restoreHistory = next => {
    drag.current = null; current.current = next; setDocument(next); setPoints([]); clearDrawingHints();
    setSelectedId(id => next.features.some(feature => feature.id === id) ? id : '');
  };
  const undo = () => {
    const before = drag.current?.before || current.current;
    if (!history.length) { if (drag.current) restoreHistory(before); return; }
    setFuture(f => [before, ...f]); restoreHistory(history.at(-1)); setHistory(h => h.slice(0, -1));
  };
  const redo = () => {
    const before = drag.current?.before || current.current;
    if (!future.length) { if (drag.current) restoreHistory(before); return; }
    setHistory(h => [...h, before]); restoreHistory(future[0]); setFuture(f => f.slice(1));
  };
  const localPoint = (event, allowOutside = false) => {
    const matrix = contentRef.current?.getScreenCTM(); if (!matrix) return null;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const local = fromView(p, entry.source, 0);
    return allowOutside || insideMap(local, entry.source) ? local : null;
  };
  const labelCorners = (element, anchor) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const inverse = contentRef.current.getScreenCTM().inverse();
    return [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => {
      const local = fromView(new DOMPoint(x, y).matrixTransform(inverse), source);
      return { x: local.x - anchor.x, y: local.y - anchor.y };
    });
  };
  const snapTolerance = () => {
    const matrix = contentRef.current?.getScreenCTM();
    const scale = matrix && Math.hypot(matrix.a, matrix.b);
    return scale > 0 ? 10 / scale : 0;
  };
  const assistedPoint = (event, { anchor = null, excludeId = null, orthogonal = true, point = null } = {}) => {
    const raw = point || localPoint(event); if (!raw) return null;
    const enabled = snapEnabled && !event.altKey;
    const result = snapDrawingPoint(raw, { features: enabled ? current.current.features : [], source: entry.source,
      rotation, tolerance: enabled ? snapTolerance() : 0, anchor, orthogonal: orthogonal && !!event.shiftKey, excludeId });
    return insideMap(result.point, entry.source) ? result : null;
  };
  const showDrawingHover = event => {
    if (preview || busy || entry.sourceChanged || spacePanning || !['WALL', 'polygon', 'ROOM', 'CHARGER'].includes(tool)) { clearDrawingHints(); return; }
    const result = assistedPoint(event, { anchor: points.at(-1) });
    if (!result) { clearDrawingHints(); return; }
    setDrawingAssist(result.kind ? result : null);
    if (points.length && ['WALL', 'polygon'].includes(tool) && Math.hypot(result.point.x - points.at(-1).x, result.point.y - points.at(-1).y) > 1e-8) setDrawingPreview([points.at(-1), result.point]);
    else setDrawingPreview(values => values.length ? [] : values);
  };
  const zoom = (factor, anchor = null) => setView(manual => {
    const previous = manual ?? fitBounds;
    const bounds = rotationBounds(entry.source, current.current.rotationDegrees ?? 0);
    const width = Math.min(bounds.width, Math.max(Math.min(bounds.width / 12, fitBounds.width / 4), previous.width * factor));
    const height = Math.min(bounds.height, Math.max(Math.min(bounds.height / 12, fitBounds.height / 4), previous.height * factor));
    const xRatio = anchor ? (anchor.x - previous.x) / previous.width : .5, yRatio = anchor ? (anchor.y - previous.y) / previous.height : .5;
    return { width, height, x: Math.max(bounds.x, Math.min(bounds.x + bounds.width - width, previous.x + (previous.width - width) * xRatio)), y: Math.max(bounds.y, Math.min(bounds.y + bounds.height - height, previous.y + (previous.height - height) * yRatio)) };
  });
  const featureDown = (event, feature, handle = null) => {
    if (tool !== 'select' || spacePanning || preview || busy || entry.sourceChanged || event.button !== 0 || drag.current) return;
    event.stopPropagation(); event.preventDefault(); setSelectedId(feature.id);
    const label = handle === 'label';
    (label ? event.currentTarget : svgRef.current).focus({ preventScroll: true });
    const start = localPoint(event, label); if (!start) return;
    setView(view);
    svgRef.current.setPointerCapture(event.pointerId);
    const active = { id: feature.id, handle, start, before: current.current, pointerId: event.pointerId };
    if (label) {
      active.labelStart = roomLabelPosition(feature);
      active.labelPosition = active.labelStart;
      active.corners = labelCorners(event.currentTarget, active.labelStart);
    }
    drag.current = active;
  };
  const roomLabelKeyDown = (event, feature) => {
    const step = arrowSteps[event.key];
    if (!step || event.ctrlKey || event.metaKey || event.altKey || drag.current) return;
    event.preventDefault(); event.stopPropagation(); setSelectedId(feature.id);
    const anchor = roomLabelPosition(feature);
    const start = toView(anchor, source, rotation);
    const distance = source.resolutionMPerPixel * (event.shiftKey ? 5 : 1);
    const target = fromView({ x: start.x + step[0] * distance, y: start.y + step[1] * distance }, source, rotation);
    const labelPosition = constrainLabel(target, anchor, feature.points, labelCorners(event.currentTarget, anchor));
    if (!samePosition(anchor, labelPosition)) {
      const draft = current.current;
      change({ ...draft, features: draft.features.map(f => f.id === feature.id ? { ...f, labelPosition } : f) });
    }
  };
  const pointerDown = event => {
    if (drag.current) return;
    svgRef.current.focus({ preventScroll: true });
    if (tool === 'pan' || spacePanning || event.button === 1) {
      event.preventDefault();
      svgRef.current.setPointerCapture(event.pointerId);
      drag.current = { pan: true, start: { x: event.clientX, y: event.clientY }, view, scale: svgRef.current.getScreenCTM().a };
      return;
    }
    if (preview || busy || entry.sourceChanged || event.button !== 0) return;
    if (tool === 'select') { setSelectedId(''); clearDrawingHints(); return; }
    const p = tool === 'align' ? localPoint(event) : assistedPoint(event, { anchor: points.at(-1) })?.point;
    if (!p) return;
    setView(view);
    if (tool === 'align') {
      if (!points.length) { setPoints([p]); return; }
      const angle = straightenRotation(points[0], p, entry.source, rotation);
      if (angle === null) { setNotice('Chọn hai điểm cách xa nhau trên cùng một đoạn tường thẳng.'); return; }
      rotate(angle); setPoints([]); setTool('select');
      setNotice('Đã căn tường theo chiều ngang/dọc. Lưu nháp để giữ góc xoay.');
      return;
    }
    if (tool === 'ROOM') { svgRef.current.setPointerCapture(event.pointerId); drag.current = { roomStart: p }; setPoints(viewRectangle(p, p, entry.source, rotation)); }
    else if (tool === 'CHARGER') add(tool, [p]);
    else if (tool === 'WALL') {
      if (points.length) add('WALL', [points[0], p], { continueDrawing: true });
      else { setPoints([p]); clearDrawingHints(); }
    } else if (tool === 'polygon') setPoints(values => [...values, p]);
  };
  const pointerMove = event => {
    lastPointer.current = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey, shiftKey: event.shiftKey };
    const active = drag.current; if (!active) { showDrawingHover(event); return; }
    if (active.pointerId != null && event.pointerId != null && active.pointerId !== event.pointerId) return;
    if (active.pan) {
      const bounds = rotationBounds(entry.source, rotation);
      setView({ ...active.view, x: Math.max(bounds.x, Math.min(bounds.x + bounds.width - active.view.width, active.view.x - (event.clientX - active.start.x) / active.scale)), y: Math.max(bounds.y, Math.min(bounds.y + bounds.height - active.view.height, active.view.y - (event.clientY - active.start.y) / active.scale)) });
      return;
    }
    const raw = localPoint(event, active.handle === 'label'); if (!raw) { clearDrawingHints(); return; }
    if (active.roomStart) {
      const result = assistedPoint(event, { orthogonal: false }); if (!result) return;
      setDrawingAssist(result.kind ? result : null);
      setPoints(viewRectangle(active.roomStart, result.point, entry.source, rotation)); return;
    }
    const original = active.before.features.find(f => f.id === active.id);
    if (active.handle === 'label') {
      const anchor = active.labelStart;
      const target = { x: anchor.x + (raw.x - active.start.x), y: anchor.y + (raw.y - active.start.y) };
      const labelPosition = constrainLabel(target, active.labelPosition, original.points, active.corners);
      active.labelPosition = labelPosition;
      const next = samePosition(anchor, labelPosition) ? active.before : {
        ...active.before, features: active.before.features.map(f => f.id === original.id ? { ...f, labelPosition } : f),
      };
      current.current = next; setDocument(next);
      return;
    }
    const first = original.points[0];
    const moving = active.handle === null;
    const target = moving ? { x: first.x + raw.x - active.start.x, y: first.y + raw.y - active.start.y } : raw;
    const previousVertex = original.points[(active.handle + original.points.length - 1) % original.points.length];
    const anchor = moving ? (event.shiftKey ? first : null) : previousVertex;
    const result = ['LABEL', 'LANDMARK'].includes(original.type) ? { point: target, kind: null } : assistedPoint(event, { excludeId: original.id, point: target, anchor });
    if (!result) return;
    setDrawingAssist(result.kind ? result : null);
    const p = result.point;
    const values = original.points.map((point, i) => moving ? { x: point.x + p.x - first.x, y: point.y + p.y - first.y } : i === active.handle ? p : point);
    if (values.some(point => !insideMap(point, entry.source))) return;
    const offset = moving ? { x: p.x - first.x, y: p.y - first.y } : null;
    const next = preserveRoomColors(active.before, { ...active.before, features: active.before.features.map(f => f.id === active.id ? reshapeFeature(f, values, offset) : f) });
    current.current = next; setDocument(next);
  };
  const pointerUp = event => {
    const active = drag.current; if (!active) return;
    if (active.pointerId != null && active.pointerId !== event.pointerId) return;
    if (active.handle === 'label') pointerMove(event);
    drag.current = null; clearDrawingHints();
    if (active.pan) return;
    if (active.roomStart) {
      const result = assistedPoint(event, { orthogonal: false });
      const values = result && viewRectangle(active.roomStart, result.point, entry.source, rotation);
      const area = values && Math.abs(values.reduce((sum, a, i) => { const b = values[(i + 1) % values.length]; return sum + a.x * b.y - b.x * a.y; }, 0));
      if (values && area > .000001 && values.every(point => insideMap(point, entry.source))) add('ROOM', values);
      else { setPoints([]); if (values && area > .000001) setNotice('Vùng vẽ vượt ra ngoài ảnh quét. Kéo vùng nhỏ hơn hoặc dùng Đa giác sát mép map.'); }
    } else if (JSON.stringify(active.before) !== JSON.stringify(current.current)) { setHistory(h => [...h.slice(-49), active.before]); setFuture([]); }
  };
  const action = async name => {
    if (actionLock.current || traceRequest.current) return;
    if (name === 'publish' && catalogStale) { setError('Đã áp dụng, chưa tải lại được dữ liệu. Tải lại bản vẽ trước khi áp dụng tiếp.'); return; }
    actionLock.current = true;
    setSaving(true); setError(''); setNotice('');
    try {
      const snapshot = name === 'unpublish' ? current.current : persistRoomColors(current.current), changed = JSON.stringify(snapshot) !== saved;
      const issues = presentationIssues({ ...snapshot, features: snapshot.features.filter(isVisibleMapFeature) }, entry.source);
      if (issues.length) throw Error(issues[0]);
      const fallbacks = roomFallbackSelections(snapshot);
      const hasFallbacks = Object.keys(fallbacks).length > 0;
      if (name === 'publish') {
        const incomplete = snapshot.features.find(feature => feature.type === 'ROOM' && ((!feature.endpointId && !feature.endpointGroupId)
          || !feature.roomCode?.trim() || !(feature.roomName || feature.label)?.trim() || !feature.roomType?.trim()));
        if (incomplete) throw Error(`Phòng "${incomplete.roomName || incomplete.label || 'chưa đặt tên'}" cần đủ mã phòng, tên, loại phòng và một điểm hoặc nhóm điểm trước khi áp dụng.`);
        const invalidGroup = snapshot.features.find(feature => feature.endpointGroupId && !destinationGroups.some(group =>
          group.endpointGroupId === feature.endpointGroupId && groupMatchesRoom(group, feature.roomId)));
        if (invalidGroup) throw Error(`Kiểm tra lại nhóm điểm của phòng "${invalidGroup.roomName || invalidGroup.label}" trước khi áp dụng.`);
        if (hasFallbacks) roomFallbackBindings(snapshot, fallbacks, { groups: destinationGroups, rooms: roomCatalog.current, endpoints });
      }
      let value = entry;
      const selections = roomGroupSelections(snapshot);
      const groupFeatures = snapshot.features.filter(feature => feature.type === 'ROOM' && feature.endpointGroupId);
      const localDraft = readRoomGroupDraft(entry);
      const publishedWithSelections = localDraft?.selections ? applyRoomGroupSelections(entry.draft, localDraft.selections) : entry.draft;
      const pendingDraft = name === 'publish' && localDraft?.pending && applyRoomFallbackSelections(publishedWithSelections, localDraft.fallbacks ?? {});
      const resume = pendingDraft && [pendingDraft, hydrateRoomFeatures(pendingDraft, endpoints, rooms, entry.published)]
        .some(draft => JSON.stringify(snapshot) === JSON.stringify(persistRoomColors(draft)));
      const roomDraft = () => ({ selections: legacyRoomGroups.current ? selections : undefined, fallbacks });
      const saveDraft = async draft => {
        value = await mapPresentationApi.save(mapId, { expectedRevision: value.revision, sourceAssetHash: entry.source.assetHash, document: draft });
        setEntry(value);
      };
      if (name !== 'unpublish' && !resume) {
        const serverSnapshot = { ...snapshot, features: snapshot.features.map(({ bindRoomFallback, ...feature }) => feature) };
        let draft = legacyRoomGroups.current ? presentationWithRoomGroupEndpoints(serverSnapshot, destinationGroups) : serverSnapshot;
        const savedEndpoints = new Map(value.draft.features.map(feature => [feature.id, feature.endpointId]));
        const changedGroupEndpoint = legacyRoomGroups.current && draft.features.some(feature =>
          Object.hasOwn(selections, feature.id) && selections[feature.id] && savedEndpoints.get(feature.id) !== feature.endpointId);
        if (changed || !entry.revision || changedGroupEndpoint) await saveDraft(draft);
        if (!legacyRoomGroups.current && groupFeatures.length && groupFeatures.every(feature =>
          value.draft.features.some(saved => saved.id === feature.id && saved.type === 'ROOM' && saved.endpointGroupId == null))) {
          // This presentation API only stores an endpoint. The room API stores the group after publication assigns a room ID.
          legacyRoomGroups.current = true;
          draft = presentationWithRoomGroupEndpoints(serverSnapshot, destinationGroups);
          await saveDraft(draft);
        }
        if (Math.abs((value.draft.rotationDegrees ?? 0) - (draft.rotationDegrees ?? 0)) > .000001) throw Error('Máy chủ chưa lưu được góc xoay. Cập nhật backend hỗ trợ căn hướng bản đồ rồi lưu lại.');
        const savedRooms = new Map(value.draft.features.filter(f => f.type === 'ROOM').map(f => [f.id, f]));
        const missingLabel = draft.features.some(f => {
          if (f.type !== 'ROOM') return false;
          const position = savedRooms.get(f.id)?.labelPosition;
          return (f.labelPosition || position) && !samePosition(f.labelPosition, position);
        });
        if (missingLabel) throw Error('Máy chủ chưa lưu được vị trí tên phòng. Bản chỉnh sửa vẫn còn ở đây để bạn lưu lại.');
        if (draft.features.some(f => f.type === 'ROOM' && ((f.endpointGroupId ?? null) !== (savedRooms.get(f.id)?.endpointGroupId ?? null)
          || (legacyRoomGroups.current && Object.hasOwn(selections, f.id) && selections[f.id] && f.endpointId !== savedRooms.get(f.id)?.endpointId)))) {
          throw Error('Máy chủ chưa lưu được nhóm điểm của phòng. Bản chỉnh sửa vẫn ở đây để bạn lưu lại.');
        }
        current.current = snapshot; setDocument(snapshot); setSaved(JSON.stringify(snapshot));
        if (legacyRoomGroups.current || hasFallbacks) rememberRoomGroupDraft(value, roomDraft());
      }
      if (name === 'publish' && !resume) value = await mapPresentationApi.publish(mapId, value.revision);
      if (name === 'unpublish') {
        value = await mapPresentationApi.unpublish(mapId, value.revision);
        if (localDraft) rememberRoomGroupDraft(value, localDraft);
      }
      setEntry(value);
      if (name === 'publish') {
        const syncLegacyGroups = legacyRoomGroups.current && Object.keys(selections).length > 0;
        const syncGroups = syncLegacyGroups || hasFallbacks;
        const publishedDraft = syncLegacyGroups ? applyRoomGroupSelections(value.draft, selections) : value.draft;
        const draftDuringSync = applyRoomFallbackSelections(publishedDraft, fallbacks);
        if (syncGroups) rememberRoomGroupDraft(value, { ...roomDraft(), pending: true });
        current.current = draftDuringSync; setDocument(draftDuringSync); setSaved(JSON.stringify(value.draft));
        const synchronized = value.draft.features.filter(feature => feature.type === 'ROOM' && feature.roomId).map(feature => ({
          roomId: feature.roomId, roomCode: feature.roomCode, roomName: feature.roomName || feature.label,
          roomType: feature.roomType, departmentCode: feature.departmentCode, description: feature.roomDescription,
          publicVisible: feature.roomPublicVisible !== false, active: true,
          defaultEndpointGroupId: feature.endpointGroupId || rooms.find(room => room.roomId === feature.roomId)?.defaultEndpointGroupId,
        }));
        roomCatalog.current = [...roomCatalog.current.filter(room => !synchronized.some(value => value.roomId === room.roomId)), ...synchronized];
        setRooms(previous => [...previous.filter(room => !synchronized.some(value => value.roomId === room.roomId)), ...synchronized]);
        const roomsByPoint = new Map();
        for (const feature of value.draft.features.filter(item => item.type === 'ROOM')) {
          if (feature.endpointId) roomsByPoint.set(feature.endpointId, feature);
          const group = destinationGroups.find(item => item.endpointGroupId === feature.endpointGroupId);
          for (const point of group?.points ?? []) roomsByPoint.set(point.endpointId, feature);
        }
        setEndpoints(previous => previous.map(endpoint => {
          const feature = roomsByPoint.get(endpoint.endpointId);
          return feature ? { ...endpoint, roomId: feature.roomId, publicVisible: feature.roomPublicVisible !== false || endpoint.publicVisible } : endpoint;
        }));
        setHistory([]); setFuture([]);
        if (!syncGroups) window.dispatchEvent(new Event('mediassist-facility-updated'));
        try {
          let [roomRows, endpointRows, latestTargets] = await Promise.all([
            allFacilityPages(params => facilityApi.listRooms({ ...params, ...(getSession()?.account?.role === 'ADMIN' ? { includeDeleted: true } : {}) })),
            allFacilityPages(params => facilityApi.listEndpoints({ ...params, ...(hasFallbacks ? { includeDeleted: true } : {}) })),
            hasFallbacks ? loadRoomGroupCatalog() : targetCatalog,
          ]);
          const map = { mapId, floorId: roomFloorId.current };
          if (hasFallbacks) {
            if (latestTargets.failed) throw Error('Không tải được danh sách nhóm điểm để gắn vào phòng.');
            const bound = await bindPublishedRoomFallbacks(publishedDraft, fallbacks, roomRows, endpointRows, latestTargets, map);
            endpointRows = bound.endpoints;
            latestTargets = bound.catalog;
            setTargetCatalog(latestTargets);
            setEndpoints(endpointRows.filter(endpoint => endpoint.mapId === mapId && endpoint.active));
          }
          if (syncGroups) {
            const groups = hasFallbacks ? roomGroupTargets(latestTargets.groups, latestTargets.members, endpointRows, mapId) : destinationGroups;
            roomRows = await savePublishedRoomGroups(value.draft, syncLegacyGroups ? selections : fallbacks, roomRows, groups, map);
            rememberRoomGroupDraft(value, null);
            current.current = publishedDraft; setDocument(publishedDraft); setSaved(JSON.stringify(publishedDraft));
            window.dispatchEvent(new Event('mediassist-facility-updated'));
          }
          roomCatalog.current = roomRows;
          setRooms(roomRows.filter(room => !roomFloorId.current || room.floorId === roomFloorId.current));
          setEndpoints(endpointRows.filter(endpoint => endpoint.mapId === mapId && (!hasFallbacks || endpoint.active)));
        } catch (error) {
          if (syncGroups) {
            window.dispatchEvent(new Event('mediassist-facility-updated'));
            setError(`Đã áp dụng bản đồ. Chưa lưu được nhóm điểm của phòng. Bấm Áp dụng bản đồ để thử lại. ${error.message}`);
            return;
          }
          setCatalogStale(true);
          setError(`Đã áp dụng, chưa tải lại được dữ liệu: ${error.message}. Tải lại bản vẽ trước khi áp dụng tiếp.`);
          return;
        }
      }
      setNotice(name === 'publish' ? 'Đã áp dụng bản đồ và đồng bộ phòng, điểm đích vào database.' : name === 'unpublish' ? 'Đã bỏ áp dụng bản vẽ, giữ lại bản nháp.' : hasFallbacks || legacyRoomGroups.current && groupFeatures.length
        ? 'Đã lưu bản nháp trên máy chủ. Lựa chọn nhóm được giữ trong tab này cho tới khi áp dụng.' : 'Đã lưu bản nháp trên máy chủ.');
    } catch (e) { setError(e.message); } finally { actionLock.current = false; setSaving(false); }
  };
  const discardReload = async () => { if (!dirty || await confirmAction('Bỏ các chỉnh sửa chưa lưu và tải lại?')) setReload(v => v + 1); };
  const pointerCancel = event => {
    const active = drag.current;
    if (active?.pointerId != null && event?.pointerId != null && event.pointerId !== active.pointerId) return;
    if (active?.before) { current.current = active.before; setDocument(active.before); }
    if (active?.pointerId != null && svgRef.current?.hasPointerCapture(active.pointerId)) svgRef.current.releasePointerCapture(active.pointerId);
    drag.current = null; setPoints([]); lastPointer.current = null; clearDrawingHints();
  };
  const pointerLeave = () => { if (!drag.current) { lastPointer.current = null; clearDrawingHints(); } };
  const duplicateSelected = () => {
    if (!selected || busy || preview || entry.sourceChanged) return;
    if (document.features.length >= 500) { setError('Tối đa 500 đối tượng.'); return; }
    const dx = Math.min(.15, entry.source.widthM - Math.max(...selected.points.map(p => p.x)));
    const dy = Math.min(.15, entry.source.heightM - Math.max(...selected.points.map(p => p.y)));
    const kind = presentationFeatureKind(selected);
    const translated = reshapeFeature(selected, selected.points.map(p => ({ x: p.x + dx, y: p.y + dy })), { x: dx, y: dy });
    const clone = { ...translated, id: newFeatureId(kind), label: selected.label ? (selected.label + ' (bản sao)').slice(0, 120) : '' };
    if (kind === 'CHARGER') clone.endpointId = null;
    if (clone.type === 'ROOM') {
      clone.color = nextRoomColor(clone.points, document.features); clone.roomId = null; clone.endpointId = null; clone.endpointGroupId = null;
      delete clone.bindRoomFallback;
      if (isSosRoom(clone.roomType)) clone.roomType = 'GENERAL';
      clone.roomCode = nextRoomCode([...roomCatalog.current, ...document.features]); clone.roomName = clone.label; clone.roomPublicVisible = true;
    }
    change({ ...document, features: [...document.features, clone] }); setSelectedId(clone.id);
  };
  const removeSelected = async () => {
    if (!selected || busy || preview) return;
    if (selected.type === 'ROOM' && selected.roomId && !await confirmAction('Khi Áp dụng bản đồ, phòng này sẽ ngừng hoạt động nếu không còn dùng trên map khác; các điểm đến của phòng trên map này cũng ngừng sử dụng. Lịch sử được giữ lại. Bạn vẫn có thể hoàn tác trước khi áp dụng. Xóa phòng khỏi bản vẽ?')) return;
    change({ ...document, features: document.features.filter(feature => feature.id !== selected.id) }); setSelectedId('');
  };
  useEffect(() => {
    const svg = svgRef.current; if (!svg || !entry) return;
    const wheel = event => {
      if (!event.deltaY) return;
      event.preventDefault();
      const matrix = svg.getScreenCTM(); if (!matrix) return;
      const anchor = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      zoom(event.deltaY > 0 ? 1.15 : 1 / 1.15, anchor);
    };
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => svg.removeEventListener('wheel', wheel);
  }, [entry, loading, fitBounds]);
  useEffect(() => {
    const keydown = event => {
      if (!entry || !document || busy || entry.sourceChanged || event.target.closest?.('dialog')) return;
      const editing = event.target instanceof HTMLElement && (event.target.matches('input,select,textarea') || event.target.isContentEditable);
      const activatingControl = event.target instanceof HTMLElement && event.target.matches('button,summary,a');
      const modifier = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
      if (modifier && key === 's') { event.preventDefault(); if (!event.repeat) action('save'); return; }
      if (editing) return;
      if ((key === 'alt' || key === 'shift') && lastPointer.current) {
        const pointer = { ...lastPointer.current, altKey: event.altKey, shiftKey: event.shiftKey };
        pointerMove(pointer);
      }
      if (activatingControl && (event.code === 'Space' || event.code === 'Enter')) return;
      if (event.code === 'Space') { event.preventDefault(); setSpacePanning(true); return; }
      if (key === 'escape') {
        pointerCancel(); setTool('select');
        if (!points.length) setExpanded(false);
        return;
      }
      if (key === 'enter' && ['polygon', 'WALL'].includes(tool) && !preview) { event.preventDefault(); finish(); return; }
      if (modifier && key === 'z' && !preview) { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
      if (modifier && key === 'y' && !preview) { event.preventDefault(); redo(); return; }
      if ((key === 'delete' || key === 'backspace') && selectedId && !preview) { event.preventDefault(); removeSelected(); return; }
      const nextTool = toolShortcuts.get(key);
      if (!modifier && !event.altKey && !preview && nextTool) { event.preventDefault(); setTool(nextTool); setPoints([]); }
    };
    const keyup = event => {
      if (event.code === 'Space') setSpacePanning(false);
      if ((event.key === 'Alt' || event.key === 'Shift') && lastPointer.current) pointerMove({ ...lastPointer.current, altKey: event.altKey, shiftKey: event.shiftKey });
    };
    const blur = () => setSpacePanning(false);
    window.addEventListener('keydown', keydown); window.addEventListener('keyup', keyup); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', keydown); window.removeEventListener('keyup', keyup); window.removeEventListener('blur', blur); };
  }, [entry, document, busy, preview, history, future, selectedId, tool, points, snapEnabled, spacePanning]);
  if (!mapId) return <div className="mp-empty"><h3>Chọn bản đồ đã quét</h3><p>Mở một bản đồ trong thư viện để chỉnh giao diện bản đồ.</p><button className="ls-btn primary" onClick={onOpenLibrary}>Chọn bản đồ</button></div>;
  if (loading) return <p role="status">Đang tải bản đồ và bản vẽ…</p>;
  if (!entry || !document) return <div className="mp-empty" role="alert"><p>{error}</p><button className="ls-btn" onClick={discardReload}>Tải lại</button></div>;
  const locked = busy || entry.sourceChanged;
  return <MapPresentationWorkspace {...{
    entry, document, selected, selectedId, setSelectedId, tool, setTool, points, setPoints,
    busy, saving, dirty, locked, preview, setPreview, opacity, setOpacity, endpoints, rooms, imageUrl: displayImage.url, imageError,
    destinationGroups, groupsLoadFailed: targetCatalog.failed, retryGroups: () => refreshRoomGroups.current?.(),
    traceWalls, tracingWalls, hasScanImage: !!imageUrl,
    zones, zoneLoadFailed: zoneCatalog.failed, retryZones: () => setZoneRetry(n => n + 1),
    error, notice, removedRooms, history, future, undo, redo, action, discardReload, update, change,
    finish, zoom, view, setView, svgRef, pointerDown, pointerMove, pointerUp, featureDown, roomLabelKeyDown,
    pointerCancel, pointerLeave, expanded, setExpanded, spacePanning, showEndpoints, setShowEndpoints, duplicateSelected,
    rotation, rotate, beginRotation, endRotation, fitBounds, contentRef, showGrid, setShowGrid, autoRotation,
    snapEnabled, setSnapEnabled, drawingAssist, drawingPreview, removeSelected,
  }} />;
}
