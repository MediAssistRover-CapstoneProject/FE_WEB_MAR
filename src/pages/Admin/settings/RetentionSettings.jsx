import { Fragment, useEffect, useRef, useState } from 'react';
import {
  Activity, Archive, CalendarCheck, CircleAlert, ClipboardList, Clock3, Database, Eye,
  Map, MapPin, Pencil, ScanLine, Siren, SlidersHorizontal, Trash2, TriangleAlert, Users, UsersRound, X,
} from 'lucide-react';
import { toast } from '../../../shared/notifications/toast.js';
import { datasetLabels, retentionModes, retentionReportMatches, retentionSpec, settingSpecs } from '../../../features/admin/settings/systemSettings.js';
import { systemSettingsApi as api } from '../../../features/admin/settings/systemSettingsApi.js';
import { count, Details, Feedback, SettingForm, timestamp } from './SettingsControls.jsx';
import SettingsArt from './SettingsArt.jsx';
import './retentionSettings.css';

const datasetIcons = {
  alert_recipient: [Users, 'blue'],
  alert: [Siren, 'red'],
  emergency_incident: [TriangleAlert, 'red'],
  detection_event: [ScanLine, 'green'],
  job_event: [CalendarCheck, 'blue'],
  robot_status_history: [Activity, 'violet'],
  robot_location_history: [MapPin, 'blue'],
  crowd_density_record: [UsersRound, 'green'],
  heatmap_record: [Map, 'indigo'],
  audit_log: [ClipboardList, 'blue'],
};
const modes = {
  DISABLED: [Clock3, 'gray', 'Giữ nguyên dữ liệu.'],
  ARCHIVE: [Archive, 'blue', 'Lưu bản sao rồi xóa bản gốc.'],
  DELETE: [Trash2, 'red', 'Xóa trực tiếp bản gốc.'],
};

function RetentionIcon({ icon: Icon, tone }) {
  return <span className="sys-retention-icon" data-tone={tone} aria-hidden="true"><Icon /></span>;
}

function PolicyTable({ data, formProps, onEdit }) {
  const [selected, setSelected] = useState('');
  return <section className="sys-card sys-policy-card">
    <header className="sys-retention-heading">
      <h3><RetentionIcon icon={Database} />Chính sách lưu trữ</h3>
      <span className="sys-retention-count">{data.length} nhóm dữ liệu</span>
    </header>
    <table className="sys-table sys-policies" aria-label="Chính sách lưu trữ">
      <thead><tr><th>Nhóm dữ liệu</th><th>Thời hạn lưu</th><th>Cách xử lý</th><th><span className="sys-sr-only">Thao tác</span></th></tr></thead>
      <tbody>{data.map(({ dataset, retentionDays, mode }) => {
        const label = datasetLabels[dataset];
        const [icon, tone] = datasetIcons[dataset] || [Database, 'gray'];
        const open = selected === dataset;
        const action = (open ? 'Thu gọn' : 'Điều chỉnh') + ' · ' + label;
        return <Fragment key={dataset}>
          <tr className="sys-policy-row">
            <td><strong><RetentionIcon icon={icon} tone={tone} />{label || dataset}</strong></td>
            <td><span className="sys-retention-days">{count(retentionDays)}</span> ngày</td>
            <td><span className="sys-retention-mode" data-mode={mode}>{retentionModes[mode] || mode}</span></td>
            <td>{label && <button className="sys-policy-edit" type="button" aria-expanded={open} title={action} aria-label={action}
              disabled={formProps.disabled} onClick={() => { setSelected(open ? '' : dataset); onEdit(); }}>
              {open ? <X /> : <Pencil />}
            </button>}</td>
          </tr>
          {open && <tr className="sys-policy-form"><td colSpan={4}>
            <h4>Điều chỉnh · {label}</h4>
            {['alert', 'alert_recipient'].includes(dataset) && <p>Cảnh báo và người nhận cảnh báo dùng chung thời hạn và cách xử lý.</p>}
            {['days', 'mode'].map(field => {
              const spec = retentionSpec(dataset, field);
              return <SettingForm {...formProps} key={spec.key} settingKey={spec.key} spec={spec}
                effective={field === 'days' ? retentionDays : mode} />;
            })}
          </td></tr>}
        </Fragment>;
      })}</tbody>
    </table>
    {!data.length && <p className="sys-empty">Chưa có chính sách lưu trữ.</p>}
  </section>;
}

function RetentionRun({ policies, disabled, setBusy }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const lock = useRef(false);
  const report = useRef(null);
  const executable = result?.dryRun === true && result.executionEnabled === true
    && !result.datasets.some(item => item.error || item.truncated);
  useEffect(() => {
    if (result) report.current?.focus();
  }, [result]);

  async function run(dryRun) {
    if (lock.current || disabled || (!dryRun && (!executable || !confirmed))) return;
    lock.current = true;
    setBusy(true);
    setRunning(true);
    setConfirmed(false);
    setResult(null);
    setError('');
    try {
      const value = await api.runRetention(dryRun);
      if (value?.dryRun !== dryRun || !retentionReportMatches(policies, value.datasets)) {
        throw Error('Kết quả thiếu dữ liệu hoặc khác chính sách đang hiển thị. Hãy tải lại để kiểm tra.');
      }
      setResult(value);
      if (!dryRun) {
        if (value.datasets.some(item => item.error || item.truncated)) {
          toast.warning('Xử lý dữ liệu chưa hoàn tất.', 'Xem kết quả theo từng nhóm dữ liệu.');
        } else toast.success('Đã xử lý dữ liệu hết hạn.');
      }
    } catch (cause) {
      const message = dryRun ? 'Không tạo được bản xem trước.' : 'Không xác nhận được kết quả xử lý. Kiểm tra nhật ký trước khi thử lại.';
      setError(message + (cause.message ? ' ' + cause.message : ''));
    } finally {
      lock.current = false;
      setBusy(false);
      setRunning(false);
    }
  }

  return <aside className="sys-retention-side">
    <section className="sys-card sys-retention-run">
      <SettingsArt name="database" />
      <h3>Dữ liệu hết hạn</h3>
      <p>Kiểm tra trước khi xử lý dữ liệu.</p>
      <button type="button" className="sys-button sys-primary" disabled={disabled || !policies.length} onClick={() => run(true)}>
        <Eye />{running ? 'Đang xử lý…' : 'Chạy xem trước'}
      </button>
      <Feedback error={error} />
    </section>
    {result && <section className="sys-card sys-report" tabIndex={-1} ref={report}>
      <h3>{result.dryRun ? 'Kết quả xem trước' : 'Kết quả xử lý'}</h3>
      <p>{timestamp(result.completedAt)}</p>
      <dl>{result.datasets.map(item => <div key={item.dataset}>
        <dt>{datasetLabels[item.dataset] || item.dataset}</dt>
        <dd>{count(item.eligible)} hết hạn</dd>
        <dd>{result.dryRun ? retentionModes[item.mode] || item.mode : count(item.archived) + ' lưu trữ · ' + count(item.deleted) + ' xóa'}</dd>
        {item.error && <dd className="sys-caution">{item.error}</dd>}
        {item.truncated && <dd>Còn dữ liệu cần xử lý ở lần sau.</dd>}
      </div>)}</dl>
      {result.dryRun && (executable ? <div className="sys-stack">
        <p className="sys-notice"><CircleAlert />Khi thực hiện, máy chủ sẽ xóa các bản gốc hết hạn thuộc nhóm lưu trữ hoặc xóa.</p>
        <label className="sys-checkbox"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={disabled} />
          Tôi đã kiểm tra kết quả và xác nhận xử lý dữ liệu hết hạn.</label>
        <button type="button" className="sys-button sys-danger" disabled={!confirmed || disabled} onClick={() => run(false)}>Thực hiện xử lý</button>
      </div> : <p className="sys-notice">{result.executionEnabled ? 'Kiểm tra lỗi trước khi xem lại kết quả.' : 'Máy chủ đang khóa xử lý thật.'}</p>)}
    </section>}
    <section className="sys-card sys-retention-legend">
      <h3>Cách xử lý</h3>
      {Object.entries(modes).map(([mode, [icon, tone, text]]) => <div key={mode}>
        <RetentionIcon icon={icon} tone={tone} />
        <div><strong>{retentionModes[mode]}</strong><p>{text}</p></div>
      </div>)}
    </section>
  </aside>;
}

export default function RetentionSettings({ settings, policies, busy, setBusy, reload, revision }) {
  const [edit, setEdit] = useState(0);
  const data = Array.isArray(policies.data) ? policies.data : null;
  const error = policies.error || (!data && !policies.loading && 'Chính sách lưu trữ từ máy chủ không đúng định dạng.');
  const disabled = busy || settings.loading || !!settings.error || policies.loading || !data;
  const formProps = { rows: settings.data || [], onSaved: reload, setBusy, disabled };
  return <div className="sys-stack sys-retention">
    <Feedback error={settings.error} />
    <Feedback error={error} />
    {policies.loading && !data && <div className="sys-card sys-placeholder">Đang tải chính sách lưu trữ…</div>}
    {data && <>
      <div className="sys-retention-layout">
        <PolicyTable data={data} formProps={formProps} onEdit={() => setEdit(value => value + 1)} />
        <RetentionRun key={revision + '-' + edit} policies={data} disabled={disabled} setBusy={setBusy} />
      </div>
      {settings.data && <Details title="Cấu hình xử lý" icon={SlidersHorizontal} meta="Nâng cao">
        {Object.keys(settingSpecs).filter(key => key.startsWith('retention.')).map(key =>
          <SettingForm {...formProps} key={key} settingKey={key} />)}
      </Details>}
    </>}
  </div>;
}
