import RerunJob from './RerunJob.jsx';
import { JobAction, patrolControlState } from '../patrol/PatrolJobMonitor.jsx';
import WorkflowFailurePanel from './WorkflowFailurePanel.jsx';
import PatrolCheckpointProgress from '../../../features/patrol/components/PatrolCheckpointProgress.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { callBackend, readCatalog } from '../../../shared/api/contractRequest.js';
import { canUse, operations } from '../../../shared/api/contract.js';
import { getSession } from '../../../shared/session/session.js';
import { readOpenJobs } from '../../../features/operations/liveOperationsData.js';
import { resources } from '../../../features/admin/workspace/workspaceCatalog.js';
import { vi } from '../../../shared/i18n/vi.js';
import { ACTIVE_STATUSES, CANCEL_RECOVER, JOB_GROUPS, TERMINAL_STATUSES, allowedJobActions, assertJobAction, cancelRecoveryLabel, confirmationBlock, dataFreshness, filterJobs, groupForJob, jobPresentation, jobProblem, newerJob, operationSummary, requiresCargoCheck, selectedStep, statusInfo } from '../../../features/operations/liveOperations.js';
import { OperationDialog } from '../resources/OperationDialog.jsx';
import RecordDetails from '../resources/RecordDetails.jsx';
import { EventDetails, StepDetails } from './OperationDetails.jsx';
import JobTechnicalPanel from './JobTechnicalPanel.jsx';
import RecoveryPanel from './RecoveryPanel.jsx';
import '../../../features/operations/operationsWorkspace.css';
import RobotMonitor from './RobotMonitor.jsx';
import { useJobFeed } from '../../../features/operations/useJobFeed.js';
import Icon from './OperationsIcon.jsx';
import './operationsDesign.css';

const jobResource = resources.find(resource => resource.id === 'jobs');
const PAGE_SIZE = 12;
const emptyCatalogs = { robots: [], workflows: [], requests: [], endpoints: [] };
const stamp = value => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : 'Chưa ghi nhận';
const label = value => vi(value || 'Chưa ghi nhận');
const stepTitle = step => label(step.stepTypeSnapshot || step.stepCodeSnapshot);
const eventTitles = { JOB_CREATED: 'Công việc được tạo', JOB_QUEUED: 'Đưa vào hàng đợi', JOB_STARTED: 'Bắt đầu công việc', JOB_SUCCEEDED: 'Công việc hoàn tất', JOB_FAILED: 'Công việc thất bại', JOB_CANCELLED: 'Công việc đã hủy', CANCEL_REQUESTED: 'Đã yêu cầu hủy', STEP_STARTED: 'Bắt đầu bước', STEP_SUCCEEDED: 'Bước hoàn tất', STEP_FAILED: 'Bước thất bại', STEP_SELECTED: 'Chọn bước thực thi', JOB_RECONCILED: 'Đã đối soát công việc', RECOVERY_REQUIRED: 'Cần đối soát phục hồi' };

function Badge({ status }) {
  const info = statusInfo(status);
  return <span className={`lo-badge lo-${info.tone}`}><i />{info.label}</span>;
}

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  return now;
}

function useRefreshTick(auto, revision) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick(value => value + 1); }, 15000);
    return () => clearInterval(timer);
  }, [auto]);
  return `${revision}:${tick}`;
}

function Freshness({ receivedAt, failed, auto, title }) {
  const now = useNow();
  const { ageSeconds, stale } = dataFreshness(receivedAt, now, failed);
  return <div className={`lo-data-age ${stale || !auto ? 'is-stale' : ''}`} role="status"><i /><span>{title && `${title} · `}{stale ? 'Dữ liệu chưa cập nhật' : 'Đã nhận từ máy chủ'}{ageSeconds != null && ` · ${ageSeconds < 60 ? `${ageSeconds} giây` : `${Math.floor(ageSeconds / 60)} phút`} trước`}{!auto && ' · Tự cập nhật đang tắt'}</span></div>;
}

function RobotContact({ robotId, refreshTick }) {
  const [robot, setRobot] = useState(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    setRobot(null); setFailed(false);
  }, [robotId]);
  useEffect(() => {
    if (!robotId) return;
    const controller = new AbortController();
    callBackend('GET /api/v1/robots/{id}', { path: { id: robotId } }, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) { setRobot(value); setFailed(false); } }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [robotId, refreshTick]);
  if (!robotId) return null;
  return <p className="lo-robot-contact">{failed ? 'Chưa cập nhật được thông tin kết nối robot.' : robot?.status ? `Robot theo máy chủ: ${vi(robot.status)}.` : 'Chưa có trạng thái kết nối robot.'} {robot?.lastHeartbeatAt ? `Heartbeat cuối: ${stamp(robot.lastHeartbeatAt)}.` : 'Chưa có thời điểm heartbeat.'} Mất cập nhật không xác nhận robot đã dừng.</p>;
}

const emptyFilters = { search: '', robotId: '', workflowId: '', from: '', to: '' };

function operationsView(params, { view, group, status, jobId }) {
  const search = new URLSearchParams(params);
  for (const key of ['view', 'group', 'status', 'jobId']) search.delete(key);
  if (view === 'jobs') search.set('view', 'jobs');
  if (group) search.set('group', group);
  if (status) search.set('status', status);
  if (jobId) search.set('jobId', jobId);
  const query = search.toString();
  return { search: query ? `?${query}` : '', hash: '' };
}

export default function LiveOperationsPage() {
  const role = getSession()?.account?.role;
  const [routeParams] = useSearchParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const linkedJobId = routeParams.get('jobId');
  const view = linkedJobId ? 'detail' : routeParams.get('view') === 'jobs' ? 'jobs' : 'monitor';
  const viewKey = linkedJobId ? `detail:${linkedJobId}` : view;
  const requestedGroup = JOB_GROUPS.find(item => item.id === routeParams.get('group'));
  const group = requestedGroup || JOB_GROUPS[0];
  const requestedStatus = routeParams.get('status');
  const status = group.statuses.includes(requestedStatus) ? requestedStatus : '';
  const [monitorVisited, setMonitorVisited] = useState(view === 'monitor');
  const activeView = useRef(null);
  const lastView = useRef(null);
  const [openedId, setOpenedId] = useState(linkedJobId);
  const [jobs, setJobs] = useState([]), [catalogs, setCatalogs] = useState(emptyCatalogs);
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState(''), [catalogWarning, setCatalogWarning] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null), [auto, setAuto] = useState(true), [revision, setRevision] = useState(0);
  const [filters, setFilters] = useState(emptyFilters), [page, setPage] = useState(0), [toast, setToast] = useState('');
  const [cancelJobId, setCancelJobId] = useState(null);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const knownJobs = useRef(jobs), lastFullLoad = useRef(0);
  knownJobs.current = jobs;
  const [historyUpdatedAt, setHistoryUpdatedAt] = useState(null);

  useEffect(() => {
    if (view === 'monitor') setMonitorVisited(true);
    if (linkedJobId) setOpenedId(linkedJobId);
    setCancelJobId(pending => pending === linkedJobId ? pending : null);
    setToast('');
  }, [view, linkedJobId]);

  useEffect(() => {
    const changedView = lastView.current !== viewKey;
    lastView.current = viewKey;
    if (view === 'monitor' && hash === '#live-map') {
      document.getElementById('live-map')?.scrollIntoView({ block: 'start' });
    } else if (changedView) {
      window.scrollTo(0, 0);
      activeView.current?.focus({ preventScroll: true });
    }
  }, [view, viewKey, hash]);

  useEffect(() => {
    const controller = new AbortController();
    const sources = { robots: 'GET /api/v1/robots', workflows: 'GET /api/v1/workflows/published', requests: 'GET /api/v1/service-requests', endpoints: 'GET /api/v1/endpoints' };
    Promise.allSettled(Object.values(sources).map(key => readCatalog(key, { signal: controller.signal }))).then(results => {
      if (controller.signal.aborted) return;
      setCatalogs(previous => Object.fromEntries(Object.keys(sources).map((key, index) => [key, results[index].status === 'fulfilled' ? results[index].value : previous[key]])));
      setCatalogWarning(results.some(result => result.status === 'rejected') ? 'Một số tên robot, quy trình hoặc điểm đến chưa tải được. Công việc vẫn được hiển thị theo mã.' : '');
    });
    return () => controller.abort();
  }, [catalogRevision]);

  useEffect(() => {
    const controller = new AbortController(); let timer;
    const load = async (first = false) => {
      if (first) setLoading(true);
      try {
        const full = first || Date.now() - lastFullLoad.current >= 60000;
        const next = full ? await readCatalog('GET /api/v1/jobs', { signal: controller.signal }) : await readOpenJobs(knownJobs.current, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setJobs(previous => {
          const known = new Map(previous.map(job => [job.jobId, job]));
          return next.map(job => newerJob(known.get(job.jobId), job));
        });
        setLoadError(''); setUpdatedAt(Date.now());
        if (full) { lastFullLoad.current = Date.now(); setHistoryUpdatedAt(Date.now()); }
      } catch (error) { if (!controller.signal.aborted) setLoadError(error.message || 'Không tải được công việc.'); }
      finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          if (auto) timer = setTimeout(() => { if (document.visibilityState === 'visible') load(); else timer = setTimeout(() => load(), 15000); }, 15000);
        }
      }
    };
    load(true);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [revision, auto]);

  const integrate = useCallback(detail => {
    if (!detail?.job?.jobId) return;
    setJobs(previous => previous.map(job => job.jobId === detail.job.jobId ? newerJob(job, detail.job) : job));
  }, []);
  const filtered = useMemo(() => filterJobs(jobs, { ...filters, group: group.id, status }, catalogs), [jobs, group, filters, status, catalogs]);
  const counts = Object.fromEntries(JOB_GROUPS.map(item => [item.id, jobs.filter(job => groupForJob(job) === item.id).length]));
  const metrics = [
    { label: 'Đang hoạt động', count: counts.active, icon: 'activity', tone: 'blue', group: 'active' },
    { label: 'Chờ điều phối', count: jobs.filter(job => job.status === 'QUEUED').length, icon: 'time', tone: 'amber', group: 'active', status: 'QUEUED' },
    { label: 'Cần xử lý', count: counts.attention, icon: 'alert', tone: 'red', group: 'attention' },
    { label: 'Đã kết thúc', count: counts.history, icon: 'check', tone: 'green', group: 'history' },
  ];
  const selected = linkedJobId && (jobs.find(job => job.jobId === linkedJobId) || { jobId: linkedJobId });
  const hasFilters = Boolean(status || Object.values(filters).some(Boolean));
  const listAddress = operationsView(routeParams, { view: 'jobs', group: requestedGroup?.id, status });
  const monitorAddress = operationsView(routeParams, { view: 'monitor', group: requestedGroup?.id, status });
  const jobAddress = (jobId, groupId = group.id) => operationsView(routeParams, { view: 'detail', group: groupId, status: groupId === group.id ? status : '', jobId });
  const chooseGroup = (nextGroup, nextStatus = '') => {
    setPage(0);
    navigate(operationsView(routeParams, { view: 'jobs', group: nextGroup, status: nextStatus }), { replace: view === 'jobs' });
  };
  const setFilter = (key, value) => {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(0);
  };
  const resetFilters = () => { setFilters(emptyFilters); chooseGroup(group.id); };
  const showJob = (job, nextView, cancel = false) => {
    const nextGroup = groupForJob(job);
    const currentJobs = jobs.map(item => item.jobId === job.jobId ? job : item);
    const index = filterJobs(currentJobs, { group: nextGroup }, catalogs).findIndex(item => item.jobId === job.jobId);
    setFilters(emptyFilters);
    setPage(Math.max(0, Math.floor(index / PAGE_SIZE)));
    if (cancel) setCancelJobId(job.jobId);
    navigate(operationsView(routeParams, { view: nextView, group: nextGroup, jobId: nextView === 'detail' ? job.jobId : null }));
  };
  const refresh = () => { setRevision(value => value + 1); setCatalogRevision(value => value + 1); };
  const receivedAt = view === 'jobs' && group.id === 'history' ? historyUpdatedAt : updatedAt;
  const recent = view === 'jobs' && group.id !== 'history' && !hasFilters && !filtered.length
    ? filterJobs(jobs, { group: 'history' }, catalogs).slice(0, 3) : [];

  return <section className="lo-page" aria-label="Theo dõi công việc robot">
    <header className="lo-workspace-bar">
      <nav className="lo-views" aria-label="Màn hình vận hành">
        <Link to={monitorAddress} aria-current={view === 'monitor' ? 'page' : undefined}><Icon name="map" />Giám sát robot</Link>
        <Link to={listAddress} aria-label="Công việc" aria-description={counts.attention ? `${counts.attention} công việc cần xử lý` : undefined} aria-current={view !== 'monitor' ? 'page' : undefined}>
          <Icon name="list" />Công việc{counts.attention > 0 && <span className="lo-view-count" aria-hidden="true">{counts.attention}</span>}
        </Link>
      </nav>
      <div className="lo-header-actions">
        {view !== 'detail' && <Freshness receivedAt={receivedAt} failed={!!loadError} auto={auto} title={view === 'jobs' && group.id === 'history' ? 'Lịch sử' : 'Công việc'} />}
        <label className="lo-auto"><input type="checkbox" checked={auto} onChange={event => setAuto(event.target.checked)} /><span>Tự cập nhật</span></label>
        <button type="button" className="lo-button" onClick={refresh} disabled={loading}><Icon name="refresh" className={loading ? 'lo-spin' : ''} />Làm mới</button>
      </div>
    </header>
    {loadError && <div className="lo-notice lo-notice-error" role="alert"><Icon name="alert" /><div><strong>Không thể làm mới công việc</strong><p>{loadError}{updatedAt ? ' Dữ liệu bên dưới là lần tải thành công gần nhất.' : ''}</p></div><button type="button" className="lo-button" onClick={refresh}>Thử lại</button></div>}
    {catalogWarning && <div className="lo-notice lo-notice-warning"><Icon name="alert" /><p>{catalogWarning}</p><button type="button" className="lo-text-button" onClick={() => setCatalogRevision(value => value + 1)}>Tải lại tên</button></div>}
    {toast && <div className="lo-notice lo-notice-success" role="status"><Icon name="check" /><p>{toast}</p><button type="button" className="lo-text-button" onClick={() => setToast('')}>Đóng</button></div>}
    {(view === 'monitor' || monitorVisited) && <section className="lo-monitor-view" aria-label="Giám sát robot" hidden={view !== 'monitor'} tabIndex={-1} ref={view === 'monitor' ? activeView : null}>
      <div className="lo-metrics" aria-label="Tổng quan công việc">
        {metrics.map(metric => <button type="button" key={metric.group + (metric.status || '')} className={`lo-metric lo-metric-${metric.tone}`} onClick={() => { setFilters(emptyFilters); chooseGroup(metric.group, metric.status); }}>
          <span className="lo-metric-icon"><Icon name={metric.icon} /></span>
          <span className="lo-metric-value"><span className="lo-metric-label">{metric.label}</span><strong>{updatedAt ? metric.count : '—'}</strong></span>
          <Icon name="arrow" className="lo-metric-arrow" />
        </button>)}
      </div>
      <RobotMonitor role={role} jobs={jobs} catalogs={catalogs} auto={auto} revision={revision} onJobDetail={integrate}
        onOpen={job => showJob(job, 'detail')} onCancel={job => showJob(job, 'detail', true)} />
    </section>}
    {view === 'jobs' && <section className="lo-board lo-directory" aria-labelledby="lo-directory-title" tabIndex={-1} ref={activeView}>
      <JobDirectory filtered={filtered} catalogs={catalogs} counts={counts} group={group} status={status} filters={filters} hasFilters={hasFilters}
        page={page} setPage={setPage} openedId={openedId} jobAddress={jobAddress} recent={recent} loadError={loadError && !updatedAt}
        loading={loading && !updatedAt} chooseGroup={chooseGroup} setFilter={setFilter} resetFilters={resetFilters} />
    </section>}
    {selected && <div className="lo-detail-view" tabIndex={-1} ref={activeView}>
      <JobDetail fullPage key={linkedJobId} job={selected} catalogs={catalogs} role={role} auto={auto} originGroup={requestedGroup?.id}
        backToList={job => operationsView(routeParams, { view: 'jobs', group: requestedGroup?.id || groupForJob(job), status })}
        onShowGroup={job => showJob(job, 'jobs')} manualRevision={revision} integrate={integrate}
        cancelJobId={cancelJobId} onCancelHandled={() => setCancelJobId(null)}
        onSaved={message => { setToast(message); setRevision(value => value + 1); }} />
    </div>}
  </section>;
}

function JobDirectory({ filtered, catalogs, counts, group, status, filters, hasFilters, page, setPage, openedId, jobAddress, recent, loadError, loading, chooseGroup, setFilter, resetFilters }) {
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const emptyTitle = group.id === 'active' ? 'Hiện không có công việc đang hoạt động' : group.id === 'attention' ? 'Không có công việc cần xử lý' : 'Chưa có lịch sử công việc';
  return <>
    <h2 id="lo-directory-title">Danh sách công việc</h2>
    <div className="lo-board-controls">
      <div className="lo-board-toolbar">
        <nav className="lo-groups" aria-label="Nhóm công việc">{JOB_GROUPS.map(item => <button type="button" key={item.id} aria-pressed={group.id === item.id} className={group.id === item.id ? 'is-active' : ''} onClick={() => chooseGroup(item.id)}>{item.label}<span>{counts[item.id]}</span></button>)}</nav>
      </div>
      <div className="lo-filters">
        <label className="lo-search"><Icon name="search" /><input aria-label="Tìm công việc" placeholder="Tìm theo tên, mã công việc hoặc robot" value={filters.search} onChange={event => setFilter('search', event.target.value)} /></label>
        <select aria-label="Lọc trạng thái công việc" value={status} onChange={event => chooseGroup(group.id, event.target.value)}><option value="">Tất cả trạng thái</option>{group.statuses.map(value => <option key={value} value={value}>{statusInfo(value).label}</option>)}</select>
        <select aria-label="Lọc robot" value={filters.robotId} onChange={event => setFilter('robotId', event.target.value)}><option value="">Tất cả robot</option>{catalogs.robots.map(robot => <option key={robot.robotId} value={robot.robotId}>{robot.robotName || robot.robotCode || robot.robotId}</option>)}</select>
        {hasFilters && <button type="button" className="lo-text-button" onClick={resetFilters}>Xóa bộ lọc</button>}
      </div>
      <details className="lo-advanced-filters">
        <summary>Lọc thêm theo quy trình và ngày{(filters.workflowId || filters.from || filters.to) && <span>Đang áp dụng</span>}</summary>
        <div>
          <label>Quy trình<select value={filters.workflowId} onChange={event => setFilter('workflowId', event.target.value)}><option value="">Tất cả quy trình</option>{catalogs.workflows.map(workflow => <option key={workflow.workflowId} value={workflow.workflowId}>{workflow.workflowName || workflow.workflowCode || workflow.workflowId}</option>)}</select></label>
          <label>Từ ngày<input type="date" value={filters.from} max={filters.to || undefined} onChange={event => setFilter('from', event.target.value)} /></label>
          <label>Đến ngày<input type="date" value={filters.to} min={filters.from || undefined} onChange={event => setFilter('to', event.target.value)} /></label>
        </div>
        {filters.from && filters.to && filters.from > filters.to && <p role="alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</p>}
      </details>
    </div>
    {loadError ? <div className="lo-empty-board"><div className="lo-empty"><span className="lo-empty-icon"><Icon name="alert" /></span><h3>Chưa tải được danh sách công việc</h3><p>Dùng nút Thử lại để tải danh sách.</p></div></div> : loading ? <div className="lo-loading" role="status"><span className="lo-spinner" />Đang tải công việc…</div> : !filtered.length ? <div className="lo-empty-board">
      <div className="lo-empty"><span className="lo-empty-icon"><Icon name={group.id === 'attention' ? 'check' : 'list'} /></span>
        <h3>{hasFilters ? 'Không có công việc phù hợp' : emptyTitle}</h3>
        {hasFilters && <p>Thử đổi điều kiện tìm kiếm hoặc xóa bộ lọc.</p>}
      </div>
      {recent.length > 0 && <section className="lo-recent">
        <header><h3>Lần thực thi gần đây</h3><button type="button" className="lo-text-button" onClick={() => chooseGroup('history')}>Xem lịch sử <Icon name="arrow" /></button></header>
        <div>{recent.map(job => <Link className="lo-recent-item" key={job.jobId} to={jobAddress(job.jobId, 'history')}><strong>{jobPresentation(job, catalogs).title}</strong><Badge status={job.status} /><small>{stamp(job.queuedAt)} · {job.jobCode || job.jobId}</small></Link>)}</div>
      </section>}
    </div> : <section className="lo-job-list lo-directory-list" aria-label="Kết quả công việc">
      <header><strong>{filtered.length} công việc</strong>{totalPages > 1 && <span>Trang {safePage + 1}/{totalPages}</span>}</header>
      <div className="lo-job-columns" aria-hidden="true"><span>Công việc</span><span>Robot</span><span>Điểm đến</span><span>Trạng thái</span><span>Vào hàng đợi</span></div>
      <ul className="lo-job-items">{visible.map(job => {
        const info = jobPresentation(job, catalogs);
        return <li key={job.jobId}><Link className={`lo-job-item${job.jobId === openedId ? ' is-selected' : ''}`} to={jobAddress(job.jobId)}>
          <span className="lo-job-name"><strong>{info.title}</strong><small>{job.jobCode || job.jobId}</small></span>
          <span className="lo-job-robot"><Icon name="robot" />{info.robot}</span>
          <span className="lo-job-target"><Icon name="pin" />{info.target || '—'}</span>
          <span className="lo-job-state"><Badge status={job.status} />{job.status === 'CANCELLED' && ['PENDING', 'RECOVERY_REQUIRED'].includes(job.stopStatus) && <span className="lo-card-attention">{job.stopStatus === 'PENDING' ? 'Chờ xác nhận dừng' : 'Cần đối soát dừng'}</span>}{(job.cancelRequestedAt || job.cancelCommandId) && !TERMINAL_STATUSES.includes(job.status) && <span className="lo-card-attention">Đang chờ hủy</span>}</span>
          <time dateTime={job.queuedAt || undefined}>{stamp(job.queuedAt)}</time>
          <Icon name="arrow" className="lo-job-arrow" />
        </Link></li>;
      })}</ul>
      {totalPages > 1 && <footer className="lo-pagination"><button type="button" className="lo-button" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} aria-label="Trang công việc trước">←</button><span>{safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} / {filtered.length}</span><button type="button" className="lo-button" disabled={safePage + 1 >= totalPages} onClick={() => setPage(safePage + 1)} aria-label="Trang công việc sau">→</button></footer>}
    </section>}
  </>;
}

export function JobDetail({ job: listJob, catalogs, role, auto, fullPage = false, originGroup, backToList, onShowGroup, manualRevision, integrate, onSaved, cancelJobId, onCancelHandled }) {
  const { detail, error, loading, receivedAt, liveStatus, accept: acceptFeed, refresh: refreshDetail } = useJobFeed(listJob, auto, manualRevision);
  const [tab, setTab] = useState('progress'), [action, setAction] = useState(null);
  const [resumePatrol, setResumePatrol] = useState(false);
  const [revealStep, setRevealStep] = useState(null);
  const [opening, setOpening] = useState(false), [actionError, setActionError] = useState('');
  const openingLock = useRef(false), actionController = useRef(null);
  useEffect(() => () => actionController.current?.abort(), []);
  useEffect(() => {
    if (!revealStep || tab !== 'progress') return;
    const element = document.getElementById(`lo-step-${listJob.jobId}-${revealStep.id}`);
    const details = element?.querySelector('details');
    if (details) details.open = true;
    element?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    details?.querySelector('summary')?.focus({ preventScroll: true });
  }, [revealStep, tab, listJob.jobId]);
  const current = useRef(null);
  current.current = detail;
  const accept = useCallback(next => {
    const merged = acceptFeed(next); if (merged) current.current = merged; return merged;
  }, [acceptFeed]);
  const job = listJob.status ? newerJob(detail?.job, listJob) : detail?.job || listJob;
  const currentGroup = groupForJob(job);
  const [initialGroup, setInitialGroup] = useState(currentGroup);
  useEffect(() => {
    if (!initialGroup && currentGroup) setInitialGroup(currentGroup);
  }, [initialGroup, currentGroup]);
  const previousGroup = originGroup || initialGroup;
  const movedGroup = fullPage && currentGroup && previousGroup && currentGroup !== previousGroup;
  const isTerminal = TERMINAL_STATUSES.includes(job.status);
  const refreshTick = useRefreshTick(auto && (!isTerminal || job.stopStatus === 'PENDING' || allowedJobActions(job, role, selectedStep(detail)).recover), manualRevision);
  const now = useNow();
  useEffect(() => { if (detail) integrate(detail); }, [detail, integrate]);
  const info = jobPresentation(job, catalogs), step = selectedStep(detail), permissions = allowedJobActions(job, role, step, now), problem = jobProblem(detail && { ...detail, job });
  const summary = operationSummary(job, step, now);
  const stopAction = cancelRecoveryLabel(job, role);
  const cargoCheck = requiresCargoCheck(job);
  const confirmationIssue = job.status === 'RUNNING' && step?.status === 'RUNNING' && ['AUTHENTICATE', 'HANDLE_PAYLOAD', 'INTERACT'].includes(step.stepTypeSnapshot) && step.resolvedInputsJson?.action !== 'SPEAK' ? confirmationBlock(job, role, step, now) : '';
  const activeTab = tab === 'recovery' && !permissions.recover ? 'progress' : tab;
  useEffect(() => { if (tab === 'recovery' && !permissions.recover) setTab('progress'); }, [tab, permissions.recover]);
  const steps = [...(detail?.steps || [])].sort((a, b) => (a.executionSequenceNo || 0) - (b.executionSequenceNo || 0));
  const completed = steps.filter(item => item.status === 'SUCCEEDED').length;
  const readActionDetail = async signal => {
    const fresh = await callBackend('GET /api/v1/jobs/{id}', { path: { id: job.jobId } }, { signal });
    if (signal?.aborted || fresh?.job?.jobId !== job.jobId) return null;
    return accept(fresh) || current.current;
  };
  const open = async (key, title, description) => {
    const op = operations[key];
    if (!canUse(op, role) || openingLock.current) return;
    openingLock.current = true; setOpening(true); setActionError('');
    const controller = new AbortController(); actionController.current = controller;
    try {
      const merged = await readActionDetail(controller.signal);
      if (controller.signal.aborted) return;
      assertJobAction(key, { ...detail, job }, merged, role);
      let robotChoices;
      if (key.endsWith('/assign-robot')) {
        const [robots, currentJobs] = await Promise.all([readCatalog('GET /api/v1/robots', { signal: controller.signal }), readCatalog('GET /api/v1/jobs', { signal: controller.signal })]);
        if (controller.signal.aborted) return;
        const occupied = new Set(currentJobs.filter(other => other.jobId !== job.jobId && [...ACTIVE_STATUSES, 'RECOVERY_REQUIRED'].includes(other.status)).map(other => other.robotId));
        robotChoices = { robotId: robots.filter(robot => robot.status === 'IDLE' && !occupied.has(robot.robotId)).map(robot => ({ value: robot.robotId, label: robot.robotName || robot.robotCode || robot.robotId })) };
      }
      if (!controller.signal.aborted) setAction({ op, title, description, snapshot: current.current, choiceOverrides: robotChoices,
        preset: key === CANCEL_RECOVER ? { reason: 'Hủy nhiệm vụ và kiểm tra trạng thái dừng trên Pi' } : undefined });
    } catch (cause) { if (!controller.signal.aborted) setActionError(cause.message || 'Không kiểm tra được trạng thái mới. Chưa gửi thao tác.'); }
    finally { if (!controller.signal.aborted) setOpening(false); openingLock.current = false; }
  };
  const openCancellation = () => {
    if (stopAction) return open(CANCEL_RECOVER, stopAction, 'Máy chủ sẽ kiểm tra lệnh dừng với robot và cập nhật kết quả tại đây.');
    if (permissions.cancel) return open('POST /api/v1/jobs/{id}/cancel', 'Hủy job', 'Nhập lý do hủy. Máy chủ sẽ cập nhật trạng thái công việc.');
  };
  useEffect(() => {
    if (cancelJobId !== listJob.jobId || loading || !detail || opening || action) return;
    onCancelHandled?.();
    void openCancellation();
  }, [cancelJobId, listJob.jobId, loading, detail, opening, action]);

  const beforeSubmit = async ({ body }) => {
    const merged = await readActionDetail();
    assertJobAction(action.op.key, action.snapshot, merged, role);
    if (action.op.path.endsWith('/assign-robot')) {
      const [robot, currentJobs] = await Promise.all([
        callBackend('GET /api/v1/robots/{id}', { path: { id: body.robotId } }),
        readCatalog('GET /api/v1/jobs'),
      ]);
      const occupied = currentJobs.some(other => other.jobId !== job.jobId && other.robotId === body.robotId && [...ACTIVE_STATUSES, 'RECOVERY_REQUIRED'].includes(other.status));
      if (robot.robotId !== body.robotId || robot.status !== 'IDLE' || occupied) throw Error('Robot không còn rảnh. Đóng biểu mẫu và tải lại danh sách robot.');
      assertJobAction(action.op.key, action.snapshot, current.current, role);
    }
  };
  const panelHandlesRecovery = job.beOrchestrated && ['RECOVERY_REQUIRED', 'FAILED', 'CANCELLED'].includes(job.status);
  const canCancel = !panelHandlesRecovery && (permissions.cancel || !!stopAction);
  const cargoShortcut = cargoCheck && permissions.recover && !panelHandlesRecovery;
  const canResumePatrol = role === 'ADMIN' && ['SUSPENDING', 'SUSPENDED'].includes(job.status) && patrolControlState({ ...detail, job }).resume;
  const hasActions = permissions.confirmStep || permissions.assignRobot || permissions.assignStaff || canCancel || canResumePatrol || cargoShortcut;
  const actionsDisabled = !!error || opening || !!action || resumePatrol;
  const freshness = <Freshness receivedAt={receivedAt} failed={!!error} auto={auto} title={fullPage ? undefined : 'Chi tiết công việc'} />;
  const live = liveStatus && <span className="lo-live-status" role="status"><i />{liveStatus}</span>;
  const contact = <RobotContact key={job.robotId || 'unassigned'} robotId={job.robotId} refreshTick={refreshTick} />;
  const executionStatus = summary && <section className={`lo-execution-status lo-execution-${summary.tone}`}>
    <strong>{summary.title}</strong><p>{summary.message}</p>
    {summary.elapsed && <small>Đã chờ / thực hiện: {summary.elapsed}{summary.timeout && ` · Thời gian chờ của bước: ${summary.timeout}`}</small>}
  </section>;
  const confirmationNotice = confirmationIssue && !(job.cancelRequestedAt || job.cancelCommandId) && <p className="lo-confirmation-block" role="status">{confirmationIssue}</p>;
  const facts = <dl className="lo-job-facts">
    <div><dt>Quy trình</dt><dd>{info.workflow}</dd></div>
    <div><dt>Yêu cầu liên quan</dt><dd>{info.requestCode || (job.serviceRequestId ? job.serviceRequestId.slice(0, 8) : 'Không có')}</dd></div>
    <div><dt>Vào hàng đợi</dt><dd>{stamp(job.queuedAt)}</dd></div>
    <div><dt>{isTerminal ? 'Kết thúc' : 'Bắt đầu'}</dt><dd>{stamp(isTerminal ? job.endedAt : job.startedAt)}</dd></div>
  </dl>;
  const instruction = permissions.confirmStep && <div className="lo-instruction">
    <strong>Bước đang chờ bạn xác nhận</strong>
    <p>{step.resolvedInputsJson?.message || step.resolvedInputsJson?.text || step.resolvedInputsJson?.prompt_key || step.stepCodeSnapshot}</p>
    {step.resolvedInputsJson?.items && <RecordDetails value={step.resolvedInputsJson.items} />}
  </div>;
  const taskContext = executionStatus || confirmationNotice || instruction;
  const actions = (hasActions || (isTerminal && !fullPage)) && <div className="lo-detail-actions">
    {canResumePatrol && <button type="button" className="lo-button lo-primary" disabled={actionsDisabled} onClick={() => setResumePatrol(true)}>Tiếp tục tuần tra</button>}
    {permissions.confirmStep && <button type="button" className="lo-button lo-primary" disabled={actionsDisabled} onClick={() => open(step.stepTypeSnapshot === 'AUTHENTICATE' ? 'POST /api/v1/jobs/{jobId}/auth-verifications' : 'POST /api/v1/job-steps/{id}/responses', 'Xác nhận bước hiện tại', 'Chỉ xác nhận sau khi đã thực hiện và kiểm tra yêu cầu của bước.')}>Xác nhận bước hiện tại</button>}
    {permissions.assignRobot && <button type="button" className="lo-button" disabled={actionsDisabled} onClick={() => open('POST /api/v1/jobs/{id}/assign-robot', 'Phân robot', 'Chọn robot đang rảnh. Máy chủ sẽ kiểm tra khả năng và điều kiện tiếp nhận quy trình.')}><Icon name="robot" />{job.robotId ? 'Đổi robot' : 'Phân robot'}</button>}
    {permissions.assignStaff && <button type="button" className="lo-button" disabled={actionsDisabled} onClick={() => open('POST /api/v1/jobs/{id}/assign-staff', 'Phân nhân viên', 'Chọn nhân viên phụ trách công việc này.')}>Phân nhân viên</button>}
    {cargoShortcut && <button type="button" className="lo-button lo-primary" disabled={actionsDisabled} onClick={() => setTab('recovery')}>Kiểm tra thùng hàng</button>}
    {canCancel && <button type="button" className="lo-button lo-danger" disabled={actionsDisabled} onClick={openCancellation}>{stopAction || 'Hủy job'}</button>}
    {isTerminal && !fullPage && !summary && !permissions.recover && <span className="lo-terminal-note"><Icon name="check" />Công việc đã kết thúc · chỉ xem kết quả và nhật ký</span>}
  </div>;

  return <article className={`lo-detail${fullPage ? ' lo-detail--full' : ''}`} aria-label="Chi tiết công việc">
    {fullPage && <nav className="lo-detail-path" aria-label="Vị trí công việc">
      <Link to={backToList(job)}><Icon name="arrow" />Quay lại danh sách</Link>
      <span aria-current="page">Chi tiết công việc</span>
    </nav>}
    <header className="lo-detail-header">
      <div className="lo-detail-identity">
        <div className="lo-detail-kicker">{job.status && <Badge status={job.status} />}<span>{job.jobCode || job.jobId}</span></div>
        <h3>{job.status ? info.title : 'Chi tiết công việc'}</h3>
        {job.status && <p><Icon name="robot" />{info.robot}{info.target && <><span className="lo-separator">→</span><Icon name="pin" />{info.target}</>}</p>}
      </div>
      {fullPage ? <div className="lo-detail-connection">
        {freshness}{live}
        {detail && !loading && !taskContext && actions}
      </div> : live}
    </header>
    {!fullPage && <>{freshness}{contact}</>}
    {movedGroup && <div className="lo-notice lo-notice-success" role="status"><p>Công việc đã đổi trạng thái sang {statusInfo(job.status).label.toLowerCase()}.</p><button type="button" className="lo-text-button" onClick={() => onShowGroup(job)}>{currentGroup === 'history' ? 'Xem trong lịch sử' : 'Mở nhóm hiện tại'}</button></div>}
    {opening && <p className="lo-action-check" role="status">Đang kiểm tra trạng thái mới trước khi mở thao tác…</p>}
    {actionError && <div className="lo-notice lo-notice-error" role="alert"><p>{actionError}</p><button className="lo-text-button" onClick={() => setActionError('')}>Đóng</button></div>}
    {error && <div className="lo-notice lo-notice-error" role="alert"><p>Không cập nhật được chi tiết: {error} Các thao tác tạm khóa.</p><button className="lo-text-button" onClick={refreshDetail}>Thử lại</button></div>}
    {loading ? <div className="lo-loading" role="status"><span className="lo-spinner" />Đang tải chi tiết…</div> : detail && <>
      {problem && <section className={`lo-problem ${problem.recovery ? 'lo-problem-attention' : 'lo-problem-compact'}`}><Icon name="alert" /><div><strong>{problem.recovery ? 'Cần xác minh trước khi tiếp tục điều phối' : 'Lượt chạy đã kết thúc do lỗi'}</strong><p>{problem.stepNumber && <span className="lo-failure-step">Bước {problem.stepNumber} · {problem.stepName}: </span>}<span>{problem.message}</span></p>{problem.recovery && <p>Kiểm tra robot và bằng chứng dừng trước khi đối soát. Đối soát không tự chạy lại công việc.</p>}{problem.stepId && <button className="lo-text-button lo-view-failed-step" onClick={() => { setTab('progress'); setRevealStep({ id: problem.stepId }); }}>Xem bước lỗi <span aria-hidden="true">→</span></button>}</div></section>}
      {role === 'ADMIN' && job.status === 'FAILED' && <RerunJob key={job.jobId} detail={{ ...detail, job }} workflow={catalogs.workflows?.find(item => item.workflowId === job.workflowId)} disabled={actionsDisabled} />}
      {panelHandlesRecovery && <WorkflowFailurePanel key={job.jobId} job={job} refreshTick={refreshTick} disabled={actionsDisabled} onSaved={onSaved}
        cancelLabel={stopAction || 'Hủy job'} onCancel={stopAction || permissions.cancel ? openCancellation : undefined}
        recoveryLabel={cargoCheck ? 'Kiểm tra thùng hàng' : undefined}
        onOpenRecovery={permissions.recover && (job.status === 'RECOVERY_REQUIRED' || cargoCheck) ? () => setTab('recovery') : undefined} />}
      {fullPage ? taskContext && <section className="lo-detail-task" aria-label="Trạng thái và thao tác">
        <div className="lo-task-context">{executionStatus}{confirmationNotice}{instruction}</div>
        {actions}
      </section> : <>{executionStatus}{confirmationNotice}{facts}{actions}{instruction}</>}
      <div className="lo-detail-grid">
        {fullPage && <aside className="lo-detail-context" aria-label="Thông tin công việc">
          <h4>Thông tin công việc</h4>
          {facts}
          {contact}
        </aside>}
        <div className="lo-detail-content">
      <nav className="lo-detail-tabs" aria-label="Nội dung công việc">{[['progress', 'Tiến trình'], ['events', 'Nhật ký sự kiện'], ...(permissions.recover ? [['recovery', 'Xử lý phục hồi']] : []), ['technical', 'Thông tin kỹ thuật']].map(([id, title]) => <button key={id} className={activeTab === id ? 'is-active' : ''} aria-pressed={activeTab === id} onClick={() => setTab(id)}>{title}</button>)}</nav>
      {activeTab === 'progress' && <section className="lo-progress"><header><div><h4>Các bước đã ghi nhận</h4><p>{steps.length ? `${completed}/${steps.length} lượt bước thành công${step && !isTerminal ? ` · Hiện tại: ${stepTitle(step)}` : ''}` : 'Chưa có bước thực thi.'}</p></div></header>{steps.length > 0 && <>
        <div className="lo-step-counts" aria-label="Thống kê lượt bước">{[
          ['Thành công', steps.filter(item => item.status === 'SUCCEEDED').length],
          ['Đang thực hiện', steps.filter(item => ['RUNNING', 'RETRYING'].includes(item.status)).length],
          ['Chưa thực hiện', steps.filter(item => item.status === 'PENDING').length],
          ['Lỗi / quá hạn', steps.filter(item => ['FAILED', 'TIMED_OUT', 'RECOVERY_REQUIRED'].includes(item.status)).length],
        ].map(([title, count]) => <div key={title}><strong>{count}</strong><span>{title}</span></div>)}</div>
        <p className="lo-progress-caption">Số lượt bước đã ghi nhận, gồm cả lần thử lại; không biểu thị phần trăm hoàn thành quy trình.</p>
        {Array.isArray(job.inputJson?.checkpoints) ? <PatrolCheckpointProgress detail={{ ...detail, job }} catalog={catalogs} /> : (<ol className="lo-steps">{steps.map((item, index) => <li id={`lo-step-${job.jobId}-${item.jobStepId}`} key={item.jobStepId || index} className={`lo-step lo-step-${statusInfo(item.status).tone} ${item.jobStepId === job.selectedJobStepId && !isTerminal ? 'is-current' : ''}`}><span className="lo-step-number">{item.status === 'SUCCEEDED' ? <Icon name="check" /> : index + 1}</span><div><div className="lo-step-heading"><strong>{stepTitle(item)}</strong><Badge status={item.status} /></div><small>{[item.attemptNo > 1 ? `Lần thử ${item.attemptNo}` : null, item.startedAt ? stamp(item.startedAt) : null].filter(Boolean).join(' · ')}</small><details><summary>Thông tin bước</summary><StepDetails step={item} catalogs={catalogs} /></details></div></li>)}</ol>)}</>}</section>}
      {activeTab === 'events' && <JobEvents jobId={job.jobId} steps={steps} revision={isTerminal ? manualRevision : refreshTick} />}
      {activeTab === 'recovery' && permissions.recover && <RecoveryPanel detail={{ ...detail, job }} refreshTick={refreshTick} onDetail={accept} getLatestDetail={() => current.current} onSaved={onSaved} role={role} disabled={!!error} />}
      {activeTab === 'technical' && <JobTechnicalPanel detail={{ ...detail, job }} catalogs={catalogs} />}
        </div>
      </div>
    </>}
    {resumePatrol && detail && <JobAction kind="resume" detail={{ ...detail, job }} canAct={!error && canResumePatrol} onClose={() => setResumePatrol(false)} onSaved={message => { setResumePatrol(false); onSaved(message); }} />}
    {action && <OperationDialog key={action.op.key} {...action} resource={jobResource} row={action.snapshot} role={role} bindings={{ id: job.jobId, jobId: job.jobId }} beforeSubmit={beforeSubmit} onClose={() => setAction(null)} onSaved={result => {
      const isCancel = action.op.key === CANCEL_RECOVER || action.op.path.endsWith('/cancel');
      let message = `Đã gửi thao tác: ${action.title}.`;
      if (isCancel) {
        message = action.op.key === CANCEL_RECOVER ? 'Đã gửi yêu cầu kiểm tra dừng.' : 'Đã gửi yêu cầu hủy. Đang chờ máy chủ xử lý.';
        if (result?.jobId === job.jobId && result.status && current.current) {
          const latest = (accept({ ...current.current, job: result }) || current.current)?.job;
          if (latest?.status === 'CANCELLED') message = operationSummary(latest)?.title || statusInfo(latest.status).label;
        }
        void refreshDetail();
      }
      setAction(null);
      onSaved(message);
    }} />}
  </article>;
}

function JobEvents({ jobId, revision, steps }) {
  const [page, setPage] = useState(0), [snapshot, setSnapshot] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const saved = useRef(null), inFlight = useRef(null);
  const identity = `${jobId}:${page}`;
  const load = useCallback(async () => {
    // Polling and manual refresh share one request. A slow response must be
    // allowed to finish instead of being aborted by the next refresh tick.
    if (inFlight.current?.identity === identity && !inFlight.current.controller.signal.aborted) return;
    const request = { identity, controller: new AbortController() };
    inFlight.current = request;
    if (saved.current?.identity !== identity) { setLoading(true); setError(''); }
    try {
      const value = await callBackend('GET /api/v1/jobs/{id}/events', { path: { id: jobId }, query: { page, size: 20 } }, { signal: request.controller.signal });
      if (request.controller.signal.aborted) return;
      const next = { identity, value };
      saved.current = next;
      setSnapshot(previous => previous?.identity === identity && JSON.stringify(previous.value) === JSON.stringify(value) ? previous : next);
      setError('');
    } catch (cause) {
      if (!request.controller.signal.aborted) setError(cause.message || 'Không cập nhật được nhật ký.');
    } finally {
      if (inFlight.current === request) { inFlight.current = null; if (!request.controller.signal.aborted) setLoading(false); }
    }
  }, [jobId, page, identity]);
  useEffect(() => {
    load();
    return () => { if (inFlight.current?.identity === identity) inFlight.current.controller.abort(); };
  }, [load, identity]);
  useEffect(() => { load(); }, [revision, load]);
  const hasPage = snapshot?.identity === identity;
  const result = hasPage ? snapshot.value : null;
  const events = Array.isArray(result) ? result : result?.content || [];
  return <section className="lo-events">
    <header><div><h4>Nhật ký thực thi</h4><p>Theo thứ tự xảy ra · thời gian trên thiết bị của bạn</p></div><div><span>{result?.totalElements ?? events.length} sự kiện</span><button className="lo-text-button" onClick={load} disabled={loading}>Cập nhật nhật ký</button></div></header>
    {error && <div className="lo-notice lo-notice-error" role="alert"><div><p>{error}</p>{hasPage && <small>Đang giữ nhật ký đã tải để bạn tiếp tục đọc.</small>}</div><button className="lo-text-button" onClick={load}>Thử lại</button></div>}
    {!hasPage ? !error && <p role="status">Đang tải nhật ký…</p> : !events.length ? <p className="lo-muted">Chưa có sự kiện được ghi nhận cho công việc này.</p> : <ol className="lo-event-list">{events.map((event, index) => <li key={event.jobEventId || index}><span className="lo-event-dot" /><div><time>{stamp(event.occurredAt || event.receivedAt)}</time><strong>{eventTitles[event.eventType] || (vi(event.eventType) !== event.eventType ? vi(event.eventType) : 'Cập nhật thực thi')}</strong>{(event.previousStatus || event.newStatus) && <p>{label(event.previousStatus || 'Bắt đầu')} → {label(event.newStatus || 'Không đổi trạng thái')}</p>}{(event.eventDataJson?.reason || event.eventDataJson?.message) && <p>{event.eventDataJson.reason || event.eventDataJson.message}</p>}<details><summary>Chi tiết sự kiện</summary><EventDetails event={event} steps={steps} /></details></div></li>)}</ol>}
    {(result?.totalPages || 0) > 1 && <footer className="lo-pagination"><button className="lo-button" disabled={!page || loading} onClick={() => setPage(value => value - 1)}>Trước</button><span>Trang {page + 1}/{result.totalPages}</span><button className="lo-button" disabled={loading || page + 1 >= result.totalPages} onClick={() => setPage(value => value + 1)}>Sau</button></footer>}
  </section>;
}
