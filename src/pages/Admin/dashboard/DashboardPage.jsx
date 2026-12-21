import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSession } from '../../../shared/session/session.js';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { recordTitle, recordTimestamp, statusTone } from '../../../features/admin/workspace/workspaceCatalog.js';
import { alertStates, notificationLabels, severityLabels, isRestrictedAlert, restrictedAlertsUrl } from '../../../features/monitoring/monitoringModel.js';
import { statusInfo } from '../../../features/operations/liveOperations.js';
import { useAdminNotifications } from '../../../features/monitoring/AdminNotifications.jsx';
import RobotIllustration from '../../../shared/ui/RobotIllustration.jsx';
import OperationsIcon from '../liveOperations/OperationsIcon.jsx';
import { displayValue } from '../resources/RecordDetails.jsx';
import { ActivitySwitch, DistributionChart, PerformanceChart } from './OverviewCharts.jsx';
import '../resources/resources.css';
import '../resources/presentation.css';
import './dashboard.css';

const sources = [
  { id: 'robots', path: '/api/v1/robots' },
  { id: 'jobs', path: '/api/v1/jobs' },
  { id: 'alerts', path: '/api/v1/alerts' },
];
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full' });

function firstRows(result) {
  const rows = Array.isArray(result) ? result : result?.content;
  return Array.isArray(rows) ? rows.slice(0, 5) : [];
}

async function loadJobs(result, admin, signal) {
  const rows = firstRows(result);
  const ids = [...new Set(rows.filter(row => !row.workflowName || !row.serviceType).map(row => row.workflowId).filter(Boolean))];
  const endpoint = admin ? 'GET /api/v1/admin/workflows/{id}' : 'GET /api/v1/workflows/published/{id}';
  const workflows = new Map(await Promise.all(ids.map(async id => {
    try {
      const detail = await callBackend(endpoint, { path: { id } }, { signal });
      return [id, detail?.workflow || detail];
    } catch {
      return [id, undefined];
    }
  })));
  return rows.map(row => ({
    ...row,
    workflowName: row.workflowName || workflows.get(row.workflowId)?.workflowName,
    serviceType: row.serviceType || workflows.get(row.workflowId)?.serviceType,
  }));
}

function countLabel(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value.toLocaleString('vi-VN') : '—';
}

const robotLabel = robot => robot.robotName || robot.robotCode || recordTitle(robot);
const robotStates = {
  OFFLINE: 'Ngoại tuyến', ONLINE: 'Trực tuyến', STARTING: 'Đang khởi động',
  IDLE: 'Sẵn sàng', BUSY: 'Đang bận', EMERGENCY_STOP: 'Dừng khẩn cấp',
  ERROR: 'Có lỗi', MAINTENANCE: 'Đang bảo trì', RETIRED: 'Ngừng hoạt động',
};

function RobotCard({ robots, loading, error, to }) {
  const [selectedId, setSelectedId] = useState('');
  const robot = robots.find(item => item.robotId === selectedId) || robots[0];
  const battery = robot?.batteryPercent;
  const hasBattery = Number.isFinite(battery) && battery >= 0 && battery <= 100;

  return <article className="mo-hero" aria-label="Trạng thái robot">
    <div className="mo-hero-copy">
      <p className="mo-kicker"><OperationsIcon name="robot" /> Trạng thái robot</p>
      {robot ? <>
        {robots.length > 1
          ? <select className="mo-picker" aria-label="Chọn robot" value={robot.robotId} onChange={event => setSelectedId(event.target.value)}>
              {robots.map(item => <option key={item.robotId} value={item.robotId}>{robotLabel(item)}</option>)}
            </select>
          : <h3 className="mo-robot-name">{robotLabel(robot)}</h3>}
        {robot.model && <small className="mo-model">{robot.model}</small>}
        <span className="mo-status" data-tone={statusTone(robot.status)}>{robotStates[robot.status] || robot.status || 'Chưa rõ trạng thái'}</span>
        <div className="mo-battery"><span>Pin ghi nhận gần nhất</span><strong>{hasBattery ? `${battery.toLocaleString('vi-VN')}%` : '—'}</strong></div>
        {hasBattery && <div className="mo-track" aria-hidden="true"><i style={{ width: `${battery}%` }} /></div>}
      </> : <p className="mo-message" role={error ? 'alert' : 'status'}>{error || (loading ? 'Đang tải robot…' : 'Chưa có robot nào.')}</p>}
      <Link className="mo-hero-link" to={to}>Xem tất cả robot <span aria-hidden="true">→</span></Link>
    </div>
    <div className="mo-hardware">
      <RobotIllustration alt="Robot MediAssistRover" />
    </div>
  </article>;
}

function AlertSummary({ overview }) {
  const { openRestrictedCount: count, restrictedCountUnavailable: unavailable } = useAdminNotifications();
  const hasCount = Number.isSafeInteger(count) && count >= 0;
  return <article className="mo-card mo-alerts" aria-label="Cảnh báo và sự cố">
    <header className="mo-card-head"><h3><OperationsIcon name="alert" /> Cảnh báo &amp; sự cố</h3></header>
    <div className="mo-alert-count"><strong>{countLabel(overview?.openAlerts)}</strong><span>Cảnh báo đang mở</span></div>
    <div className="mo-totals">
      <Link to={restrictedAlertsUrl()} className={hasCount && count > 0 ? 'has-alerts' : undefined}>
        {hasCount ? <strong>{countLabel(count)}</strong> : <span>{unavailable ? 'Chưa tải được số lượng' : 'Đang tải…'}</span>}
        <span>Cảnh báo vùng cấm đang mở <span aria-hidden="true">↗</span></span>
      </Link>
      <div><strong>{countLabel(overview?.activeEmergencyIncidents)}</strong><span>Sự cố đang xử lý</span></div>
    </div>
  </article>;
}

function RecentActivity({ kind, rows, loading, error, onKindChange, pathForScreen, admin }) {
  const jobs = kind === 'jobs';
  const category = jobs ? 'Công việc' : 'Cảnh báo';
  return <section id="overview-history" className="mo-card mo-history" aria-label="Hoạt động gần đây">
    <header className="mo-card-head">
      <div><h3>Hoạt động gần đây</h3>
        {!loading && !error && <p>{rows.length} {jobs ? 'công việc' : 'cảnh báo'} gần nhất</p>}
      </div>
      <ActivitySwitch kind={kind} onKindChange={onKindChange} />
    </header>
    {error || loading || !rows.length
      ? <p className="mo-message" role={error ? 'alert' : 'status'}>{error || (loading ? 'Đang tải hoạt động…' : `Chưa có ${jobs ? 'công việc' : 'cảnh báo'} nào.`)}</p>
      : <table className="be-dashboard-list mo-table" aria-label={`${category} gần đây`}>
          <thead><tr><th scope="col">{category}</th><th scope="col">Trạng thái</th><th scope="col">Thời điểm</th></tr></thead>
          <tbody>{rows.map((row, index) => {
            const title = jobs ? recordTitle(row) : row.message || notificationLabels[row.notificationType] || recordTitle(row);
            const status = row.status || row.severity;
            const statusLabel = jobs ? statusInfo(status).label : alertStates[status] || severityLabels[status] || status;
            return <tr key={row.jobId || row.alertId || index}>
              <td>{admin && !jobs && row.alertId && isRestrictedAlert(row)
                ? <Link to={restrictedAlertsUrl(row.status || 'ALL', row.alertId)}>{title}</Link>
                : title}</td>
              <td>{status ? <span className="mo-badge" data-tone={['SUCCEEDED', 'COMPLETED'].includes(status) ? 'success' : statusTone(status)}>{statusLabel}</span> : '—'}</td>
              <td>{displayValue(recordTimestamp(row))}</td>
            </tr>;
          })}</tbody>
        </table>}
    <footer className="mo-links"><Link to={pathForScreen(jobs ? 'Live Operations' : 'Alerts')}>{jobs ? 'Xem công việc' : 'Xem cảnh báo'} <span aria-hidden="true">→</span></Link></footer>
  </section>;
}

export default function DashboardPage({ pathForScreen }) {
  const [data, setData] = useState({});
  const [errors, setErrors] = useState({});
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [kind, setKind] = useState('jobs');
  const admin = getSession()?.account?.role === 'ADMIN';
  const { refreshUnread } = useAdminNotifications();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setErrors({});
    setData({});
    const requests = admin ? [...sources, { id: 'overview', path: '/api/v1/admin/reports/overview' }] : sources;
    Promise.all(requests.map(async source => {
      try {
        const result = await callBackend(`GET ${source.path}`, { query: { page: 0, size: 5 } }, { signal });
        const value = source.id === 'jobs' ? await loadJobs(result, admin, signal) : result;
        if (!signal.aborted) setData(prev => ({ ...prev, [source.id]: value }));
      } catch (error) {
        if (!signal.aborted) setErrors(prev => ({ ...prev, [source.id]: error.message || 'Không tải được dữ liệu.' }));
      }
    })).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [admin, revision]);

  function refresh() {
    setRevision(value => value + 1);
    if (admin) refreshUnread?.();
  }
  const pending = key => loading && !(key in data) && !errors[key];
  const rows = firstRows(data[kind]);
  const gridClass = admin ? 'mo-grid' : 'mo-grid mo-grid--single';

  return <section id="overview-summary" className="be-workspace be-dashboard mar-overview" aria-label="Tổng quan vận hành">
    <header className="mo-heading">
      <div><p className="mo-date">{dateFormat.format(new Date())}</p><h2>Tổng quan vận hành</h2></div>
      <button type="button" className="mo-refresh" disabled={loading} onClick={refresh}>
        <OperationsIcon name="refresh" width="16" height="16" /> {loading ? 'Đang tải…' : 'Tải lại'}
      </button>
    </header>
    {errors.overview && <p role="alert" className="be-error">Không tải được tổng quan: {errors.overview}</p>}
    <div className={gridClass}>
      <RobotCard robots={firstRows(data.robots)} loading={pending('robots')} error={errors.robots} to={pathForScreen('Robot Status')} />
      {admin && <AlertSummary overview={data.overview} />}
    </div>
    <div id="overview-charts" className={gridClass}>
      <DistributionChart kind={kind} rows={rows} loading={pending(kind)} error={errors[kind]} onKindChange={setKind} />
      {admin && <PerformanceChart overview={data.overview} loading={pending('overview')} error={errors.overview} />}
    </div>
    <RecentActivity kind={kind} rows={rows} loading={pending(kind)} error={errors[kind]} onKindChange={setKind} pathForScreen={pathForScreen} admin={admin} />
  </section>;
}
