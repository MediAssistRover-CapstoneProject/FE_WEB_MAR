import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../../../shared/api/client.js';
import { Button, Icon, Modal } from '../../../shared/ui/WorkspaceControls.jsx';
import { useJobFeed } from '../../../features/operations/useJobFeed.js';
import { allPatrolPages, patrolApi } from '../../../features/patrol/patrolApi.js';
import {
  OPEN_PATROL_STATUSES, isPatrolPriority, isPatrolWorkflow, jobStatus,
  jobStopPending, patrolReadiness, patrolRoute,
} from '../../../features/patrol/patrolModel.js';
import { dispatchFixedPatrol } from '../../../features/patrol/dispatchFixedPatrol.js';
import MonitoringRequests from './MonitoringRequests.jsx';
import { JobAction } from './PatrolJobMonitor.jsx';
import PatrolQueuePanel from './PatrolQueuePanel.jsx';
import { DispatchPanel, PatrolSchedules, RouteMapPanel } from './PatrolPlanningPanels.jsx';

const robotName = robot => robot?.robotName || robot?.robotCode || 'Chưa phân công';
const roundLabel = route => route?.continuous ? 'Lặp liên tục' : `${route?.repeatCount ?? 1} vòng`;
function restoreAttempt(key) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key));
    if (value?.kind === 'job' && value.key?.startsWith('PATROL_') && value.workflowId && value.body?.robotId) return value;
    return value?.code?.startsWith('PATROL_') && value.body?.scheduleCode === value.code && value.body.robotId && value.body.workflowId ? value : null;
  }
  catch { return null; }
}

// Reads never overlap and pause while the page is hidden.
function usePoll(load, deps, interval = 8000, enabled = true) {
  const [data, setData] = useState(null), [error, setError] = useState(''), [updatedAt, setUpdatedAt] = useState(null);
  useEffect(() => {
    setData(null); setError(''); setUpdatedAt(null);
    if (!enabled) return;
    const controller = new AbortController(); let timer, running = false;
    const tick = async () => {
      clearTimeout(timer);
      if (running || controller.signal.aborted || document.hidden) return;
      running = true;
      try { const value = await load(controller.signal); if (!controller.signal.aborted) { setData(value); setError(''); setUpdatedAt(Date.now()); } }
      catch (cause) { if (!controller.signal.aborted) setError(cause.message); }
      finally { running = false; if (!controller.signal.aborted) timer = setTimeout(tick, interval); }
    };
    tick(); document.addEventListener('visibilitychange', tick); window.addEventListener('focus', tick);
    return () => { controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', tick); window.removeEventListener('focus', tick); };
  }, [...deps, enabled]);
  return { data, error, updatedAt };
}

export default function PatrolOperations({ catalog, view, loading, catalogError, workflowId, revision, refresh, writable, session, setNotice, openQueue, pendingTemplate, onConfigure, onSchedule, createdJobId }) {
  const storageKey = `mediassist.patrol.dispatch.v1:${API_BASE_URL}:${session.account.accountId}`;
  const [attempt, setAttempt] = useState(() => restoreAttempt(storageKey));
  const [robotId, setRobotId] = useState(() => restoreAttempt(storageKey)?.body.robotId || '');
  const [priority, setPriority] = useState(() => restoreAttempt(storageKey)?.body.priority ?? 0);
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false), [actionError, setActionError] = useState('');
  const [retiredSchedules, setRetiredSchedules] = useState(false);
  const [queueRobotId, setQueueRobotId] = useState('');
  const queueRobotFilter = view === 'queue' ? queueRobotId : '';
  const [monitoredId, setMonitoredId] = useState(''), [jobAction, setJobAction] = useState(null), [now, setNow] = useState(Date.now());
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const onVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  const actionLock = useRef(false), attemptRef = useRef(attempt);
  const workflowIds = useMemo(() => new Set([...catalog.workflows, ...catalog.savedRoutes].map(item => item.workflowId)), [catalog.workflows, catalog.savedRoutes]);
  const workflowKey = [...workflowIds].sort().join(',');
  const jobsPoll = usePoll(async signal => {
    if (!workflowIds.size) return [];
    const groups = await Promise.all([...OPEN_PATROL_STATUSES, 'CANCELLED'].map(status => allPatrolPages((query, options) => patrolApi.listJobs({ ...query, robotId: queueRobotFilter, status, includeDeleted: true }, options), { signal })));
    return [...new Map(groups.flat().filter(job => workflowIds.has(job.workflowId) && (OPEN_PATROL_STATUSES.has(job.status) || jobStopPending(job))).map(job => [job.jobId, job])).values()].sort((a, b) => (a.queuedAt || '').localeCompare(b.queuedAt || ''));
  }, [workflowKey, revision, queueRobotFilter], 8000, view === 'queue' || (view === 'routes' && !!workflowId) || !!attempt);
  const jobs = jobsPoll.data || [];
  const historyPoll = usePoll(async signal => {
    if (!workflowIds.size) return [];
    const from = new Date(Date.now() - 7 * 86400000).toISOString();
    const groups = await Promise.all(['SUCCEEDED', 'FAILED', 'CANCELLED'].map(status => allPatrolPages((query, options) => patrolApi.listJobs({ ...query, robotId: queueRobotFilter, status, from, includeDeleted: true }, options), { signal })));
    return groups.flat().filter(job => workflowIds.has(job.workflowId)).sort((a, b) => (b.endedAt || b.queuedAt || '').localeCompare(a.endedAt || a.queuedAt || '')).slice(0, 100);
  }, [workflowKey, revision, queueRobotFilter], 30000, view === 'queue');
  const detailPoll = usePoll(async signal => {
    const result = await patrolApi.getWorkflow(workflowId, { signal });
    if (result?.workflow?.workflowId !== workflowId) throw new Error('Máy chủ trả về chi tiết không khớp với tuyến đã chọn.');
    return result;
  }, [workflowId, revision], 30000, view === 'routes' && !!workflowId);
  const detail = detailPoll.data?.workflow?.workflowId === workflowId ? detailPoll.data : null;
  const route = useMemo(() => {
    if (!detail) return patrolRoute(null, catalog.endpoints, undefined, catalog);
    const summary = catalog.published.find(item => item.workflowId === detail.workflow.workflowId);
    const workflow = {
      ...detail.workflow,
      inputUiJson: detail.workflow.inputUiJson ?? summary?.inputUiJson,
      templateSizes: summary?.templateSizes,
    };
    return patrolRoute({ ...detail, workflow }, catalog.endpoints, undefined, catalog);
  }, [detail, catalog]);
  const schedulesPoll = usePoll(async signal => {
    if (!workflowIds.size) return [];
    const rows = await allPatrolPages((params, options) => patrolApi.listSchedules(
      retiredSchedules ? { ...params, status: 'RETIRED', includeDeleted: true } : params, options,
    ), { signal });
    return rows.filter(schedule => workflowIds.has(schedule.workflowId));
  }, [workflowKey, revision, retiredSchedules], 15000, view === 'schedules');
  const map = catalog.maps.find(item => item.mapId === route.mapId);
  const routeJobs = view === 'routes' && workflowId
    ? jobs.filter(job => job.workflowId === workflowId && (!robotId || job.robotId === robotId)) : [];
  const queueJob = monitoredId && (jobs.find(job => job.jobId === monitoredId)
    || historyPoll.data?.find(job => job.jobId === monitoredId) || { jobId: monitoredId });
  const visibleJob = view === 'queue' ? queueJob : routeJobs.find(job => job.jobId === monitoredId) || routeJobs[0];
  const observedJob = pageVisible ? visibleJob : null;
  const watchLive = writable && !!observedJob && !observedJob.archivedAt
    && (!observedJob.status || OPEN_PATROL_STATUSES.has(observedJob.status) || jobStopPending(observedJob));
  const { detail: monitored, error: jobReadError, receivedAt, liveStatus, refresh: refreshJob } =
    useJobFeed(observedJob, watchLive, revision, { includeDeleted: true, pollInterval: 8000 });
  useEffect(() => {
    if (!observedJob?.jobId) return;
    const read = () => { if (!document.hidden) refreshJob(); };
    window.addEventListener('focus', read);
    window.addEventListener('online', read);
    return () => { window.removeEventListener('focus', read); window.removeEventListener('online', read); };
  }, [observedJob?.jobId, refreshJob]);
  const viewRobotId = view === 'queue' ? monitored?.job?.robotId : robotId || monitored?.job?.robotId;
  const snapshotPoll = usePoll(signal => patrolApi.getRobotSnapshot(viewRobotId, { signal }), [viewRobotId, revision], 8000,
    pageVisible && !!viewRobotId && (view === 'routes' && !!workflowId || view === 'queue' && watchLive));
  const snapshot = snapshotPoll.data?.robot?.robotId === viewRobotId ? snapshotPoll.data : null;
  const robot = snapshot?.robot?.robotId === robotId ? snapshot.robot : catalog.robots.find(item => item.robotId === robotId);
  const readiness = patrolReadiness(robot, snapshot, route, { jobs, now });
  const dataIssues = [loading && 'Đang cập nhật danh mục bản đồ và robot.', !detail && 'Chọn tuyến có chi tiết hợp lệ.', !map && detail && 'Chưa tìm thấy bản đồ của tuyến.', map && map.status !== 'ACTIVE' && 'Bản đồ của tuyến chưa được kích hoạt.', catalogError && 'Chưa tải đủ danh mục. Làm mới để tiếp tục.', detailPoll.error && `Chưa đọc được tuyến: ${detailPoll.error}`, snapshotPoll.error && `Chưa cập nhật được robot: ${snapshotPoll.error}`, jobsPoll.error && 'Chưa kiểm tra được hàng đợi hiện tại.', (!jobsPoll.updatedAt || now - jobsPoll.updatedAt > 20000) && 'Đang chờ dữ liệu hàng đợi mới.', !writable && 'Chế độ xem thử không gửi lệnh tới robot.'].filter(Boolean);
  const blocked = readiness.blocked || dataIssues.length > 0 || !isPatrolPriority(priority);
  const reasons = [...new Set([...readiness.reasons, ...dataIssues])];
  const attemptPoll = usePoll(signal => attempt?.scheduleId ? patrolApi.getSchedule(attempt.scheduleId, { signal }) : Promise.resolve(null), [attempt?.scheduleId, revision], 8000, !!attempt?.scheduleId);
  const observedAttempt = attemptPoll.data?.scheduleId === attempt?.scheduleId ? attemptPoll.data : null;
  const dispatchedJobPoll = usePoll(async signal => {
    if (!attempt?.scheduleId) return null;
    const items = await allPatrolPages((query, options) => patrolApi.listJobs({ ...query, workflowId: attempt.body.workflowId, robotId: attempt.body.robotId, includeDeleted: true }, options), { signal });
    return items.find(item => item.scheduleId === attempt.scheduleId) || null;
  }, [attempt?.scheduleId, revision], 8000, !!attempt?.scheduleId);
  const saveAttempt = value => { if (value) sessionStorage.setItem(storageKey, JSON.stringify(value)); else sessionStorage.removeItem(storageKey); attemptRef.current = value; setAttempt(value); };
  useEffect(() => {
    if (!monitoredId) {
      const first = jobs.find(job => !queueRobotFilter || job.robotId === queueRobotFilter);
      if (first) setMonitoredId(first.jobId);
    }
  }, [jobs, monitoredId, queueRobotFilter]);
  useEffect(() => { if (createdJobId) setMonitoredId(createdJobId); }, [createdJobId]);
  useEffect(() => {
    if (!attempt?.scheduleId) return;
    const job = jobs.find(item => item.scheduleId === attempt.scheduleId) || dispatchedJobPoll.data;
    if (job?.scheduleId === attempt.scheduleId) { setMonitoredId(job.jobId); saveAttempt(null); setNotice(OPEN_PATROL_STATUSES.has(job.status) ? 'Robot đã có nhiệm vụ tuần tra. Theo dõi trạng thái trong hàng đợi.' : `Lượt tuần tra đã được xử lý: ${jobStatus(job).label.toLocaleLowerCase('vi')}. Xem chi tiết trong hàng đợi.`); }
  }, [jobs, attempt?.scheduleId, dispatchedJobPoll.data]);
  const dispatch = async () => {
    if (actionLock.current || (!attemptRef.current && blocked)) return;
    actionLock.current = true; setBusy(true); setActionError('');
    try {
      const result = await dispatchFixedPatrol(attemptRef.current, {
        workflow: route.workflow, robotId, mapId: route.mapId, navigationSessionId: snapshot?.navigationSession?.sessionId,
        priority: Number(priority), legacyTemplatesUnavailable: catalog.legacyTemplatesUnavailable,
      }, saveAttempt);
      if (result.jobId) {
        setMonitoredId(result.jobId); saveAttempt(null); setReview(false); refresh(); openQueue();
        setNotice('Đã tạo nhiệm vụ tuần tra. Bạn có thể theo dõi robot trong hàng đợi.');
        return;
      }
      setReview(false); refresh(); setNotice(result.status === 'RETIRED' ? 'Lượt điều phối đã được xử lý. Hãy kiểm tra nhiệm vụ; lượt có thể bị bỏ qua nếu robot chưa đủ điều kiện.' : 'Đã gửi lượt tuần tra. Đang chờ hệ thống tạo và giao nhiệm vụ cho robot.');
    } catch (cause) { setActionError(`${cause.message}${attemptRef.current ? ' Dùng “Kiểm tra lượt gửi” để kiểm tra cùng lượt.' : ''}`); setReview(false); }
    finally { actionLock.current = false; setBusy(false); }
  };
  const detailBehind = monitored && Number(observedJob?.rowVersion) > Number(monitored.job.rowVersion);
  const detailError = jobReadError || (detailBehind ? 'Trạng thái lượt vừa thay đổi. Đang đồng bộ lại chi tiết mới nhất.' : '');
  const controlFresh = writable && !jobsPoll.error && !!jobsPoll.updatedAt && now - jobsPoll.updatedAt < 20000 && !detailError && !!receivedAt && now - receivedAt < 20000;
  const targetEndpointId = monitored?.job.workflowId === workflowId && monitored.job.robotId === viewRobotId ? monitored.patrol?.targetEndpointId : undefined;
  return <>
    {view === 'routes' && <>
      {workflowId && <div className="pt-workspace pt-planning-workspace">
        <RouteMapPanel workflowId={workflowId} detail={detail} route={route} map={map} catalog={catalog} error={detailPoll.error} loading={!detail} snapshot={snapshotPoll.error && snapshot ? { ...snapshot, heartbeatFresh: false } : snapshot} robot={snapshot?.robot || robot} targetEndpointId={targetEndpointId} onRefresh={refresh}/>
        {isPatrolWorkflow(detail?.workflow) && route.managed && route.published && !detailPoll.error && <DispatchPanel catalog={catalog} route={route} map={map} robotId={robotId} onRobotChange={id => { setRobotId(id); setActionError(''); }} priority={priority} onPriorityChange={setPriority} robot={robot} snapshot={snapshot} blocked={blocked} reasons={reasons} busy={busy} pending={!!attempt || (route.template && !!pendingTemplate)} onReview={() => setReview(true)} onConfigure={() => onConfigure(catalog.templates.find(item => item.workflowId === workflowId)?.checkpointCount ?? route.checkpointCount, workflowId)} onSchedule={() => onSchedule(route, robotId)} writable={writable && !loading && !catalogError} updatedAt={robotId ? snapshotPoll.updatedAt : null}/>}
      </div>}
    </>}
    {attempt && <div className="pt-pending" role="status"><span className="pt-pending-icon"><Icon name="clock"/></span><div><strong>{observedAttempt?.status === 'RETIRED' ? 'Lượt gửi đã được xử lý' : 'Đang xác nhận lượt gửi'}</strong><p>{attempt.workflowName} · {robotName(catalog.robots.find(item => item.robotId === attempt.body.robotId))}</p><p>{observedAttempt?.status === 'RETIRED' ? 'Chưa xác nhận được nhiệm vụ tương ứng. Lượt có thể bị bỏ qua nếu robot chưa đủ điều kiện; kiểm tra hàng đợi trước khi gửi lượt mới.' : 'Đang chờ hệ thống tạo nhiệm vụ. Chưa xác nhận robot đã bắt đầu.'}</p>{(attemptPoll.error || dispatchedJobPoll.error) && <p>{attemptPoll.error || dispatchedJobPoll.error}</p>}</div><div className="pt-actions"><Button icon="refresh" disabled={busy || !writable} onClick={dispatch}>Kiểm tra lượt gửi</Button>{observedAttempt?.status === 'RETIRED' && <Button disabled={busy} onClick={() => saveAttempt(null)}>Đóng lượt theo dõi</Button>}</div></div>}
    {actionError && <p className="pt-alert" role="alert">{actionError}</p>}
    {view === 'schedules' && <PatrolSchedules loading={loading || !schedulesPoll.updatedAt && !schedulesPoll.error} schedules={schedulesPoll.data || []} catalog={catalog} error={schedulesPoll.error} writable={writable}
      retired={retiredSchedules} onViewChange={setRetiredSchedules} onRefresh={refresh} onNotice={setNotice}/>}
    {view === 'queue' && <>
    <PatrolQueuePanel jobs={jobs} historyJobs={historyPoll.data || []} loading={!jobsPoll.updatedAt && !jobsPoll.error} error={jobsPoll.error} historyLoading={!historyPoll.updatedAt && !historyPoll.error} historyError={historyPoll.error} updatedAt={jobsPoll.updatedAt} catalog={catalog} snapshot={snapshotPoll.error ? null : snapshot} selectedId={monitoredId} detail={monitored} detailError={detailError} liveStatus={liveStatus} writable={controlFresh} onSelect={setMonitoredId} onAction={kind => setJobAction({ kind, detail: monitored })} onRefresh={refresh}
      robotId={queueRobotId} onRobotChange={id => { setQueueRobotId(id); if (id && monitored?.job.robotId !== id) setMonitoredId(''); }}/>
    <p className="pt-history-note">Lịch sử hiển thị tối đa 100 lượt trong 7 ngày gần nhất. <Link to="/admin/live-operations">Mở vận hành trực tiếp</Link></p>
    <MonitoringRequests writable={writable} revision={revision}/>
    </>}
    {review && (
      <Modal title="Bắt đầu tuần tra?" subtitle="Kiểm tra thông tin trước khi xếp nhiệm vụ vào hàng đợi." onClose={() => setReview(false)} busy={busy}>
        <div className="pt-form-body">
          <dl className="pt-review-list">
            <div><dt>Tuyến tuần tra</dt><dd>{route.workflow?.workflowName}</dd></div>
            <div><dt>Robot thực hiện</dt><dd>{robotName(robot)}</dd></div>
            <div><dt>Bản đồ</dt><dd>{map?.mapName}</dd></div>
            <div><dt>Hành trình</dt><dd>{route.checkpoints.length} điểm · {roundLabel(route)}</dd></div>
            <div><dt>Độ ưu tiên</dt><dd>{priority} / 10</dd></div>
          </dl>
          <p className="pt-notice">Theo dõi hàng đợi để biết khi nào robot bắt đầu tuần tra.</p>
          {blocked && <p className="pt-alert" role="status">Điều kiện robot hoặc tuyến đã thay đổi. Quay lại để kiểm tra trạng thái mới nhất.</p>}
        </div>
        <footer className="pt-dialog-footer">
          <Button disabled={busy} onClick={() => setReview(false)}>Quay lại</Button>
          <Button icon="play" tone="primary" disabled={busy || blocked} onClick={dispatch}>{busy ? 'Đang gửi…' : 'Xác nhận bắt đầu'}</Button>
        </footer>
      </Modal>
    )}
    {jobAction && <JobAction kind={jobAction.kind} detail={monitored?.job.jobId === jobAction.detail.job.jobId ? monitored : jobAction.detail} canAct={controlFresh && monitored?.job.jobId === jobAction.detail.job.jobId} onClose={() => setJobAction(null)} onSaved={message => { setJobAction(null); setNotice(message); refresh(); }}/ >}
  </>;
}
