import { useEffect, useRef, useState } from 'react';
import { createPatrolJob, patrolApi, patrolDispatchApi } from '../../../features/patrol/patrolApi.js';
import { fillPatrolDraftMap, preferredPatrolMap } from '../../../features/patrol/patrolMapSelection.js';
import { toast } from '../../../shared/notifications/toast.js';
import { isPatrolPriority, patrolTemplateReadiness, patrolTemplateErrors, patrolTemplateInputs } from '../../../features/patrol/patrolModel.js';
import { resumeDispatch } from '../../../features/workflows/dispatchModel.js';
import { Button, Modal } from '../../../shared/ui/WorkspaceControls.jsx';
import PatrolCheckpointEditor from './PatrolCheckpointEditor.jsx';
import { confirmPatrolMapChange, newPatrolPoint, PatrolMapField, PatrolMotionFields, resizePatrolPoints } from './PatrolItineraryFields.jsx';
import PatrolRunFields from './PatrolRunFields.jsx';
import './patrolComposer.css';

const patrolTimeZone = 'Asia/Ho_Chi_Minh';
const minuteMs = 60_000;
const vietnamClock = instant => new Date(instant + 7 * 3600000).toISOString().slice(0, 16);
const vietnamInstant = clock => Date.parse(`${clock}+07:00`);
const defaultScheduleEnd = start => Number.isFinite(start) ? vietnamClock(start + 15 * minuteMs) : '';
export function readPatrolRun(key) {
  try { const value = JSON.parse(sessionStorage.getItem(key)); return value?.draft && value.workflowId && value.body && value.key ? value : null; } catch { return null; }
}

export default function CreatePatrolRoute({
  catalog, preferredMapId, mapChosen, fixedRoute, savedRoute, templateId, initialCount, initialTiming = 'NOW', initialRobotId = '',
  onClose, onCreated, storageKey = 'mediassist.patrol.template-run.v1',
}) {
  const [attempt, setAttempt] = useState(() => readPatrolRun(storageKey));
  const [sourceRoute] = useState(() => {
    if (!attempt) return savedRoute;
    if (!attempt.routeId) return null;
    return { routeId: attempt.routeId, name: attempt.workflowName, workflowId: attempt.workflowId, inputs: attempt.body.inputs ?? attempt.body.inputTemplateJson };
  });
  const [latestTemplates, setLatestTemplates] = useState(null);
  const templates = latestTemplates ?? catalog.templates ?? [];
  const [draft, setDraft] = useState(() => {
    const inputs = sourceRoute?.inputs;
    const count = inputs?.checkpoints?.length ?? initialCount ?? templates.find(item => templateId && item.workflowId === templateId)?.checkpointCount
      ?? templates.find(item => item.available && item.workflowId)?.checkpointCount ?? templates[0]?.checkpointCount ?? 0;
    const previous = attempt?.draft;
    const defaultRobot = catalog.robots.find(robot => initialRobotId ? robot.robotId === initialRobotId : robot.robotCode?.trim().toLowerCase() === 'mar-v1');
    const preferred = preferredPatrolMap(catalog.maps, { selectedId: preferredMapId, robotMapId: defaultRobot?.currentMapId });
    const startsAt = vietnamClock(attempt?.body?.startsAt ? Date.parse(attempt.body.startsAt) : Date.now() + 3600000);
    return {
      mapId: inputs?.map_id || fixedRoute?.mapId || preferred?.mapId || '',
      checkpointCount: count, checkpoints: inputs?.checkpoints?.map(newPatrolPoint) ?? resizePatrolPoints([], count),
      repeatCount: inputs?.patrol_repeat_count ?? 1, maxSpeedMps: inputs?.max_speed_mps ?? .25, timing: fixedRoute ? 'ONCE' : initialTiming,
      intervalSec: 3600, cronExpression: '0 0 8 * * *',
      scheduleName: sourceRoute?.name || '', misfirePolicy: 'FIRE_ONCE', ...previous,
      robotId: previous?.robotId ?? attempt?.body?.robotId ?? (initialRobotId || defaultRobot?.robotId || ''),
      startsAt,
      endsAt: attempt
        ? (attempt.body.endsAt ? vietnamClock(Date.parse(attempt.body.endsAt)) : previous.endsAt ?? '')
        : defaultScheduleEnd(vietnamInstant(startsAt)),
      priority: previous?.priority ?? attempt?.body?.priority ?? 5,
      activateAfterSave: previous ? previous.activateAfterSave ?? true : false,
    };
  });
  const [errors, setErrors] = useState([]), [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState(null), [snapshotError, setSnapshotError] = useState(''), [now, setNow] = useState(Date.now);
  const [preparationUncertain, setPreparationUncertain] = useState(false);
  const lock = useRef(false), pending = useRef(attempt);
  const manualMap = useRef(!!mapChosen);
  const save = value => {
    if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
    else sessionStorage.removeItem(storageKey);
    pending.current = value;
    setAttempt(value);
  };
  const frozen = busy || !!attempt;
  const change = patch => {
    setDraft(previous => ({ ...previous, ...patch }));
    setErrors([]);
  };
  const slot = templates.find(item => item.checkpointCount === draft.checkpointCount);
  const selectedId = slot ? (slot.available && slot.workflowId) : templateId;
  const workflowId = attempt?.workflowId || sourceRoute?.workflowId || fixedRoute?.workflow.workflowId || selectedId;
  const workflowName = sourceRoute?.name || fixedRoute?.workflow.workflowName || `Tuần tra ${draft.checkpointCount} điểm`;
  const map = catalog.maps.find(item => item.mapId === draft.mapId);
  const activeMap = map?.status === 'ACTIVE';
  const robot = catalog.robots.find(item => item.robotId === draft.robotId);
  const defaultScheduleName = [workflowName, map?.mapName].filter(Boolean).join(' · ').slice(0, 160);
  const configurationErrors = fixedRoute
    ? [...fixedRoute.issues, ...(!activeMap ? ['Bản đồ của tuyến không còn hoạt động.'] : [])]
    : patrolTemplateErrors(draft, catalog);
  const immediate = draft.timing === 'NOW';
  const startsAtMs = vietnamInstant(draft.startsAt);
  const endsAtMs = vietnamInstant(draft.endsAt);
  // The pickers use whole minutes and the bounds are strictly after now and the start.
  const earliestStart = vietnamClock((Math.floor(now / minuteMs) + 1) * minuteMs);
  const earliestEnd = Number.isFinite(startsAtMs) ? vietnamClock(startsAtMs + minuteMs) : undefined;
  const startTimeError = !immediate && !attempt && !(startsAtMs > now) ? 'Chọn thời điểm bắt đầu trong tương lai.' : '';
  const endTimeError = !immediate && draft.endsAt && (!Number.isFinite(endsAtMs) || endsAtMs <= startsAtMs)
    ? 'Thời điểm kết thúc phải sau thời điểm bắt đầu.' : '';
  const currentSnapshot = draft.robotId && snapshot?.robot?.robotId === draft.robotId ? snapshot : null;
  const readiness = patrolTemplateReadiness(robot, currentSnapshot, draft.mapId, now);
  const reasons = [...new Set([...readiness.reasons, ...(snapshotError ? [snapshotError] : [])])];

  useEffect(() => {
    if (sourceRoute || fixedRoute || frozen) return;
    setDraft(previous => fillPatrolDraftMap(previous, catalog.maps, preferredMapId));
  }, [sourceRoute, fixedRoute, frozen, catalog.maps, preferredMapId]);

  // Only a user action may clear checkpoints. Background robot updates must
  // never move an itinerary to another map while the operator is editing it.
  async function changeRun(patch) {
    if (patch.robotId && !sourceRoute && !fixedRoute && !manualMap.current) {
      const nextRobot = catalog.robots.find(item => item.robotId === patch.robotId);
      const next = preferredPatrolMap(catalog.maps, { robotMapId: nextRobot?.currentMapId });
      if (next && next.mapId === nextRobot?.currentMapId && next.mapId !== draft.mapId) {
        if (!await confirmPatrolMapChange(draft.checkpoints, next.mapName || next.mapCode)) return;
        change({ ...patch, mapId: next.mapId, checkpoints: resizePatrolPoints([], draft.checkpointCount) });
        return;
      }
    }
    change(patch);
  }

  function changeStart(startsAt) {
    const nextStart = vietnamInstant(startsAt);
    const currentTime = Date.now();
    if (startsAt && !(nextStart > currentTime)) {
      setNow(currentTime);
      return;
    }
    const followsStart = draft.endsAt === defaultScheduleEnd(startsAtMs);
    change({ startsAt, ...(followsStart && { endsAt: defaultScheduleEnd(nextStart) }) });
  }

  function selectTemplate(count) {
    change({
      checkpointCount: count,
      checkpoints: resizePatrolPoints(draft.checkpoints, count),
    });
  }

  async function prepareTemplate() {
    if (lock.current || !slot || attempt) return;
    lock.current = true; setBusy(true);
    try {
      if (preparationUncertain) {
        const listed = await patrolApi.listTemplates();
        const found = Array.isArray(listed) && listed.find(item => item.checkpointCount === draft.checkpointCount);
        if (!found) throw new Error('Chưa kiểm tra được trạng thái mẫu đã chọn.');
        setLatestTemplates(listed);
        setPreparationUncertain(false);
        if (!found.available || !found.workflowId) toast.warning('Mẫu tuần tra chưa sẵn sàng', 'Bạn có thể chuẩn bị lại mẫu.');
        else toast.success('Mẫu tuần tra đã sẵn sàng');
        return;
      }
      const prepared = await patrolApi.prepareTemplate(draft.checkpointCount);
      if (!prepared?.workflowId || prepared.checkpointCount !== draft.checkpointCount || !prepared.available) {
        throw new Error('Máy chủ chưa xác nhận mẫu đã sẵn sàng.');
      }
      setLatestTemplates(templates.map(item => item.checkpointCount === prepared.checkpointCount ? prepared : item));
      // One dynamic workflow can make several sizes available at once.
      const listed = await patrolApi.listTemplates().catch(() => null);
      if (Array.isArray(listed) && listed.some(item => item.checkpointCount === prepared.checkpointCount && item.workflowId === prepared.workflowId && item.available)) {
        setLatestTemplates(listed);
      }
      toast.success('Đã chuẩn bị mẫu tuần tra');
    } catch (cause) {
      if (!cause.status || cause.status >= 500) setPreparationUncertain(true);
      toast.error('Không thể chuẩn bị mẫu tuần tra', cause.message);
    } finally {
      lock.current = false; setBusy(false);
    }
  }

  useEffect(() => {
    setSnapshot(null); setSnapshotError('');
    if (!draft.robotId || draft.timing !== 'NOW' || attempt) return undefined;
    const controller = new AbortController(); let timer;
    const load = async () => {
      try { const value = await patrolApi.getRobotSnapshot(draft.robotId, { signal: controller.signal }); if (!controller.signal.aborted) { setSnapshot(value); setSnapshotError(''); setNow(Date.now()); } }
      catch (cause) { if (!controller.signal.aborted) setSnapshotError(cause.message); }
      finally { if (!controller.signal.aborted) timer = setTimeout(load, 8000); }
    };
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [draft.robotId, draft.timing, !!attempt]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  const submit = async event => {
    event.preventDefault();
    if (lock.current) return;
    let current = pending.current;
    const recovering = !!current;
    if (!current) {
      const validation = [...configurationErrors];
      if (!workflowId) validation.push('Chuẩn bị mẫu tuần tra trước khi gửi.');
      if (!isPatrolPriority(draft.priority)) validation.push('Mức ưu tiên phải là số nguyên từ 0 đến 10.');
      if (!robot) validation.push('Chọn robot thực hiện tuần tra.');
      if (immediate) {
        validation.push(...patrolTemplateReadiness(robot, currentSnapshot, draft.mapId, Date.now()).reasons);
        if (snapshotError) validation.push(snapshotError);
      }
      else {
        if (!Number.isFinite(startsAtMs) || startsAtMs <= Date.now()) validation.push('Chọn thời điểm bắt đầu trong tương lai.');
        if (endTimeError) validation.push(endTimeError);
        if (draft.timing === 'INTERVAL' && (!Number.isInteger(Number(draft.intervalSec)) || Number(draft.intervalSec) < 60)) validation.push('Khoảng lặp lịch phải từ 60 giây trở lên.');
        if (draft.timing === 'CRON' && (draft.cronExpression.trim().split(/\s+/).length !== 6 || draft.cronExpression.length > 120)) validation.push('Nhập biểu thức cron 6 trường: giây phút giờ ngày tháng thứ.');
      }
      if (validation.length) { setErrors([...new Set(validation)]); return; }
    }
    lock.current = true; setBusy(true);
    try {
      if (!current) {
        const key = `PATROL_${crypto.randomUUID()}`;
        const inputs = sourceRoute ? structuredClone(sourceRoute.inputs) : fixedRoute ? {} : patrolTemplateInputs(draft);
        const body = immediate
          ? { robotId: draft.robotId, mapId: draft.mapId, navigationSessionId: currentSnapshot.navigationSession.sessionId, inputs, priority: Number(draft.priority) }
          : {
            workflowId, robotId: draft.robotId, scheduleCode: key, scheduleName: draft.scheduleName.trim() || defaultScheduleName,
            scheduleType: draft.timing, startsAt: new Date(startsAtMs).toISOString(), timezone: patrolTimeZone,
            ...(draft.endsAt ? { endsAt: new Date(endsAtMs).toISOString() } : {}),
            ...(draft.timing === 'INTERVAL' ? { intervalSec: Number(draft.intervalSec) } : {}),
            ...(draft.timing === 'CRON' ? { cronExpression: draft.cronExpression.trim() } : {}),
            inputTemplateJson: inputs, priority: Number(draft.priority), misfirePolicy: draft.misfirePolicy,
          };
        current = { key, code: key, workflowId, workflowName, ...(sourceRoute && { routeId: sourceRoute.routeId }), kind: immediate ? 'job' : 'schedule', draft: structuredClone(draft), body };
        save(current);
      }
      if (current.kind === 'job') {
        const previous = recovering ? await patrolApi.findJob(current.workflowId, current.key) : null;
        const result = previous ?? await createPatrolJob(current, save);
        if (!result?.jobId) throw new Error('Chưa nhận được mã nhiệm vụ. Kiểm tra lại cùng lượt gửi.');
        save(null); onCreated({ routeId: current.routeId, workflowId: current.workflowId, jobId: result.jobId });
        toast.success('Đã tạo nhiệm vụ tuần tra', 'Theo dõi robot trong hàng đợi.');
      } else {
        // Attempts saved by the previous version requested immediate activation.
        const result = await resumeDispatch(current, patrolDispatchApi, save, {
          activate: current.draft.activateAfterSave ?? true, onInvalidCreate: () => save(null),
        });
        save(null); onCreated({ routeId: current.routeId, workflowId: current.workflowId, scheduleId: result.scheduleId });
        if (result.status === 'PAUSED') toast.success('Đã lưu lịch tuần tra', 'Lịch ở trạng thái tạm dừng.');
        else if (result.status === 'ACTIVE') toast.success('Đã kích hoạt lịch tuần tra');
        else toast.info('Lịch tuần tra đã kết thúc');
      }
    } catch (cause) {
      const scheduleId = pending.current?.scheduleId;
      if (current?.kind === 'schedule' && scheduleId && [400, 422].includes(cause.status)) {
        const saved = await patrolApi.getSchedule(scheduleId).catch(() => null);
        if (saved?.scheduleId === scheduleId && saved.status === 'PAUSED') {
          save(null);
          onCreated({ routeId: current.routeId, workflowId: current.workflowId, scheduleId });
          toast.warning('Đã lưu lịch, chưa kích hoạt', cause.message);
          return;
        }
      }
      toast.error('Không thể gửi lượt tuần tra', `${cause.message}${pending.current ? ' Dùng “Kiểm tra lượt gửi” để tiếp tục với cùng yêu cầu.' : ''}`);
    }
    finally { lock.current = false; setBusy(false); }
  };
  const canConfigure = !!fixedRoute || !!slot || !!workflowId;
  return <Modal title={fixedRoute ? 'Lập lịch tuyến tuần tra' : 'Tạo lượt tuần tra'}
    subtitle={sourceRoute?.name || fixedRoute?.workflow.workflowName || attempt?.workflowName} onClose={onClose} busy={busy} wide={!fixedRoute}>
    <form onSubmit={submit} className="pt-create-form pt-run-composer">
      <div className="pt-form-body">
        {!fixedRoute && <section className="pt-composer-section">
          <h4>{sourceRoute ? 'Tuyến đã lưu' : 'Mẫu và bản đồ'}</h4>
          <div className="pt-form-grid">
            <PatrolMapField catalog={catalog} value={draft.mapId} checkpoints={draft.checkpoints} disabled={frozen || !!sourceRoute || !canConfigure}
              onChange={mapId => {
                manualMap.current = true;
                change({ mapId, checkpoints: resizePatrolPoints([], draft.checkpointCount) });
              }}/>
            {sourceRoute ? <label className="pt-field pt-field-full">Số điểm mỗi vòng<input readOnly value={draft.checkpointCount}/></label> : <label className="pt-field pt-field-full">Mẫu tuần tra
              <select required value={draft.checkpointCount || ''} disabled={frozen || !templates.length || preparationUncertain}
                onChange={event => selectTemplate(Number(event.target.value))}>
                {!slot && <option value={draft.checkpointCount || ''}>{draft.checkpointCount ? `Mẫu ${draft.checkpointCount} điểm` : 'Chưa có mẫu tuần tra'}</option>}
                {templates.map(item => <option key={item.checkpointCount} value={item.checkpointCount}>
                  {item.checkpointCount} điểm mỗi vòng{item.available && item.workflowId ? '' : ' · Chưa chuẩn bị'}
                </option>)}
              </select>
            </label>}
          </div>
          {!sourceRoute && !slot && !workflowId && <p className="pt-notice">{catalog.templateError || 'Máy chủ chưa cung cấp mẫu tuần tra.'}</p>}
          {!sourceRoute && slot && !workflowId && <div className="pt-composer-prepare">
            <p>{preparationUncertain ? 'Máy chủ chưa xác nhận kết quả chuẩn bị mẫu.' : 'Mẫu này cần được phát hành một lần để chạy ngay hoặc lập lịch.'}</p>
            <Button icon={preparationUncertain ? 'refresh' : 'plus'} disabled={busy} onClick={prepareTemplate}>
              {preparationUncertain ? 'Kiểm tra trạng thái mẫu' : 'Chuẩn bị mẫu'}
            </Button>
          </div>}
        </section>}
        {!fixedRoute && canConfigure && <>
          <PatrolCheckpointEditor catalog={catalog} map={map} checkpoints={draft.checkpoints} disabled={frozen || !!sourceRoute || !activeMap}
            onChange={checkpoints => change({ checkpoints })} snapshot={immediate ? currentSnapshot : null} robotName={robot?.robotName || robot?.robotCode}/>
          <PatrolMotionFields draft={draft} onChange={change} disabled={frozen || !!sourceRoute}/>
        </>}
        {fixedRoute && <PatrolMapField catalog={catalog} value={draft.mapId} disabled/>}
        {canConfigure && <PatrolRunFields draft={draft} onChange={changeRun} robots={catalog.robots} disabled={frozen} fixedRoute={fixedRoute}
          pending={attempt} snapshot={currentSnapshot} reasons={reasons} defaultName={defaultScheduleName} timezone={attempt?.body?.timezone || patrolTimeZone}
          earliestStart={earliestStart} startTimeError={startTimeError} onStartChange={changeStart}
          earliestEnd={earliestEnd} endTimeError={endTimeError}/>}
        {errors.length > 0 && <div className="pt-alert" role="alert"><ul>{errors.map(item => <li key={item}>{item}</li>)}</ul></div>}
        {attempt && <p className="pt-notice">Đang giữ lượt gửi {attempt.key}. Cấu hình được khóa để kiểm tra lại đúng yêu cầu này.</p>}
      </div>
      <footer className="pt-dialog-footer">
        <Button disabled={busy} onClick={onClose}>Đóng</Button>
        <Button type="submit" tone="primary" icon={immediate ? 'play' : 'clock'}
          disabled={busy || !workflowId || (!attempt && (!activeMap || (immediate ? reasons.length > 0 : !!(startTimeError || endTimeError))))}>
          {busy ? 'Đang xử lý…' : attempt ? 'Kiểm tra lượt gửi' : immediate ? 'Tạo nhiệm vụ tuần tra' : draft.activateAfterSave ? 'Tạo & kích hoạt lịch' : 'Lưu lịch tạm dừng'}
        </Button>
      </footer>
    </form>
  </Modal>;
}
