import { notificationLabels, detectionLabels } from '../../../features/monitoring/monitoringModel.js';
import { serviceLabels } from '../../../features/workflows/dispatchModel.js';
import './overviewCharts.css';

const numberFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const kinds = { jobs: 'Công việc', alerts: 'Cảnh báo' };

export function ActivitySwitch({ kind, onKindChange }) {
  return <div className="mo-switch" role="group" aria-label="Loại hoạt động">
    {Object.entries(kinds).map(([key, label]) => <button
      key={key} type="button" aria-pressed={key === kind} onClick={() => onKindChange(key)}
    >{label}</button>)}
  </div>;
}

function categoryFor(row, kind) {
  if (kind === 'alerts') {
    const type = row?.notificationType || row?.alertType;
    if (type && Object.hasOwn(notificationLabels, type)) return notificationLabels[type];
    if (type && Object.hasOwn(detectionLabels, type)) return detectionLabels[type];
    return 'Chưa phân loại';
  }
  const type = row?.serviceType;
  if (type && type !== 'CUSTOM' && Object.hasOwn(serviceLabels, type)) return serviceLabels[type];
  return row?.workflowName?.trim() || 'Chưa phân loại';
}

export function DistributionChart({ kind, rows = [], onKindChange, loading, error }) {
  const records = Array.isArray(rows) ? rows : [];
  const subject = kind === 'alerts' ? 'cảnh báo' : 'công việc';
  const counts = new Map();
  for (const row of records) {
    const name = categoryFor(row, kind);
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const groups = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'));
  const max = groups[0]?.[1];
  return <section className="mo-card mo-chart" aria-labelledby="mo-distribution-title">
    <header className="mo-card-head">
      <div><h3 id="mo-distribution-title">Phân bố {subject}</h3>
        {!error && records.length > 0 && <p>Theo loại của {records.length} {subject} gần nhất</p>}</div>
      <ActivitySwitch kind={kind} onKindChange={onKindChange} />
    </header>
    {error ? <p className="mo-chart-state mo-chart-error">Không tải được dữ liệu {subject}.</p>
      : groups.length ? <figure className="mo-bars" data-kind={kind} aria-label={`Số lượt theo loại ${subject}`}>
        <ul>{groups.map(([name, count]) => <li key={name}>
          <span className="mo-bar-label">{name}</span>
          <span className="mo-bar-track" aria-hidden="true"><i style={{ width: `${count / max * 100}%` }} /></span>
          <b>{count} lượt</b>
        </li>)}</ul>
      </figure>
        : <p className="mo-chart-state" role="status">{loading ? 'Đang tải dữ liệu…' : `Chưa có ${subject} gần đây.`}</p>}
  </section>;
}

function nonnegativeNumber(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function PerformanceChart({ overview, loading, error }) {
  const rate = nonnegativeNumber(overview?.jobCompletionRatePercent);
  const knownRate = rate !== null && rate <= 100;
  const succeeded = nonnegativeNumber(overview?.succeededJobs);
  const rateLabel = knownRate ? `${numberFormat.format(rate)}%` : '—';
  return <section className="mo-card mo-chart" aria-labelledby="mo-performance-title">
    <header className="mo-card-head"><div><h3 id="mo-performance-title">Hiệu suất công việc</h3><p>Tỷ lệ hoàn tất</p></div></header>
    {error ? <p className="mo-chart-state mo-chart-error">Không tải được số liệu hiệu suất.</p>
      : loading && !overview ? <p className="mo-chart-state" role="status">Đang tải dữ liệu…</p>
      : <div className="mo-performance-body">
        <div className={`mo-rate-ring${knownRate ? '' : ' mo-rate-unknown'}`}
          style={knownRate ? { '--mo-completed': `${rate}%` } : undefined}
          role="img" aria-label={knownRate ? `Tỷ lệ hoàn tất ${rateLabel}` : 'Chưa có tỷ lệ hoàn tất'}>
          <strong>{rateLabel}</strong>
        </div>
        <div className="mo-rate-info">
          <strong>{succeeded !== null ? numberFormat.format(succeeded) : '—'}</strong>
          <span>Công việc thành công</span>
          {knownRate && <ul className="mo-rate-legend"><li>Hoàn tất</li><li>Phần còn lại</li></ul>}
        </div>
      </div>}
  </section>;
}
