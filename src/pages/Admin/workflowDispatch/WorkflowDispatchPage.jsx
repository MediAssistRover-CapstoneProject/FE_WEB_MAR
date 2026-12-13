import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getSession } from '../../../shared/session/session.js';
import { API_BASE_URL } from '../../../shared/api/client.js';
import { toast } from '../../../shared/notifications/toast.js';
import { allFacilityPages, facilityApi } from '../../../features/facility/facilityApi.js';
import { operationsApi } from '../../../features/operations/operationsApi.js';
import { newerJob } from '../../../features/operations/liveOperations.js';
import { workflowApi } from '../../../features/workflows/workflowApi.js';
import { dispatchApi } from '../../../features/workflows/dispatchApi.js';
import { deliveryTimeoutKind, loadDeliveryTimeoutWorkflows } from '../../../features/workflows/deliveryTimeouts.js';
import { dispatchInputErrors, dispatchVariables, newDispatch, resumeDispatch, updateDispatchValue } from '../../../features/workflows/dispatchModel.js';
import { isManagedPatrol } from '../../../features/patrol/patrolModel.js';
import { fixedPatrolInfo, isPatrolDispatch, preparePatrolInputs, patrolInputErrors, patrolSummary } from '../../../features/workflows/patrolDispatchInputs.js';
import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import BrandMark from '../../../shared/ui/BrandMark.jsx';
import { Badge, DispatchHeading, RecentJobs, ServiceIcon, WorkflowPicker } from './DispatchPanels.jsx';
import PatrolDispatchInputs from './PatrolDispatchInputs.jsx';
import DispatchInputs from './DispatchInputs.jsx';
import { JobDetail } from '../liveOperations/LiveOperationsPage.jsx';
import './workflowDispatch.css';

const emptyCatalog = {
  workflows: [], robots: [], maps: [], endpoints: [], rooms: [], groups: [], members: [],
  deliveryTimeouts: { active: {}, kindById: new Map() },
};
const priorityLevels = [
  { label: 'Thấp', value: 25, patrol: 0 },
  { label: 'Bình thường', value: 50, patrol: 5 },
  { label: 'Cao', value: 75, patrol: 10 },
];
const robotLabel = robot => robot?.robotName || robot?.robotCode || 'Chưa phân robot';
const robotStatus = { IDLE: 'Sẵn sàng', BUSY: 'Đang bận', OFFLINE: 'Mất kết nối', ERROR: 'Có lỗi', CHARGING: 'Đang sạc', MAINTENANCE: 'Bảo trì' };
function restore(key) {
  try { const value = JSON.parse(sessionStorage.getItem(key)); return value?.code && value?.body?.workflowId && value?.body?.scheduleCode === value.code ? value : null; }
  catch { return null; }
}
export default function WorkflowDispatchPage() {
  const session = getSession();
  if (session?.account?.role !== 'ADMIN') return <section className="wd-page"><h2>Điều phối quy trình</h2><p>Trang này dành cho quản trị viên.</p><Link to="/admin/live-operations">Mở vận hành trực tiếp</Link></section>;
  return <DispatchWorkspace key={API_BASE_URL + ':' + session.account.accountId} session={session} />;
}

function DispatchWorkspace({ session }) {
  const [params, setParams] = useSearchParams();
  const storageKey = `mediassist.workflow-dispatch.v1:${API_BASE_URL}:${session.account.accountId}`;
  const [attempt, setAttempt] = useState(() => restore(storageKey));
  const [workflowId, setWorkflowId] = useState(() => attempt?.body.workflowId || params.get('workflowId') || '');
  const [catalog, setCatalog] = useState(emptyCatalog), [loading, setLoading] = useState(true), [catalogError, setCatalogError] = useState(''), [revision, setRevision] = useState(0);
  const [detail, setDetail] = useState(null), [detailLoading, setDetailLoading] = useState(false), [detailError, setDetailError] = useState('');
  const [inputs, setInputs] = useState({}), [rooms, setRooms] = useState({}), [jsonErrors, setJsonErrors] = useState({}), [errors, setErrors] = useState({});
  const [robotId, setRobotId] = useState(() => attempt?.body.robotId || '');
  const [priority, setPriority] = useState(() => {
    const saved = attempt?.body.priority;
    return priorityLevels.find(level => level.value === saved || level.patrol === saved) || priorityLevels[1];
  });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [review, setReview] = useState(false), [busy, setBusy] = useState(false);
  const [jobs, setJobs] = useState([]), [jobsError, setJobsError] = useState(''), [tracked, setTracked] = useState(null), [monitored, setMonitored] = useState(null), [receivedAt, setReceivedAt] = useState(null);
  const lock = useRef(false), currentAttempt = useRef(attempt), mounted = useRef(true), inputWorkflowId = useRef('');
  const canDispatch = session.mode !== 'demo';
  const workflow = detail?.workflow;
  const variables = dispatchVariables(workflow);
  const patrol = isPatrolDispatch(workflow);
  const fixed = fixedPatrolInfo(workflow, catalog);
  const needsRobot = isManagedPatrol(workflow);
  const ready = catalog.robots.filter(item => item.status === 'IDLE').length;
  const maps = fixed ? [fixed.mapId] : patrol ? [inputs.map_id].filter(Boolean) :
    variables.filter(field => field.kind === 'map').map(field => inputs[field.key]).filter(Boolean);
  const matchesMap = item => maps.every(id => id === item.currentMapId);
  const robot = catalog.robots.find(item => item.robotId === robotId);
  const integrate = useCallback(snapshot => {
    setMonitored(previous => previous?.jobId === snapshot.job.jobId ? newerJob(previous, snapshot.job) : previous);
    setTracked(previous => previous?.jobId === snapshot.job.jobId ? newerJob(previous, snapshot.job) : previous);
    setJobs(previous => previous.map(job => job.jobId === snapshot.job.jobId ? newerJob(job, snapshot.job) : job));
  }, []);
  const operationSaved = useCallback(() => setRevision(value => value + 1), []);
  const persist = value => {
    currentAttempt.current = value;
    if (mounted.current) setAttempt(value);
    if (value) sessionStorage.setItem(storageKey, JSON.stringify(value)); else sessionStorage.removeItem(storageKey);
  };
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    const linkedId = params.get('workflowId') || '';
    if (attempt || lock.current) return;
    const deliveryKind = catalog.deliveryTimeouts.kindById.get(linkedId);
    const selectedId = catalog.deliveryTimeouts.active[deliveryKind]?.workflow.workflowId || linkedId;
    if (selectedId !== linkedId) {
      const next = new URLSearchParams(params);
      next.set('workflowId', selectedId);
      setParams(next, { replace: true });
    }
    if (selectedId !== workflowId) setWorkflowId(selectedId);
  }, [params, attempt, workflowId, catalog.deliveryTimeouts, setParams]);

  useEffect(() => {
    let active = true;
    setLoading(true); setCatalogError('');
    Promise.all([allFacilityPages(workflowApi.listPublished), allFacilityPages(workflowApi.listRobots), allFacilityPages(facilityApi.listMaps), allFacilityPages(facilityApi.listEndpoints), allFacilityPages(facilityApi.listRooms)])
      .then(async ([workflows, robots, maps, endpoints, rooms]) => {
        // Optional group data must not block dispatch to individual endpoints.
        const [deliveryTimeouts, groupCatalog] = await Promise.all([
          loadDeliveryTimeoutWorkflows(workflowApi, { summaries: workflows }),
          workflows.some(isManagedPatrol)
            ? Promise.all([allFacilityPages(facilityApi.listEndpointGroups), allFacilityPages(facilityApi.listEndpointGroupMembers)])
                .then(([groups, members]) => ({ groups, members }))
                .catch(() => ({ groups: [], members: [], groupsUnavailable: true }))
            : {},
        ]);
        if (active) setCatalog({ workflows, robots, maps, endpoints, rooms, deliveryTimeouts, ...groupCatalog });
      })
      .catch(error => { if (active) setCatalogError(error.message); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => {
    let active = true;
    setDetail(null); setDetailError(''); setReview(false);
    if (inputWorkflowId.current !== workflowId) {
      inputWorkflowId.current = '';
      setInputs({}); setRooms({}); setJsonErrors({}); setErrors({});
    }
    if (!workflowId) { setDetailLoading(false); return; }
    setDetailLoading(true);
    dispatchApi.getWorkflow(workflowId).then(value => {
      if (!active) return;
      if (value?.workflow?.workflowId !== workflowId || value.workflow.status !== 'PUBLISHED' || value.workflow.acceptsNewJobs === false) throw new Error('Quy trình không còn nhận nhiệm vụ mới.');
      if (value.workflow.inputUiJson?.deliveryDraft?.runtimeReady === false) throw new Error(value.workflow.inputUiJson.deliveryDraft.notice || 'Quy trình giao hàng này chưa được tích hợp để chạy trên robot.');
      setDetail(value);
      if (inputWorkflowId.current !== workflowId) {
        const pending = currentAttempt.current;
        const restored = pending?.body.workflowId === workflowId;
        const initial = structuredClone(restored ? pending.body.inputTemplateJson : value.workflow.defaultInputsJson ?? {});
        setInputs(isPatrolDispatch(value.workflow) ? preparePatrolInputs(value.workflow, initial) : initial);
        inputWorkflowId.current = workflowId;
      }
    }).catch(error => { if (active) setDetailError(error.message); }).finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [workflowId, revision]);

  useEffect(() => {
    let active = true, reading = false;
    async function refresh() {
      if (reading) return;
      reading = true;
      try {
        const response = await operationsApi.listJobs({ page: 0, size: 12 });
        if (!Array.isArray(response?.content)) throw new Error('Chưa đọc được danh sách nhiệm vụ.');
        if (!active) return;
        setJobs(previous => {
          const known = new Map(previous.map(job => [job.jobId, job]));
          return response.content.map(job => newerJob(known.get(job.jobId), job));
        });
        setReceivedAt(new Date()); setJobsError('');
        const pending = currentAttempt.current;
        if (pending?.scheduleId) {
          const matching = response.content.find(job => job.scheduleId === pending.scheduleId) || (await allFacilityPages(p => operationsApi.listJobs({ ...p, workflowId: pending.body.workflowId, from: pending.createdAt }))).find(job => job.scheduleId === pending.scheduleId);
          if (matching && active) {
            setTracked(previous => newerJob(previous, matching));
            setMonitored(previous => !previous || previous.scheduleId === pending.scheduleId ? newerJob(previous, matching) : previous);
          }
        }
      } catch (error) { if (active) setJobsError(error.message); }
      finally { reading = false; }
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [revision, attempt?.scheduleId]);

  useEffect(() => {
    if (!review) return;
    const close = event => { if (event.key === 'Escape' && !lock.current) setReview(false); };
    const previous = document.activeElement;
    const dialog = document.getElementById('wd-review');
    const buttons = () => [...dialog.querySelectorAll('button:not(:disabled)')];
    const trap = event => {
      if (event.key !== 'Tab') return;
      const items = buttons(), first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    buttons()[0]?.focus(); document.addEventListener('keydown', close); dialog.addEventListener('keydown', trap);
    return () => { document.removeEventListener('keydown', close); dialog.removeEventListener('keydown', trap); previous?.focus(); };
  }, [review]);

  function selectWorkflow(id) {
    if (lock.current || attempt) return;
    setPickerOpen(false);
    if (workflowId === id) return;
    setWorkflowId(id); setRobotId('');
    const next = new URLSearchParams(params); next.set('workflowId', id); setParams(next, { replace: true });
  }
  function validate() {
    const next = fixed ? {} : dispatchInputErrors(workflow, inputs, catalog);
    if (fixed && !fixed.active) next.map_id = 'Bản đồ của tuyến này không còn hoạt động.';
    Object.keys(jsonErrors).forEach(key => { if (jsonErrors[key] !== undefined) next[key] = 'JSON chưa hợp lệ.'; });
    if (patrol) Object.assign(next, patrolInputErrors(workflow, inputs, catalog));
    if (needsRobot && !robotId) next.robot = 'Hãy chọn robot thực hiện tuần tra.';
    if (robotId && robot?.status !== 'IDLE') next.robot = 'Robot đã chọn chưa sẵn sàng.';
    else if (robot && !matchesMap(robot)) next.robot = 'Robot cần ở cùng bản đồ với nhiệm vụ.';
    setErrors(next);
    if (!Object.keys(next).length) return true;
    requestAnimationFrame(() => {
      const firstError = document.querySelector('.wd-config [aria-invalid=true], .wd-config .wd-field-error');
      firstError?.scrollIntoView({ block: 'nearest' });
    });
    return false;
  }
  const update = (variable, value, raw) => {
    setInputs(previous => updateDispatchValue(workflow, previous, variable, value));
    setJsonErrors(previous => ({ ...previous, [variable.key]: raw })); setErrors({});
    if (variable.kind === 'map') setRooms({});
  };
  async function submit() {
    if (lock.current || !canDispatch || getSession()?.account?.role !== 'ADMIN') return;
    if (!currentAttempt.current && (!workflow || !validate())) { setReview(false); return; }
    lock.current = true; setBusy(true);
    try {
      let value = currentAttempt.current;
      if (!value) {
        const catalogKind = catalog.deliveryTimeouts.kindById.get(workflow.workflowId);
        const kind = deliveryTimeoutKind(detail) || (catalog.deliveryTimeouts.active[catalogKind] ? catalogKind : null);
        if (kind) {
          const deliveryTimeouts = await loadDeliveryTimeoutWorkflows(workflowApi);
          const latest = deliveryTimeouts.active[kind]?.workflow;
          if (latest?.workflowId !== workflow.workflowId) {
            setCatalog(previous => ({ ...previous, deliveryTimeouts }));
            setReview(false);
            if (latest) {
              const next = new URLSearchParams(params);
              next.set('workflowId', latest.workflowId);
              setWorkflowId(latest.workflowId);
              setParams(next, { replace: true });
            }
            setRevision(previous => previous + 1);
            throw new Error(latest
              ? 'Quy trình giao hàng đã có phiên bản mới. Kiểm tra lại thông tin nhiệm vụ rồi điều phối.'
              : 'Chưa có phiên bản giao hàng có nhánh SOS đang nhận nhiệm vụ.');
          }
        }
        value = newDispatch(workflow, robotId, fixed ? {} : inputs, needsRobot ? priority.patrol : priority.value, crypto.randomUUID());
        persist(value); // Persist identity before any write, including before an uncertain response.
      }
      const saved = await resumeDispatch(value, dispatchApi, persist);
      if (mounted.current) { setReview(false); setRevision(previous => previous + 1); }
      if (saved.status === 'RETIRED') toast.info('Đã xử lý lượt gửi', 'Kiểm tra nhiệm vụ trong hàng đợi.');
      else toast.info('Đã gửi điều phối', 'Đang chờ máy chủ tạo nhiệm vụ.');
    } catch (error) { toast.error('Không thể gửi điều phối', error.message); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  async function abandon() {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try {
      const value = currentAttempt.current;
      const schedule = value.scheduleId ? await dispatchApi.get(value.scheduleId) : await dispatchApi.find(value.code);
      if (schedule && schedule.status !== 'PAUSED') throw new Error('Lượt này đã được kích hoạt. Theo dõi nhiệm vụ trước khi tạo lượt mới.');
      if (schedule) await operationsApi.retireSchedule(schedule.scheduleId);
      persist(null); setReview(false);
      toast.success('Đã hủy lượt chưa chạy');
    } catch (error) { toast.error('Không thể hủy lượt điều phối', error.message); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  }
  function nextDispatch() {
    if (lock.current) return;
    try { persist(null); setTracked(null); setMonitored(null); setReview(false); setRevision(value => value + 1); }
    catch (error) { toast.error('Không thể mở lượt điều phối mới', error.message); }
  }
  const submitted = attempt && ['ACTIVE', 'RETIRED'].includes(attempt.status);
  const disabled = busy || !!attempt;
  const formLocked = disabled || loading || !!catalogError;
  const jobLink = job => '/admin/live-operations?jobId=' + encodeURIComponent(job.jobId);
  const renderValue = (variable, value) => {
    if (variable.kind === 'map') return catalog.maps.find(item => item.mapId === value)?.mapName || value;
    if (variable.kind === 'endpoint') return catalog.endpoints.find(item => item.endpointId === value)?.endpointName || value;
    if (typeof value === 'boolean') return value ? 'Có' : 'Không';
    return typeof value === 'object' ? JSON.stringify(value) : String(value ?? 'Chưa nhập');
  };
  const summary = review && workflow ? (fixed ? fixed.summary : patrol ? patrolSummary(workflow, inputs, catalog) :
    variables.filter(field => inputs[field.key] !== undefined).map(field => [field.label, renderValue(field, inputs[field.key])])) : [];
  const robotUnavailable = !ready || (needsRobot && !catalog.robots.some(item => item.status === 'IDLE' && matchesMap(item)));
  const changeButton = <button className="wd-button wd-change" disabled={formLocked} aria-haspopup="dialog"
    onClick={() => setPickerOpen(true)}><Icon name="swap" />Đổi quy trình</button>;

  function monitor(job) {
    setMonitored(job);
    requestAnimationFrame(() => document.getElementById('wd-monitor')?.scrollIntoView({
      block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    }));
  }

  return <section className="wd-page">
    <DispatchHeading ready={ready} total={catalog.robots.length} loading={loading} failed={!!catalogError}
      onRefresh={() => setRevision(value => value + 1)} locked={busy || !!attempt && !submitted} />
    {catalogError && <div className="wd-error" role="alert">
      Không tải được danh mục: {catalogError}
      <button className="wd-button" onClick={() => setRevision(value => value + 1)}>Thử lại</button>
    </div>}
    {!canDispatch && <p className="wd-error" role="alert">Đăng nhập tài khoản quản trị viên để điều phối robot.</p>}
    {attempt && <section className="wd-pending" aria-label="Lượt điều phối hiện tại">
      <div>
        <span>{tracked ? 'Nhiệm vụ đã tạo' : submitted ? 'Đã gửi điều phối' : 'Yêu cầu chưa hoàn tất'}</span>
        <h2>{attempt.workflowName}</h2>
        <p>{tracked ? `${tracked.jobCode} · ${robotLabel(catalog.robots.find(item => item.robotId === tracked.robotId))}` :
          submitted ? 'Đang chờ máy chủ tạo nhiệm vụ.' : 'Yêu cầu đã lưu. Bạn có thể tiếp tục lượt này mà không cần tạo lại.'}</p>
        {tracked && <Badge status={tracked.status} />}
      </div>
      <div className="wd-actions">
        {tracked && <Link className="wd-button primary" to={jobLink(tracked)}>Theo dõi & điều khiển ↗</Link>}
        {submitted || tracked ? <button className="wd-button" disabled={busy} onClick={nextDispatch}>Tạo lượt điều phối mới</button> : <>
          <button className="wd-button primary" disabled={busy || !canDispatch} onClick={submit}>
            {busy ? 'Đang kiểm tra…' : 'Tiếp tục yêu cầu này'}
          </button>
          <button className="wd-button" disabled={busy || !canDispatch} onClick={abandon}>Hủy lượt chưa chạy</button>
        </>}
      </div>
    </section>}
    {monitored && <section id="wd-monitor" className="lo-page wd-inline-monitor" aria-label="Điều khiển nhiệm vụ tại đây">
      <div className="wd-monitor-title">
        <h3><Icon name="activity" />Theo dõi & điều khiển nhiệm vụ</h3>
        <Link to={jobLink(monitored)}>Mở vận hành đầy đủ ↗</Link>
        <button className="wd-button" aria-label="Đóng theo dõi" onClick={() => setMonitored(null)}><Icon name="close" /></button>
      </div>
      <JobDetail key={monitored.jobId} job={monitored} catalogs={{ ...catalog, requests: [] }} role="ADMIN" auto
        manualRevision={revision} integrate={integrate} onSaved={operationSaved} />
    </section>}
    <div className={'wd-layout' + (workflowId ? ' wd-has-selection' : '')}>
      <WorkflowPicker catalog={catalog} workflowId={workflowId} loading={loading} failed={!!catalogError}
        disabled={disabled} onSelect={selectWorkflow} open={pickerOpen} onClose={() => setPickerOpen(false)} />
      <section className="wd-panel wd-config" aria-label="Cấu hình nhiệm vụ">
        {detailLoading ? <p className="wd-empty" role="status">Đang tải thông tin quy trình…</p> :
          detailError ? <div className="wd-empty"><div className="wd-error" role="alert">{detailError}</div>{changeButton}</div> :
          workflow ? <>
            <header className="wd-selected-title">
              <ServiceIcon type={workflow.serviceType} />
              <div>
                <h2>{workflow.workflowName} <small className="wd-version" title={workflow.workflowCode}>v{workflow.versionNo}</small></h2>
                {workflow.description && <p>{patrol && workflow.description === 'Patrol with 3..11 destinations and continuous fall monitoring'
                  ? 'Tuần tra từ 3 đến 11 điểm và theo dõi té ngã.' : workflow.description}</p>}
              </div>
              {changeButton}
            </header>
            <div className="wd-assignment">
              <label>{needsRobot ? 'Robot tuần tra' : 'Robot ưu tiên'}
                <span className="wd-control">
                  <Icon name="robot" />
                  <select aria-label={needsRobot ? 'Robot tuần tra' : 'Robot ưu tiên'} value={robotId} disabled={formLocked}
                    aria-invalid={!!errors.robot} onChange={event => { setRobotId(event.target.value); setErrors({}); }}>
                    <option value="">{needsRobot ? 'Chọn robot tuần tra' : 'Tự động phân robot'}</option>
                    {catalog.robots.map(item => <option key={item.robotId} value={item.robotId}
                      disabled={item.status !== 'IDLE' || !matchesMap(item)}>
                      {robotLabel(item)} · {item.status === 'IDLE' && !matchesMap(item) ? 'Khác bản đồ' : robotStatus[item.status] || item.status}
                    </option>)}
                  </select>
                </span>
              </label>
              <label>Mức ưu tiên
                <select aria-label="Mức ưu tiên" value={priority.value} disabled={disabled}
                  onChange={event => setPriority(priorityLevels.find(level => level.value === Number(event.target.value)))}>
                  {priorityLevels.map(level => <option key={level.value} value={level.value}>{level.label}</option>)}
                </select>
              </label>
            </div>
            {errors.robot && <small className="wd-field-error" role="alert">{errors.robot}</small>}
            {!formLocked && robotUnavailable && <p className="wd-notice" role="status"><Icon name="info" />
              {!needsRobot ? 'Chưa có robot sẵn sàng. Hệ thống sẽ kiểm tra lại khi phân công.' :
                ready ? 'Chưa có robot sẵn sàng trên bản đồ này.' : 'Chưa có robot sẵn sàng. Hãy làm mới để chọn robot tuần tra.'}
            </p>}
            {patrol && catalog.groupsUnavailable && <p className="wd-notice"><Icon name="info" />Chưa tải được nhóm điểm. Bạn vẫn có thể chọn từng điểm.</p>}
            {fixed ? <>
              <h3>Tuyến tuần tra cố định</h3>
              <div className="wd-assignment">
                {fixed.summary.map(([label, value]) => <label key={label}>{label}<input readOnly value={value} /></label>)}
              </div>
              {errors.map_id && <small role="alert" className="wd-field-error">{errors.map_id}</small>}
            </> : patrol ? <PatrolDispatchInputs key={workflow.workflowId} workflow={workflow} values={inputs} catalog={catalog}
              errors={errors} disabled={formLocked} onUpdate={next => { setInputs(next); setErrors({}); }} /> : <>
              {variables.length > 0 && <div className="wd-fields-heading">
                <h3>Thông tin nhiệm vụ</h3>
                {variables.some(field => field.required) && <span>* Trường bắt buộc</span>}
              </div>}
              <DispatchInputs workflow={workflow} values={inputs} rooms={rooms} setRooms={setRooms} catalog={catalog}
                errors={errors} jsonErrors={jsonErrors} onChange={update} disabled={formLocked} />
            </>}
            <footer className="wd-form-footer">
              <p><Icon name="info" />Kiểm tra trước khi gửi.</p>
              <button className="wd-button primary" disabled={formLocked || !canDispatch}
                onClick={() => { if (validate()) setReview(true); }}>Xem lại & điều phối <span>→</span></button>
            </footer>
          </> : <div className="wd-empty wd-start">
            <div className="wd-rover"><BrandMark /></div>
            <h2>Chọn quy trình để bắt đầu</h2>
            <p>Chọn một quy trình bên trái để thiết lập robot, mức ưu tiên và thông tin nhiệm vụ.</p>
          </div>}
      </section>
    </div>
    <RecentJobs jobs={jobs} catalog={catalog} receivedAt={receivedAt} error={jobsError} onMonitor={monitor} activeId={monitored?.jobId} />
    {review && workflow && <div className="wd-modal-backdrop">
      <section className="wd-modal" id="wd-review" role="dialog" aria-modal="true" aria-labelledby="wd-review-title">
        <h2 id="wd-review-title">Xác nhận điều phối</h2>
        <div className="wd-review-name"><ServiceIcon type={workflow.serviceType} />{workflow.workflowName}</div>
        <dl>
          <div><dt>{needsRobot ? 'Robot tuần tra' : 'Robot ưu tiên'}</dt><dd>{robot ? robotLabel(robot) : 'Tự động phân robot'}</dd></div>
          <div><dt>Mức ưu tiên</dt><dd>{priority.label}</dd></div>
          {summary.map(([label, value], index) => <div key={index}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <p>Mỗi lần xác nhận tạo một lượt chạy.{!needsRobot && robot && ' Hệ thống có thể phân robot khác nếu robot ưu tiên không còn phù hợp.'}</p>
        <footer>
          <button className="wd-button" disabled={busy || !!attempt} onClick={() => setReview(false)}>Quay lại</button>
          <button className="wd-button primary" disabled={busy || !canDispatch || !!attempt} onClick={submit}>
            {busy ? 'Đang gửi…' : 'Xác nhận điều phối'}
          </button>
          {attempt && !busy && <button className="wd-button" onClick={() => setReview(false)}>Xem trạng thái yêu cầu</button>}
        </footer>
      </section>
    </div>}
  </section>;
}
