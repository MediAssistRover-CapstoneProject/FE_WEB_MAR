import { useEffect, useRef, useState } from 'react';
import { getSession } from '../../../shared/session/session.js';
import { apiRequest } from '../../../shared/api/client.js';
import { toast } from '../../../shared/notifications/toast.js';
import { jobPath, post, readTracking, request, writeTracking } from '../../../features/robotOperations/api.js';
import { consumeSetupEvents } from '../../../features/robotOperations/robotSetupStream.js';
import { committedMapId, friendlyError, isOperator, jobLabels, movementBlock, terminalJobs } from '../../../features/robotOperations/model.js';
import { ErrorNotice, Field, JobStatus, Picker, useCatalog } from '../../../features/robotOperations/components/RobotOperationControls.jsx';
import { hasMapPose, mapPose, mappingHeartbeatPose } from '../../../features/robotOperations/mapPose.js';
import SavedMappingImage from './SavedMappingImage.jsx';
import MappingMapPanel from './MappingMapPanel.jsx';
import { autonomyBlock, MappingAutonomy, prepareMappingWorkflow } from '../../../features/robotOperations/mappingOperations.js';
import MappingRecoveryPanel from './MappingRecoveryPanel.jsx';
import RobotCamera from './RobotCamera.jsx';
import MapRobotMarker from '../../../features/maps/components/MapRobotMarker.jsx';
import './scanWorkspace.css';

function ScanIcon({ name = 'scan' }) {
  const paths = {
    scan: <><path d="M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m8 0h4a1 1 0 0 0 1-1v-4M7 12h10M12 7v10"/><circle cx="12" cy="12" r="3"/></>,
    robot: <><rect x="5" y="7" width="14" height="12" rx="4"/><path d="M12 3v4M2 11v4m20-4v4M9 15h6"/><path d="M9 11h.01M15 11h.01"/></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/></>,
    refresh: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 6a8 8 0 0 1 13 2M5 16a8 8 0 0 0 13 2"/></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.scan}</svg>;
}

function mappingSaveBlock(state, completedRunId) {
  if (completedRunId && state.session?.autonomy?.finished && state.session.autonomy.run_id === completedRunId) {
    return autonomyBlock(state, Date.now(), completedRunId);
  }
  return movementBlock({ ...state, manual: false });
}

function SnapshotImage({ jobId, mappingSession, kind, enabled }) {
  const sessionId = mappingSession?.mapping_session_id;
  const [frame, setFrame] = useState(null), [message, setMessage] = useState('Đang chờ ảnh từ Pi.');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (kind !== 'map' || !enabled) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [kind, enabled]);
  useEffect(() => {
    setFrame(null); setMessage('Đang chờ ảnh từ Pi.');
    if (!enabled || !jobId) return;
    const controller = new AbortController();
    let timer, reconnectTimer, objectUrl, frameRevision = -1, streamRevision = -1, streamFrameAt = 0;
    let lastPreview = null;
    const decode = encoded => Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const staging = new Set();
    const show = async (blob, captured, revision, preview) => {
      if (controller.signal.aborted) return;
      if (kind === 'map' && (!Number.isSafeInteger(revision) || revision <= frameRevision)) return;
      const url = URL.createObjectURL(blob);
      if (kind === 'map') {
        staging.add(url);
        const image = new Image();
        image.src = url;
        try { await image.decode(); }
        catch { URL.revokeObjectURL(url); return; }
        finally { staging.delete(url); }
        if (controller.signal.aborted || revision <= frameRevision
            || (preview && (image.naturalWidth !== preview.width || image.naturalHeight !== preview.height))) {
          URL.revokeObjectURL(url);
          return;
        }
      }
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = url;
      frameRevision = revision ?? frameRevision;
      const previousPreview = lastPreview;
      if (kind === 'map' && hasMapPose(preview)) lastPreview = preview;
      setFrame({ url: objectUrl, captured, revision, jobId, sessionId, preview, previousPreview });
      setMessage(`Nhận ảnh lúc ${new Date().toLocaleTimeString('vi-VN')}`);
    };
    const connect = async () => {
      try {
        streamRevision = -1;
        const response = await apiRequest(`${jobPath(jobId)}/mapping-stream`, {
          responseType: 'response', headers: { Accept: 'text/event-stream' }, signal: controller.signal,
        });
        await consumeSetupEvents(response, ({ preview, png_base64: png }) => {
          if (controller.signal.aborted || preview?.mapping_session_id !== sessionId || typeof png !== 'string') return;
          const revision = Number(preview.revision);
          if (!Number.isSafeInteger(revision) || revision <= streamRevision) return;
          void show(new Blob([decode(png)], { type: 'image/png' }), preview.captured_at, revision, preview);
          streamRevision = revision;
          streamFrameAt = Date.now();
        }, ['mapping-frame'], 8 * 1024 * 1024);
      } catch { /* PNG polling supplies a frame when the stream is unavailable. */ }
      if (!controller.signal.aborted) reconnectTimer = setTimeout(connect, 3000);
    };
    const poll = async () => {
      try {
        if (kind === 'map' && Date.now() - streamFrameAt < 4500) return;
        const response = await request(`${jobPath(jobId)}/${kind === 'map' ? 'mapping-preview.png' : 'camera-preview.jpg'}`, { responseType: 'response', signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 204) {
          if (kind !== 'map' || frameRevision < 0) setFrame(null);
          setMessage('Chưa có ảnh mới hoặc ảnh đã quá 10 giây.');
        }
        else {
          const blob = await response.blob();
          const revisionHeader = response.headers.get('X-Frame-Revision');
          const revision = revisionHeader === null ? null : Number(revisionHeader);
          const encoded = kind === 'map' && response.headers.get('X-Map-Metadata');
          let preview = null;
          if (encoded) {
            try {
              const metadata = JSON.parse(new TextDecoder().decode(decode(encoded)));
              if (metadata.mapping_session_id !== sessionId) return;
              if (Number(metadata.revision) === revision) preview = metadata;
            } catch { /* Show the image without a position marker if metadata cannot be read. */ }
          }
          await show(blob, response.headers.get('X-Captured-At'), revision, preview);
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (kind !== 'map' || [401, 403].includes(error.status)) { setFrame(null); frameRevision = -1; lastPreview = null; }
        setMessage('Không tải được ảnh. Kiểm tra kết nối hoặc phiên quét.');
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, kind === 'map' ? 1250 : 2000);
      }
    };
    if (kind === 'map') { void connect(); timer = setTimeout(poll, 1800); }
    else void poll();
    return () => {
      controller.abort(); clearTimeout(timer); clearTimeout(reconnectTimer);
      for (const url of staging) URL.revokeObjectURL(url);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [jobId, sessionId, kind, enabled]);
  const position = kind === 'map' && frame?.jobId === jobId && frame.sessionId === sessionId
    ? mapPose({ ...mappingSession, preview: frame.preview ?? mappingSession?.preview },
      frame.revision, now, frame.previousPreview, mappingSession?.lastHeartbeatPose)
    : null;
  return <><div className={'ro-preview ' + (kind === 'map' ? 'map' : '')}>{frame ? <div className="ro-map-frame"><img src={frame.url} alt={kind === 'map' ? 'Bản đồ đang quét từ robot' : 'Ảnh camera robot qua MQTT'} />{position?.x !== undefined && <svg className="ro-pose-overlay" viewBox={`0 0 ${position.width} ${position.height}`} role="img" aria-label="Vị trí và hướng robot trên bản đồ"><g opacity={position.live ? 1 : 0.65} style={position.live ? undefined : { filter: 'grayscale(1)' }} transform={`translate(${position.x} ${position.y}) rotate(${position.angle})`}><MapRobotMarker length={position.radius * 2.8} /></g></svg>}</div> : <div className="ro-preview-empty"><ScanIcon /><strong>{kind === 'map' ? 'Không gian quét của bạn' : 'Camera robot'}</strong><p>{enabled ? message : 'Chọn robot và tạo phiên quét để bắt đầu.'}</p>{kind === 'map' && <span>Bản đồ sẽ xuất hiện khi robot gửi dữ liệu LiDAR.</span>}</div>}</div>{kind === 'map' && <div className="ro-pose-status"><strong>● Robot</strong><span>{position?.message || 'Chờ bản đồ và tọa độ từ robot.'}</span><small>Thân xe trắng: vị trí · Đèn xanh: hướng phía trước</small></div>}<small>{frame?.captured ? `Ảnh chụp lúc ${new Date(frame.captured).toLocaleString('vi-VN')}` : message}</small></>;
}


export default function LiveMapping({ onMapSaved, embedded = false }) {
  const operator = isOperator(getSession());
  const { catalog, loading, error: catalogError, reload } = useCatalog('MAPPING', operator);
  const [tracking, setTracking] = useState(() => readTracking('mapping'));
  const [robotId, setRobotId] = useState(() => readTracking('mapping')?.robotId || '');
  const [floorId, setFloorId] = useState(() => readTracking('mapping')?.floorId || ''), [workflowId, setWorkflowId] = useState(() => readTracking('mapping')?.workflowId || ''), [mapName, setMapName] = useState(() => readTracking('mapping')?.mapName || '');
  const [detail, setDetail] = useState(null), [session, setSession] = useState(null), [snapshot, setSnapshot] = useState(null);
  const [previewSession, setPreviewSession] = useState(null);
  const [checkedAt, setCheckedAt] = useState(0), [error, setError] = useState(null), [busy, setBusy] = useState(false);
  const [saveUnconfirmed, setSaveUnconfirmed] = useState(false);
  const [saving, setSaving] = useState(() => Boolean(readTracking('mapping')?.saving));
  const [recent, setRecent] = useState([]), [recentError, setRecentError] = useState(null);
  const [revision, setRevision] = useState(0), [uncertain, setUncertain] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [autoSeconds, setAutoSeconds] = useState('180'), [autoReturn, setAutoReturn] = useState(false), [autoSave, setAutoSave] = useState(false), [autoMessage, setAutoMessage] = useState('Chờ phiên quét và cấu hình tự quét từ Pi.');
  const [preparing, setPreparing] = useState(false);
  const current = useRef({}), mounted = useRef(true), writeLock = useRef(false), controlSequence = useRef(0), controlSessionId = useRef(crypto.randomUUID());
  const autonomy = useRef(null), autoSavePending = useRef(null), saveAction = useRef(null);
  const jobId = tracking?.jobId || '';
  current.current = { operator, detail, session, snapshot, checkedAt, saving, jobId };
  if (!autonomy.current) autonomy.current = new MappingAutonomy({
    allowed: (scope, ownedRunId) => {
      const state = current.current;
      if (!isOperator(getSession()) || scope.jobId !== state.jobId || scope.sessionId !== state.session?.mapping_session_id) return 'Phiên hoặc quyền điều khiển đã thay đổi.';
      return autonomyBlock(state, Date.now(), ownedRunId);
    },
    send: (options, scope) => {
      if (!isOperator(getSession())) return Promise.reject(Error('Cần đăng nhập ADMIN thật.'));
      return post(`${jobPath(scope.jobId)}/mapping-autonomy`, { mappingSessionId: scope.sessionId, autonomy: options, controlSessionId: controlSessionId.current, controlSequence: ++controlSequence.current, requestedAt: new Date().toISOString() }, { timeoutMs: 1200, retry: false, keepalive: options.action === 'STOP' });
    },
    onState: message => { if (mounted.current) setAutoMessage(message); },
    onFinish: (scope, report) => { autoSavePending.current = { ...scope, runId: report.run_id }; },
  });
  useEffect(() => {
    mounted.current = true;
    const leave = () => {
      autoSavePending.current = null;
      if (autonomy.current.active) void autonomy.current.stop('Trang đã ẩn; đã ngừng gia hạn tự quét.').catch(() => {});
    };
    const hidden = () => { if (document.hidden) leave(); };
    window.addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      leave();
      mounted.current = false;
      window.removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, []);
  useEffect(() => {
    if (!operator || !robotId) return;
    const controller = new AbortController();
    setRecentError(null); setRecent([]);
    request(`/api/v1/jobs?robotId=${encodeURIComponent(robotId)}&size=100`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setRecent((data.content || []).filter(j => j.inputJson?.floor_id && j.inputJson?.map_name));
    }).catch(e => { if (!controller.signal.aborted) setRecentError(e); });
    return () => controller.abort();
  }, [operator, robotId, revision, jobId]);
  useEffect(() => {
    if (!operator || robotId || !catalog.robots.length) return;
    if (catalog.robots.length === 1) { setRobotId(catalog.robots[0].robotId); return; }
    const controller = new AbortController();
    request('/api/v1/jobs?status=RUNNING&size=100', { signal: controller.signal }).then(response => {
      const running = (response?.content || []).filter(job => job.inputJson?.floor_id && job.inputJson?.map_name
        && catalog.robots.some(value => value.robotId === job.robotId));
      if (!controller.signal.aborted && running.length === 1) setRobotId(selected => selected || running[0].robotId);
    }).catch(() => { /* If discovery is unavailable, the operator can select the robot. */ });
    return () => controller.abort();
  }, [operator, robotId, catalog.robots]);
  useEffect(() => {
    setDetail(null); setSession(null); setSnapshot(null); setCheckedAt(0);
    if (!operator || !robotId || !jobId) setPreviewSession(null);
    if (!operator || !robotId) return;
    const controller = new AbortController(); let timer;
    const poll = async () => {
      try {
        const [snap, info] = await Promise.all([
          request(`/api/v1/robots/${encodeURIComponent(robotId)}/snapshot`, { signal: controller.signal }),
          jobId ? request(jobPath(jobId), { signal: controller.signal }) : null,
        ]);
        let state = null;
        const candidateId = snap?.activeJobId;
        if (candidateId && candidateId !== jobId && (!info || terminalJobs.has(info.job.status))) {
          const active = await request(jobPath(candidateId), { signal: controller.signal }).catch(e => {
            if (e.status !== 404) throw e;
            return null;
          });
          const job = active?.job;
          if (!controller.signal.aborted && current.current.jobId === jobId && job?.jobId === candidateId && job.robotId === robotId && job.inputJson?.floor_id && job.inputJson?.map_name) {
            track({ jobId: candidateId, robotId, floorId: job.inputJson.floor_id, workflowId: job.workflowId, mapName: job.inputJson.map_name });
            return;
          }
        }
        if (jobId) {
          try { state = await request(`${jobPath(jobId)}/mapping-session?includePreview=false`, { signal: controller.signal }); }
          catch (e) { if (e.status !== 404) throw e; }
        }
        if (controller.signal.aborted) return;
        setPreviewSession(previous => state ? {
          ...state,
          lastHeartbeatPose: mappingHeartbeatPose(state)
            ?? (previous?.mapping_session_id === state.mapping_session_id ? previous.lastHeartbeatPose : null),
        } : null);
        const next = { ...current.current, detail: info, session: state, snapshot: snap, checkedAt: Date.now() };
        if (info && terminalJobs.has(info.job.status) && !state?.potentially_open) {
          if (next.saving) {
            if (committedMapId(info)) toast.success('Đã lưu bản đồ.');
            else if (info.job.status === 'SUCCEEDED') toast.warning('Chưa xác nhận được bản đồ đã lưu', 'Kiểm tra mã bản đồ trong chi tiết nhiệm vụ.');
            else toast.error('Nhiệm vụ lưu bản đồ chưa hoàn tất', jobLabels[info.job.status]);
          }
          next.saving = false; setSaving(false);
          writeTracking('mapping', { ...readTracking('mapping'), jobId, robotId, saving: false });
        }
        current.current = next;
        setSnapshot(snap); setDetail(info); setSession(state); setCheckedAt(next.checkedAt); setError(null);
        autonomy.current.observe(state?.autonomy, { jobId, sessionId: state?.mapping_session_id });
        if (autonomy.current.active && autonomyBlock(next, Date.now(), autonomy.current.run?.runId)) void autonomy.current.stop('Trạng thái tự quét không còn hợp lệ; đã ngừng gia hạn.').catch(() => {});
        const queued = autoSavePending.current;
        if (queued && (queued.jobId !== jobId || queued.sessionId !== state?.mapping_session_id || queued.runId !== state?.autonomy?.run_id || !state?.autonomy?.finished || terminalJobs.has(info?.job.status))) autoSavePending.current = null;
        else if (queued && !mappingSaveBlock(next, queued.runId) && !writeLock.current) {
          autoSavePending.current = null;
          void saveAction.current?.(false, queued.runId);
        }
        const commandId = autonomy.current.receiptCommandId();
        if (commandId && state?.potentially_open) {
          const generation = autonomy.current.generation;
          try {
            const ack = await request(`${jobPath(jobId)}/mapping-control?commandId=${encodeURIComponent(commandId)}`, { signal: controller.signal, timeoutMs: 1200 });
            if (!controller.signal.aborted && ack?.commandId === commandId) autonomy.current.observeReceipt(ack);
          } catch (e) {
            if (autonomy.current.active && autonomy.current.generation === generation) throw e;
          }
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        current.current.checkedAt = 0; setCheckedAt(0); setSnapshot(null); setError(e);
        if ([401, 403].includes(e.status)) setPreviewSession(null);
        if (autonomy.current.active) void autonomy.current.stop('Mất kết nối theo dõi; đã ngừng gia hạn tự quét.').catch(() => {});
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 1000);
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [operator, robotId, jobId, revision]);

  const track = value => {
    autoSavePending.current = null;
    if (autonomy.current.active) void autonomy.current.stop('Đã đổi nhiệm vụ; đã ngừng gia hạn tự quét.').catch(() => {});
    if (value?.jobId && value.jobId === tracking?.jobId) value = { ...tracking, ...value };
    current.current.checkedAt = 0;
    setCheckedAt(0); setDetail(null); setSession(null); setPreviewSession(null); setSaving(Boolean(value?.saving));
    if (value?.floorId) setFloorId(value.floorId);
    if (value?.workflowId) setWorkflowId(value.workflowId);
    if (value?.mapName) setMapName(value.mapName);
    setSaveUnconfirmed(false);
    setTracking(value); writeTracking('mapping', value); setUncertain(false);
    if(value?.jobId)setSetupOpen(false);
  };
  const activeJob = jobId && (!detail || !terminalJobs.has(detail.job.status) || session?.potentially_open);
  const autoReport = session?.autonomy, autoOwned = autonomy.current.active || !!autoReport?.control_selected;
  const maxAutoSeconds = Math.min(600, Number(autoReport?.profile_max_duration_sec) || 600);
  useEffect(() => {
    setAutoSeconds(value => Number(value) > maxAutoSeconds ? String(maxAutoSeconds) : value);
  }, [maxAutoSeconds]);
  useEffect(() => {
    if (autoReport?.exploration_mode === 'frontier') setAutoReturn(false);
  }, [autoReport?.exploration_mode]);
  const saveBlock = autoOwned ? 'Dừng tự quét trước khi lưu bản đồ.' : movementBlock({ ...current.current, manual: false });
  const ready = snapshot?.mqttConnected && snapshot?.heartbeatFresh && snapshot?.dispatchReady;
  const setupSummary=[catalog.robots.find(r=>r.robotId===robotId)?.robotName,catalog.floors.find(f=>f.floorId===floorId)?.floorName,mapName.trim()].filter(Boolean).join(' · ') || 'Chọn robot, tầng và tên bản đồ để bắt đầu';
  const create = async e => {
    e.preventDefault();
    if (writeLock.current || !operator || activeJob || !ready || uncertain) return;
    writeLock.current = true; setBusy(true);
    try {
      const result = await post('/api/v1/mapping-jobs', { workflowId, robotId, floorId, mapName: mapName.trim() }, { retry: false });
      if (!result?.jobId) throw Error('Máy chủ chưa trả mã nhiệm vụ quét.');
      track({ jobId: result.jobId, robotId, floorId, workflowId, mapName: mapName.trim() });
      toast.success('Đã tạo nhiệm vụ quét.', 'Theo dõi phiên để xem robot bắt đầu quét.');
    } catch (e) {
      if (!e.status || e.name === 'TimeoutError' || e.status >= 500) {
        setUncertain(true); toast.warning('Chưa xác nhận tạo nhiệm vụ quét', friendlyError(e));
      } else toast.error('Không tạo được nhiệm vụ quét', e.message || friendlyError(e));
      setRevision(v => v + 1);
    }
    finally { writeLock.current = false; setBusy(false); }
  };
  const sendZeroVelocity = (id, sessionId) => post(`${jobPath(id)}/mapping-control`, {
    mappingSessionId: sessionId, linearX: 0, angularZ: 0, durationMs: 900,
    controlSessionId: controlSessionId.current, controlSequence: ++controlSequence.current,
    requestedAt: new Date().toISOString(),
  }, { timeoutMs: 15000, retry: false, keepalive: true });
  const save = async (retrySave = false, finishedRunId = null) => {
    const state = current.current;
    const sessionId = state.session?.mapping_session_id;
    if (!isOperator(getSession()) || !state.jobId || !sessionId || writeLock.current || autonomy.current.active) return;
    const priorEvent = tracking?.jobId === state.jobId && tracking.saveEvent?.correlationKey === sessionId ? tracking.saveEvent : null;
    const completedRun = finishedRunId || (retrySave && priorEvent ? tracking.saveRunId : null);
    const eligibility = { ...state, saving: retrySave ? false : state.saving };
    if (mappingSaveBlock(eligibility, completedRun)) return;
    writeLock.current = true; setBusy(true); setSaveUnconfirmed(false); setSaving(true); state.saving = true;
    const event = priorEvent || { eventId: crypto.randomUUID(), eventType: 'MAPPING_SAVE_REQUESTED', correlationKey: sessionId, occurredAt: new Date().toISOString(), data: {} };
    const next = { ...tracking, saving: true, saveEvent: event, saveRunId: completedRun }; setTracking(next); writeTracking('mapping', next);
    try {
      // SAVE_MAPPING verifies the physical stop on Pi. A delayed receipt for
      // the transient stop must not suppress the durable save request.
      void sendZeroVelocity(state.jobId, sessionId).catch(() => {});
      // An explicit retry reuses the entire event, including occurredAt, as BE
      // checks payload equality before accepting a duplicate eventId.
      await post(`${jobPath(state.jobId)}/events`, event, { timeoutMs: 30000, retry: false });
    } catch (e) {
      setSaveUnconfirmed(true);
      toast.warning('Chưa xác nhận yêu cầu lưu bản đồ', friendlyError(e));
      // Keep controls locked until the server outcome is known.
    }
    finally { writeLock.current = false; if (mounted.current) { setBusy(false); setRevision(v => v + 1); } }
  };
  saveAction.current = save;
  const prepare = async () => {
    if (writeLock.current || activeJob || !operator) return;
    writeLock.current = true; setBusy(true); setPreparing(true);
    try {
      const response = await fetch('/robot-console/mapping-workflow.json');
      if (!response.ok) throw Error('Không tải được mẫu quy trình quét.');
      const id = await prepareMappingWorkflow({ request, post, definition: await response.json() });
      setWorkflowId(id); reload(); toast.success('Quy trình quét và lưu bản đồ đã sẵn sàng.');
    } catch (e) { toast.error('Chưa hoàn tất chuẩn bị quy trình', e.message || friendlyError(e)); }
    finally { writeLock.current = false; if (mounted.current) { setBusy(false); setPreparing(false); } }
  };
  const startAutonomy = () => {
    if (busy || writeLock.current || autoOwned) return;
    autoSavePending.current = null;
    try {
      const seconds = Number(autoSeconds);
      if (seconds > maxAutoSeconds) throw Error(`Cấu hình Pi chỉ cho tự quét tối đa ${maxAutoSeconds} giây.`);
      autonomy.current.start({ jobId, sessionId: session?.mapping_session_id }, seconds, session?.autonomy?.exploration_mode === 'frontier' ? false : autoReturn, autoSave);
    } catch (e) { toast.error('Không bắt đầu được tự quét', e.message); }
  };
  const stopAutonomy = async () => {
    const sessionId = session?.mapping_session_id;
    if (!jobId || !sessionId || writeLock.current || !isOperator(getSession())) return;
    writeLock.current = true; setBusy(true);
    autoSavePending.current = null;
    try {
      try {
        if (autonomy.current.active) await autonomy.current.stop();
        else if (autoReport?.control_selected && autoReport.run_id) {
          await autonomy.current.send({ action: 'STOP', runId: autoReport.run_id, maxDurationSec: 10, stopOnReturn: false, saveOnComplete: false }, { jobId, sessionId });
        }
      } finally {
        await sendZeroVelocity(jobId, sessionId);
      }
      if (mounted.current) {
        setAutoMessage('Đang chờ trạng thái dừng từ Pi.');
        toast.info('Đã gửi yêu cầu dừng tự quét.');
      }
    } catch (e) {
      if (mounted.current) {
        setAutoMessage('Chưa xác nhận Pi dừng: ' + e.message);
        toast.warning('Chưa xác nhận Pi dừng', e.message);
      }
    }
    finally { writeLock.current = false; if (mounted.current) setBusy(false); }
  };
  const mapId = committedMapId(detail);
  const mapTitle = 'Bản đồ vật cản LiDAR' + (mapId ? ' · đã lưu' : terminalJobs.has(detail?.job.status) ? ' · phiên đã kết thúc' : session?.state === 'MAPPING' ? ' · đang quét' : jobId ? ' · đang chờ phiên quét' : '');
  const savedMapAction = detail?.job.status === 'SUCCEEDED' && mapId && onMapSaved ? <section className="ro-card ro-saved-map-action" role="status">
    <span className="ro-badge">Đã lưu map thành công</span>
    <h3>Sẵn sàng cấu hình bản đồ</h3>
    <p>Dùng map vừa quét để vẽ vùng hoạt động, sau đó đặt các điểm đích cho robot.</p>
    <button className="primary" onClick={() => onMapSaved(mapId)}>Vẽ Zone trên map này →</button>
  </section> : null;
  const autoBlock = autonomyBlock(current.current, Date.now(), autonomy.current.active ? autonomy.current.run.runId : null);
  const autonomyPanel = <section className="ro-card ro-autonomy-card" aria-label="Tự động quét bản đồ"><div className="ro-section-heading"><div className="ro-panel-title"><span className="ro-panel-icon"><ScanIcon /></span><div><span className="ro-eyebrow">CHẾ ĐỘ TỰ ĐỘNG</span><h3>Tự động quét bản đồ</h3></div></div><span className="ro-badge">{autoReport?.exploration_mode === 'frontier' ? 'Tìm vùng chưa quét' : 'Tránh vật cản'}</span></div>
    <p>Pi tự tìm đường theo cấu hình và LiDAR. Hết thời gian không có nghĩa đã quét hết bản đồ.</p>
    <Field label="Giới hạn tự quét (giây)"><input type="number" min="10" max={maxAutoSeconds} step="1" value={autoSeconds} disabled={autoOwned || busy} onChange={e => setAutoSeconds(e.target.value)} /></Field>
    <label className="ro-check"><input type="checkbox" checked={autoReport?.exploration_mode === 'frontier' ? false : autoReturn} disabled={autoOwned || busy || autoReport?.exploration_mode === 'frontier'} onChange={e => setAutoReturn(e.target.checked)} />Dừng khi quay về gần điểm đầu sau khi đã đi đủ quãng đường</label>
    <label className="ro-check"><input type="checkbox" checked={autoSave} disabled={autoOwned || busy} onChange={e => setAutoSave(e.target.checked)} />Lưu và kết thúc khi hoàn tất, hết thời gian hoặc quay về điểm đầu</label>
    <div className="ro-actions"><button type="button" className="primary" disabled={!!autoBlock || autoOwned || busy} onClick={startAutonomy}>Bắt đầu tự quét</button><button type="button" disabled={!session?.potentially_open || busy} onClick={() => void stopAutonomy()}>Dừng tự quét</button></div>
    {autoBlock && <p className="ro-help">{autoBlock}</p>}<p role="status">{autoMessage}</p>
    {autoReport && <div className="ro-auto-report"><span>Trạng thái <strong>{({ IDLE: 'Chờ', RUNNING: 'Đang chạy', STOPPED: 'Đã dừng', COMPLETED: 'Hoàn tất', FAILED: 'Lỗi' })[autoReport.state] || autoReport.state || 'Đang cập nhật'}</strong></span><span>Thời gian <strong>{Number.isFinite(autoReport.elapsed_sec) ? Math.round(autoReport.elapsed_sec) + ' giây' : '—'}</strong></span><span>Quãng đường <strong>{Number.isFinite(autoReport.travel_m) ? autoReport.travel_m.toFixed(2) + ' m' : '—'}</strong></span><span>Độ phủ <strong>{autoReport.coverage_complete ? 'Đã xác nhận vùng tiếp cận được' : 'Chưa xác nhận hoàn tất'}</strong></span></div>}
    {autoReport?.control_selected && !autonomy.current.active && <p className="ro-help">Pi vẫn giữ quyền tự quét. Bấm Dừng tự quét và chờ phản hồi trước khi lưu bản đồ.</p>}
    {autoReport && <details className="ro-details"><summary>Thông tin tự quét từ Pi</summary><pre>{JSON.stringify({ observedAt: session.motionObservedAt, ...autoReport }, null, 2)}</pre></details>}
  </section>;
  const savePanel = <section className="ro-card ro-save-card" aria-label="Lưu bản đồ">
    <h3>Lưu bản đồ</h3>
    <div className="ro-actions">
      <button type="button" className="primary" disabled={!!saveBlock || busy} onClick={() => save()}>Lưu bản đồ và kết thúc</button>
      {saving && tracking?.saveEvent && <button type="button" disabled={busy || autonomy.current.active || !!mappingSaveBlock({ ...current.current, saving: false }, tracking.saveRunId)} onClick={() => save(true)}>Gửi lại yêu cầu lưu đã tạo</button>}
    </div>
    {activeJob && !saving && saveBlock && <p className="ro-help">{saveBlock}</p>}
    {saving && <p className="ro-muted" role="status">{saveUnconfirmed
      ? 'Chưa xác nhận được yêu cầu lưu. Có thể gửi lại cùng yêu cầu khi phiên vẫn đang quét.'
      : 'Đang chờ máy chủ xác nhận lưu bản đồ.'}</p>}
  </section>;
  return <section className={'ro-workspace' + (embedded ? ' ro-embedded' : '')} aria-label="Quét bằng robot thật">
    {!embedded && <header className="ro-card ro-hero"><div><span className="ro-badge">Robot thật · Dữ liệu máy chủ</span><h2>Quét bản đồ</h2><p>Chọn robot và theo dõi camera, bản đồ trong phiên quét.</p></div></header>}
    {!operator ? <p className="ro-help">Chỉ quản trị viên đăng nhập thật được tạo phiên quét.</p> : <>
      <ErrorNotice error={catalogError} />
      <details className="ro-card ro-setup" open={setupOpen} onToggle={event=>setSetupOpen(event.currentTarget.open)}>
        <summary className="ro-setup-summary"><span className="ro-panel-icon"><ScanIcon /></span><span className="ro-setup-copy"><strong>Thiết lập phiên quét</strong><small title={setupSummary}>{setupSummary}</small></span><span className="ro-setup-toggle"><span>{setupOpen?'Ẩn chi tiết':'Hiện chi tiết'}</span><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round"/></svg></span></summary>
        <div className="ro-setup-content"><p className="ro-setup-intro">Thiết lập thông tin phiên quét. Camera và bản đồ LiDAR cập nhật bên dưới.</p>{loading && <p role="status">Đang tải robot, tầng và quy trình…</p>}
        <form onSubmit={create}><fieldset disabled={busy || loading || Boolean(activeJob)}><div className="ro-fields">
          <Picker label="Robot" value={robotId} onChange={id => { track(null); setRobotId(id); }} items={catalog.robots} idKey="robotId" nameKey="robotName" empty="Chưa có robot trên máy chủ" />
          <Picker label="Tầng" value={floorId} onChange={setFloorId} items={catalog.floors} idKey="floorId" nameKey="floorName" empty="Chưa có tầng đang hoạt động" />
          <Field label="Tên bản đồ"><input required maxLength={160} value={mapName} onChange={e => setMapName(e.target.value)} /></Field>
          <Picker label="Quy trình quét đã phát hành" value={workflowId} onChange={setWorkflowId} items={catalog.workflows} idKey="workflowId" nameKey="workflowName" empty="Chưa có quy trình quét phù hợp" />
        </div></fieldset><div className="ro-actions"><button type="submit" className="primary" disabled={busy || loading || !!activeJob || !ready || snapshot?.robot?.status !== 'IDLE' || !robotId || !floorId || !workflowId || !mapName.trim() || uncertain}>Tạo nhiệm vụ quét</button>{robotId && <small>{ready ? (snapshot.robot?.status === 'IDLE' ? 'Robot sẵn sàng' : 'Robot đang có công việc hoặc chưa rảnh') : 'Chưa có Pi sẵn sàng kết nối'}</small>}</div></form>
        {!loading && (!catalog.robots.length || !catalog.floors.length || !catalog.workflows.length) && <p className="ro-help">Cần robot đã đăng ký, tầng đang hoạt động và quy trình quét đã phát hành. Kiểm tra mục Trạng thái robot, Danh mục bệnh viện và Quản lý quy trình.</p>}
        <div className="ro-actions"><button type="button" disabled={busy || !!activeJob} onClick={prepare}>{preparing ? 'Đang chuẩn bị quy trình quét…' : 'Chuẩn bị quy trình quét và lưu'}</button></div>
        {uncertain && <p className="ro-error">Chưa xác nhận được việc tạo nhiệm vụ. Tải lại danh sách bên dưới và chọn nhiệm vụ đã tạo; không gửi lặp lại.</p>}
        <details className="ro-details"><summary>Tiếp tục phiên quét trước</summary><div className="ro-actions"><Field label="Tiếp tục theo dõi phiên quét"><select value={jobId} disabled={busy || autoOwned} onChange={e => { const value = recent.find(j => j.jobId === e.target.value); if (value) track({ jobId: value.jobId, robotId, floorId: value.inputJson.floor_id, mapName: value.inputJson.map_name, workflowId: value.workflowId }); }}><option value="">Chọn phiên quét gần đây</option>{jobId && !recent.some(j => j.jobId === jobId) && <option value={jobId}>Phiên đang theo dõi</option>}{recent.map(j => <option key={j.jobId} value={j.jobId}>{j.inputJson.map_name} · {new Date(j.queuedAt).toLocaleString('vi-VN')}</option>)}</select></Field></div><ErrorNotice error={recentError} /></details>
        </div>
       </details>
      <ErrorNotice error={error} />
      <div className="ro-session-bar">
        <div className="ro-session-meta"><span><ScanIcon name="robot" /><strong>{catalog.robots.find(r => r.robotId === robotId)?.robotName || 'Chưa chọn robot'}</strong></span><span><ScanIcon name="layers" />{catalog.floors.find(f => f.floorId === floorId)?.floorName || 'Chưa chọn tầng'}</span><span className={'ro-connection ' + (ready && !error ? 'is-ready' : '')}><i />{ready && !error ? 'Robot đã kết nối' : robotId ? 'Chờ kết nối robot' : 'Chưa có kết nối'}</span></div>
        <div className="ro-actions ro-session-actions"><button disabled={busy || autonomy.current.active} onClick={() => { reload(); setRevision(v => v + 1); }}><ScanIcon name="refresh" />Tải lại trạng thái</button>{jobId && !activeJob && <button disabled={busy} onClick={() => {track(null);setSetupOpen(true);}}>Thiết lập phiên mới</button>}</div>
      </div>
      <div className="ro-columns">
        <div className="ro-stack ro-map-column">
          <MappingMapPanel title={mapTitle} subtitle={mapName.trim() || 'Không gian quét'} stateLabel={saving ? 'Đang lưu và kết thúc' : detail?.job ? jobLabels[detail.job.status] || 'Đang cập nhật' : 'Chưa bắt đầu'}>
            {mapId ? <SavedMappingImage key={mapId} mapId={mapId} /> : detail?.job.status === 'SUCCEEDED' ? <p className="ro-help">Nhiệm vụ đã kết thúc nhưng chưa có mã bản đồ đăng ký. Kiểm tra bước COMMIT_MAP_ARTIFACT.</p> : <SnapshotImage jobId={jobId} mappingSession={previewSession} kind="map" enabled={!!previewSession?.potentially_open} />}
            <p className="ro-muted">Bản đồ LiDAR từ robot · Phóng to để kiểm tra chi tiết không gian quét.</p>
          </MappingMapPanel>
          {jobId && <JobStatus detail={detail} session={session} saving={saving} collapsible />}
          <MappingRecoveryPanel jobId={jobId} required={detail?.job.status === 'RECOVERY_REQUIRED'} busy={busy} stop={async () => { if (autonomy.current.active) await autonomy.current.stop(); }} onRecovered={() => { autoSavePending.current = null; setSaving(false); setRevision(v => v + 1); }} />
          {autonomyPanel}
        </div>
        <aside className="ro-stack ro-control-column">
          <RobotCamera key={robotId} robotId={robotId} variant="mapping" fallback={<SnapshotImage jobId={jobId} kind="camera" enabled={detail?.job?.robotId === robotId && !!session && !!checkedAt && !error} />} />
          {savedMapAction || savePanel}
        </aside>
      </div>
    </>}
  </section>;
}
