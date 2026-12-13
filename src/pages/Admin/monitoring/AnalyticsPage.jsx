import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight, BellRing, BriefcaseBusiness, CalendarDays, ChartPie, CheckCheck, CircleCheck,
  Clock3, Download, Layers, Percent, Siren, Timer, X,
} from 'lucide-react';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { toast } from '../../../shared/notifications/toast.js';
import { breakdownTarget, dateQuery, isUuid, presetRange, REPORT_TIMEZONE } from '../../../features/monitoring/monitoringModel.js';
import { useMonitoringCatalogs, useMonitoringData } from '../../../features/monitoring/useMonitoringData.js';
import {
  Badge, CatalogSelect, DateFields, Empty, Facts, FeedError, FilterButton, Filters, Frame, Metrics,
  Notice, Pager, RefreshButton, SelectField, Tabs, clock, day, number, stamp,
} from './shared.jsx';
import './analytics.css';

const tabs = [[ 'reports', 'Tổng quan vận hành' ], [ 'analytics', 'Phân tích theo thời gian' ], [ 'job-reports', 'Báo cáo công việc' ]];
const jobStates = { QUEUED: 'Chờ điều phối', ACCEPTED: 'Đã tiếp nhận', RUNNING: 'Đang thực hiện', SUSPENDING: 'Đang tạm dừng', SUSPENDED: 'Đã tạm dừng', SUCCEEDED: 'Thành công', FAILED: 'Thất bại', CANCELLED: 'Đã hủy', RECOVERY_REQUIRED: 'Cần phục hồi' };
const robotStates = {
  OFFLINE: 'Ngoại tuyến', STARTING: 'Đang khởi động', IDLE: 'Sẵn sàng', BUSY: 'Đang thực hiện',
  EMERGENCY_STOP: 'Dừng khẩn cấp', ERROR: 'Có lỗi', MAINTENANCE: 'Bảo trì', RETIRED: 'Ngừng sử dụng',
};
const requestTypes = {
  INFORMATION: 'Thông tin', NAVIGATION: 'Điều hướng', ESCORT: 'Dẫn đường', DELIVERY: 'Giao hàng',
  EMERGENCY_SOS: 'Hỗ trợ SOS', PATROL: 'Tuần tra', CROWD_MONITORING: 'Giám sát đám đông',
  FALL_DETECTION_RESPONSE: 'Xử lý té ngã', RESTRICTED_AREA_MONITORING: 'Giám sát vùng cấm',
  AUTO_CHARGING: 'Sạc tự động', NAVIGATION_RECOVERY: 'Phục hồi điều hướng', ROBOT_STARTUP_STANDBY: 'Chờ sau khởi động',
};
const ranges = [[1, 'Hôm nay'], [7, '7 ngày'], [30, '30 ngày']];
function duration(value, metric = false) {
  if (!Number.isFinite(value)) return '—';
  const [amount, unit] = value >= 60 ? [value / 60, 'phút'] : [value, 'giây'];
  return metric ? <>{number(amount)} <span className="mw-duration-unit">{unit}</span></> : number(amount, ` ${unit}`);
}
export default function AnalyticsPage() {
  const [params, setParams] = useSearchParams();
  const tab = tabs.some(([key]) => key === params.get('tab')) ? params.get('tab') : 'reports';
  const [range, setRange] = useState(() => presetRange());
  const catalogs = useMonitoringCatalogs(['robots', 'workflows/published']);
  const drill = Object.fromEntries(['workflowId', 'robotId'].filter(key => isUuid(params.get(key))).map(key => [key, params.get(key)]));
  return <ReportView key={`${tab}:${JSON.stringify(drill)}`} tab={tab} initialRange={range} drill={drill} onRange={setRange} catalogs={catalogs} onTab={(next, filters = {}) => setParams({ tab: next, ...filters }, { replace: true })} />;
}
function ReportView({ tab, initialRange, drill, onRange, catalogs, onTab }) {
  const overview = tab === 'reports', jobs = tab === 'job-reports';
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState({ ...initialRange, interval: 'DAY', ...drill });
  const [applied, setApplied] = useState(() => dateQuery({ ...initialRange, ...(jobs ? drill : { interval: 'DAY', timezone: REPORT_TIMEZONE }) }, { required: true, report: true }));
  const [error, setError] = useState(''), [page, setPage] = useState(0), [exporting, setExporting] = useState(false);
  const exportLock = useRef(false), exportController = useRef(null);
  useEffect(() => () => exportController.current?.abort(), []);
  const query = overview ? {} : jobs ? { ...applied, page, size: 20 } : applied;
  const feed = useMonitoringData(`GET /api/v1/admin/reports/${overview ? 'overview' : jobs ? 'jobs' : 'analytics'}`, query);
  const apply = (value = draft) => {
    try {
      const { from, to, workflowId, robotId, status, interval } = value;
      const next = jobs ? { from, to, workflowId, robotId, status }
        : { from, to, interval: interval || 'DAY', timezone: REPORT_TIMEZONE };
      setApplied(dateQuery(next, { required: true, report: true }));
      onRange({ from, to });
      setDraft(next); setPage(0); setError(''); setFiltersOpen(false);
    } catch (cause) {
      setError(cause.message); setFiltersOpen(true);
    }
  };
  const reset = () => apply({ ...presetRange(), interval: 'DAY' });
  const toggleFilters = () => setFiltersOpen(open => !open);
  const activeValues = { ...applied, ...initialRange };
  const chips = jobs ? [
    ['robotId', catalogs.values.robots?.find(row => row.robotId === applied.robotId)?.robotName],
    ['workflowId', catalogs.values['workflows/published']?.find(row => row.workflowId === applied.workflowId)?.workflowName],
    ['status', jobStates[applied.status]],
  ].filter(([key]) => applied[key]) : [];
  const exportCsv = async () => {
    if (exportLock.current || feed.stale || feed.loading) return;
    exportLock.current = true; setExporting(true);
    const controller = new AbortController(); exportController.current = controller;
    try {
      const blob = await callBackend('GET /api/v1/admin/reports/jobs/export.csv', { query: { ...applied } }, { signal: controller.signal, responseType: 'blob', headers: { Accept: 'text/csv' } });
      const url = URL.createObjectURL(blob), anchor = document.createElement('a'); anchor.href = url; anchor.download = 'bao-cao-cong-viec.csv'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (!controller.signal.aborted) toast.success('Đã xuất báo cáo CSV', 'Báo cáo dùng bộ lọc đã áp dụng.');
    } catch (cause) { if (!controller.signal.aborted) toast.error('Không thể xuất báo cáo CSV', cause.message); }
    finally { exportLock.current = false; if (!controller.signal.aborted) setExporting(false); }
  };
  const hourly = applied.interval === 'HOUR';
  return <Frame title="Phân tích vận hành" feed={feed} className="mw-reports" actions={<>
    {jobs && <button type="button" className="mw-button mw-primary" disabled={exporting || feed.stale || feed.loading || !feed.value} onClick={exportCsv}>
      <Download aria-hidden="true" />{exporting ? 'Đang xuất…' : 'Xuất CSV'}
    </button>}
    <RefreshButton feed={feed} />
  </>}>
    <div className="mw-card mw-report-controls">
      <div className="mw-toolbar">
        <Tabs label="Loại báo cáo" items={tabs} active={tab} onChange={onTab} />
        {overview ? <span className="mw-muted">Toàn bộ dữ liệu</span>
          : <FilterButton open={filtersOpen} onClick={toggleFilters} count={chips.length} />}
      </div>
      {!overview && <div className="mw-range-bar">
        <div className="mw-presets" role="group" aria-label="Khoảng thời gian nhanh">
          {ranges.map(([days, title]) => {
            const range = presetRange(days);
            return <button key={days} type="button" aria-pressed={range.from === initialRange.from && range.to === initialRange.to}
              onClick={() => apply({ ...activeValues, ...range })}>{title}</button>;
          })}
        </div>
        <div className="mw-actions">
          {chips.map(([key, name]) => <button key={key} type="button" className="mw-button is-active"
            aria-label={`Bỏ bộ lọc ${name || applied[key]}`} onClick={() => apply({ ...activeValues, [key]: undefined })}>
            <X aria-hidden="true" />{name || applied[key]}
          </button>)}
          {!jobs && <button type="button" className="mw-button" title={hourly ? 'Chuyển sang theo ngày' : 'Chuyển sang theo giờ'}
            onClick={() => apply({ ...activeValues, interval: hourly ? 'DAY' : 'HOUR' })}>
            <Clock3 aria-hidden="true" />{hourly ? 'Theo giờ' : 'Theo ngày'}
          </button>}
          <button type="button" className="mw-button" aria-expanded={filtersOpen} onClick={toggleFilters}>
            <CalendarDays aria-hidden="true" />{day(applied.from)} – {day(Date.parse(applied.to) - 1)}
          </button>
        </div>
      </div>}
      {filtersOpen && !overview && <Filters onApply={() => apply()} onReset={reset} error={error}>
        {jobs ? <>
          <CatalogSelect label="Robot" value={draft.robotId} onChange={robotId => setDraft({ ...draft, robotId })} rows={catalogs.values.robots} idKey="robotId" nameKey="robotName" />
          <CatalogSelect label="Quy trình" value={draft.workflowId} onChange={workflowId => setDraft({ ...draft, workflowId })} rows={catalogs.values['workflows/published']} idKey="workflowId" nameKey="workflowName" />
          <SelectField label="Trạng thái công việc" value={draft.status} onChange={status => setDraft({ ...draft, status })} options={Object.entries(jobStates)} />
        </> : <SelectField label="Gom số liệu theo" value={draft.interval} onChange={interval => setDraft({ ...draft, interval })}
          options={[[ 'DAY', 'Ngày' ], [ 'HOUR', 'Giờ' ]]} empty="Chọn cách thống kê" />}
        <DateFields value={draft} onChange={setDraft} required />
      </Filters>}
    </div>
    {catalogs.warning && !overview && <Notice>{catalogs.warning}</Notice>}
    <FeedError feed={feed} />
    {!feed.value ? <Empty title={feed.loading ? 'Đang tổng hợp số liệu…' : 'Chưa tải được báo cáo'}>Số liệu sẽ hiển thị sau khi máy chủ phản hồi.</Empty>
      : overview ? <Overview value={feed.value} />
      : jobs ? <JobsReport value={feed.value} page={page} loading={feed.loading} onPage={setPage} workflows={catalogs.values['workflows/published']} />
      : <AnalyticsReport value={feed.value} catalogs={catalogs.values} drill={filters => onTab('job-reports', filters)} />}
  </Frame>;
}

// The overview API returns a zero for every known status and request type.
function categories(counts, labels) {
  return Object.entries(counts || {}).filter(([, count]) => count > 0)
    .map(([key, total]) => ({ key, total, label: labels[key] || key }))
    .sort((a, b) => b.total - a.total);
}

function Overview({ value }) {
  return <>
    <Metrics items={[
      ['Công việc thành công', number(value.succeededJobs), null, CircleCheck, 'green'],
      ['Tỷ lệ thành công', number(value.jobCompletionRatePercent, '%'), null, Percent, 'blue'],
      ['Cảnh báo đang mở', number(value.openAlerts), null, BellRing, 'amber'],
      ['Sự cố đang xử lý', number(value.activeEmergencyIncidents), null, Siren, 'red'],
    ]} />
    <div className="mw-chart-grid">
      <JobDistribution entries={categories(value.jobsByStatus, jobStates)} />
      <div className="mw-chart-stack">
        <Breakdown title="Robot theo trạng thái" entries={categories(value.robotsByStatus, robotStates)} robot />
        <Breakdown title="Yêu cầu theo loại" entries={categories(value.requestsByType, requestTypes)} />
      </div>
    </div>
    <p className="mw-muted">Tỷ lệ thành công tính trên các công việc đã kết thúc. Cảnh báo đang mở gồm cả cảnh báo đã tiếp nhận.</p>
  </>;
}

const segmentColors = {
  SUCCEEDED: 'var(--report-blue)', FAILED: 'var(--report-coral)', RECOVERY_REQUIRED: '#d99529',
  RUNNING: '#058b79', QUEUED: '#8566cd', ACCEPTED: '#4aa3c3', CANCELLED: '#899cb2',
  SUSPENDED: '#d9699b', SUSPENDING: '#4566ab',
};

function JobDistribution({ entries }) {
  const total = entries.reduce((count, item) => count + item.total, 0);
  let offset = 0;
  const stops = entries.map(({ key, total: count }) => {
    const start = offset;
    offset += count;
    return `${segmentColors[key] || '#708198'} ${start / total * 100}% ${offset / total * 100}%`;
  });
  return <section className="mw-card mw-chart mw-state-chart">
    <div className="mw-chart-title"><h2>Công việc theo trạng thái</h2><span className="mw-all-data"><Layers aria-hidden="true" /> Toàn hệ thống</span></div>
    {!total ? <Empty title="Chưa có công việc" /> : <div className="mw-distribution">
      <div className="mw-ring" style={{ background: `conic-gradient(${stops.join(',')})` }}>
        <div><strong>{number(total)}</strong>Công việc</div>
      </div>
      <ul className="mw-key">{entries.map(({ key, label, total: count }) => <li key={key}>
        <i style={{ background: segmentColors[key] || '#708198' }} />{label}<strong>{number(count)}</strong>
      </li>)}</ul>
    </div>}
  </section>;
}

function AnalyticsReport({ value, drill, catalogs }) {
  const jobs = value.jobs || {};
  return <>
    <Metrics items={[
      ['Tổng công việc', number(jobs.total), null, BriefcaseBusiness, 'blue'],
      ['Thành công', number(jobs.succeeded), null, CheckCheck, 'green'],
      ['Tỷ lệ thành công', number(jobs.successRatePercent, '%'), null, ChartPie, 'purple'],
      ['Thời gian trung bình', duration(jobs.averageDurationSeconds, true), null, Timer, 'amber'],
    ]} />
    <section className="mw-card mw-chart">
      <div className="mw-chart-title">
        <h2>Kết quả theo {value.interval === 'HOUR' ? 'giờ' : 'ngày'}</h2>
        <ul className="mw-key"><li><i />Thành công</li><li><i className="mw-failed" />Thất bại</li></ul>
      </div>
      <Timeline rows={value.timeline || []} hourly={value.interval === 'HOUR'} />
    </section>
    <div className="mw-chart-grid">
      <Breakdown title="Theo quy trình" entries={(value.jobsByWorkflow || []).map(row => ({
        ...row, targetId: breakdownTarget(row, catalogs['workflows/published'], 'workflow'),
      }))} onChoose={row => drill({ workflowId: row.targetId })} />
      <Breakdown title="Theo robot" robot entries={(value.jobsByRobot || []).map(row => ({
        ...row, targetId: breakdownTarget(row, catalogs.robots, 'robot'),
      }))} onChoose={row => drill({ robotId: row.targetId })} />
    </div>
    <section className="mw-card mw-chart">
      <details className="mw-technical">
        <summary>Hoạt động theo bản đồ và khu vực</summary>
        <div className="mw-chart-grid">
          <Activity title="Hoạt động theo bản đồ" rows={value.activityByMap || []} />
          <Activity title="Hoạt động theo khu vực" rows={value.activityByZone || []} />
        </div>
      </details>
      <details className="mw-technical">
        <summary>Chỉ số bổ sung</summary>
        <Facts items={[
          ['Công việc thất bại', number(jobs.failed)], ['Công việc cần phục hồi', number(jobs.recoveryRequired)],
          ['Thời gian chạy P95', duration(jobs.p95DurationSeconds)], ['Giao hàng hoàn tất', number(value.deliveries?.delivered)],
          ['Tiếp nhận sự cố trung bình', duration(value.emergencies?.averageAcknowledgementSeconds)],
          ['Sự kiện nghi ngờ té ngã', number(value.monitoring?.suspectedFalls)],
        ]} />
        <p className="mw-muted">Tỷ lệ thành công chung tính trên công việc thành công, thất bại, đã hủy và cần phục hồi.
          Tỷ lệ theo quy trình và robot chỉ tính trên công việc thành công và thất bại.</p>
      </details>
    </section>
  </>;
}

function Timeline({ rows, hourly }) {
  if (!rows.length) return <Empty title="Chưa có dữ liệu theo thời gian" />;
  const max = Math.max(1, ...rows.map(row => Math.max(row.succeeded || 0, row.failed || 0)));
  const magnitude = 10 ** Math.floor(Math.log10(max / 5));
  const step = Math.ceil([1, 2, 2.5, 5, 10].map(x => x * magnitude).find(x => x * 5 >= max));
  const ceiling = step * 5;
  const dense = rows.length > 12;
  return <>
    <div className={`mw-plot${hourly ? ' is-hourly' : ''}`}>
      <div className="mw-axis" aria-hidden="true">
        {[5, 4, 3, 2, 1, 0].map(tick => <span key={tick}>{number(step * tick)}</span>)}
      </div>
      <div className="mw-plot-scroll" role="region" aria-label="Biểu đồ theo thời gian" tabIndex={0}>
        <div className={`mw-buckets${dense ? ' is-dense' : ''}${max >= 100 ? ' is-large' : ''}`} role="img" aria-label="Số công việc thành công và thất bại theo thời gian">
          {rows.map((row, i) => {
            const date = day(row.start).slice(0, 5) || row.localLabel;
            const label = hourly ? clock(row.start).slice(0, 5) : date;
            const showTick = !dense || i % (hourly ? 3 : 2) === 0;
            return <div key={row.start || i} className="mw-bucket"
              title={`${row.localLabel || stamp(row.start)} · Thành công ${number(row.succeeded)} · Thất bại ${number(row.failed)}`}>
              {[row.succeeded, row.failed].map((value, index) => <i key={index}
                className={index ? 'mw-failed' : ''} style={{ height: `${(value || 0) / ceiling * 100}%` }}>
                {!dense && max < 1000 && <span>{number(value)}</span>}
              </i>)}
              {showTick && <small>{label}{hourly && <span>{date}</span>}</small>}
            </div>;
          })}
        </div>
      </div>
    </div>
    <details className="mw-technical">
      <summary>Xem bảng số liệu</summary>
      <div className="mw-table-scroll"><table>
        <thead><tr><th>Thời điểm</th><th>Thành công</th><th>Thất bại</th><th>Cần phục hồi</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.start || index}>
          <td>{row.localLabel || stamp(row.start)}</td><td>{number(row.succeeded)}</td>
          <td>{number(row.failed)}</td><td>{number(row.recoveryRequired)}</td>
        </tr>)}</tbody>
      </table></div>
    </details>
  </>;
}

function Breakdown({ title, entries, onChoose, robot = false }) {
  const max = Math.max(1, ...entries.map(row => row.total || 0));
  const hasRate = entries.some(row => row.successRatePercent != null);
  return <section className="mw-card mw-chart">
    <div className="mw-chart-title"><h2>{title}</h2>{hasRate && <span className="mw-muted">Việc · Tỷ lệ thành công</span>}</div>
    {!entries.length ? <Empty title="Chưa có số liệu phù hợp" /> : <ul className="mw-breakdown">
      {entries.slice(0, onChoose ? 10 : entries.length).map((row, index) => {
        const name = row.key === 'UNASSIGNED' ? 'Chưa phân công' : row.label || row.key || 'Chưa có tên';
        return <li key={`${row.key}:${index}`}>
          <div>
            {onChoose && isUuid(row.targetId)
              ? <button type="button" className="mw-link" aria-label={`${name} →`} onClick={() => onChoose(row)}>
                {name} <ArrowUpRight aria-hidden="true" />
              </button> : <span>{name}</span>}
            <strong>{number(row.total)}</strong>{hasRate && <small>{number(row.successRatePercent, '%')}</small>}
          </div>
          <div className="mw-rank-bar" aria-hidden="true">
            <i style={{ width: `${Math.max(0, row.total || 0) / max * 100}%`, background: robot ? 'var(--mw-green)' : 'var(--report-blue)' }} />
          </div>
        </li>;
      })}
    </ul>}
    {onChoose && entries.length > 10 && <p className="mw-muted">Hiển thị 10 nhóm đầu tiên.</p>}
  </section>;
}

function Activity({ title, rows }) {
  return <section>
    <h3>{title}</h3>
    {!rows.length ? <Empty title="Chưa có ghi nhận trong khoảng ngày này" /> : <div className="mw-table-scroll">
      <table>
        <thead><tr><th>Địa điểm</th><th>Phát hiện</th><th>Cảnh báo</th><th>Sự cố</th></tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.key || index}>
          <td>{row.label || 'Chưa có tên'}</td><td>{number(row.detectionEvents)}</td>
          <td>{number(row.alerts)}</td><td>{number(row.emergencyIncidents)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

function JobsReport({ value, page, loading, onPage, workflows = [] }) {
  const rows = value.content || [];
  return <section className="mw-card mw-jobs-table">
    <div className="mw-toolbar"><h2>Danh sách công việc</h2><span className="mw-muted">{number(value.totalElements)} kết quả</span></div>
    <div className="mw-table-scroll"><table>
      <caption className="mw-sr-only">Công việc theo bộ lọc báo cáo</caption>
      <thead><tr><th>Công việc</th><th>Quy trình</th><th>Robot</th><th>Kết quả</th><th>Bắt đầu</th><th>Thời gian chạy</th></tr></thead>
      <tbody>{rows.map(row => {
        const name = workflows.find(w => row.workflowId
          ? w.workflowId === row.workflowId
          : w.workflowCode === row.workflowCode && w.versionNo === row.workflowVersion)?.workflowName;
        return <tr key={row.jobId}>
          <td data-label="Công việc"><Link className="mw-link" to={`/admin/live-operations?jobId=${encodeURIComponent(row.jobId)}`}>
            {row.jobCode || row.jobId.slice(0, 8)}<ArrowUpRight aria-hidden="true" />
          </Link></td>
          <td data-label="Quy trình" title={row.workflowCode}>{name || row.workflowCode || '—'}</td>
          <td data-label="Robot">{row.robotCode || '—'}</td>
          <td data-label="Kết quả"><Badge value={row.status} /></td>
          <td data-label="Bắt đầu" title={stamp(row.startedAt)}>{day(row.startedAt)
            ? `${clock(row.startedAt).slice(0, 5)} · ${day(row.startedAt)}` : '—'}</td>
          <td data-label="Thời gian chạy">{duration(row.durationSeconds)}</td>
        </tr>;
      })}</tbody>
    </table></div>
    {!rows.length && <Empty title="Chưa có công việc phù hợp">Thử khoảng ngày khác hoặc thay đổi robot, quy trình và trạng thái.</Empty>}
    <Pager data={value} page={page} loading={loading} onChange={onPage} />
  </section>;
}
