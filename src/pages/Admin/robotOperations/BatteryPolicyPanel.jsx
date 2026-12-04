import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { confirmAction } from '../../../shared/ui/appDialog.js';
import { readCatalog } from '../../../shared/api/contractRequest.js';
import { apiRequest } from '../../../shared/api/client.js';
import { getSession } from '../../../shared/session/session.js';
import { readAlertPage } from '../../../features/monitoring/monitoringApi.js';
import { notificationLabels } from '../../../features/monitoring/monitoringModel.js';
import { useMonitoringData } from '../../../features/monitoring/useMonitoringData.js';
import { batteryStateLabel } from '../../../features/robotOperations/batteryPolicy.js';
import Icon from '../liveOperations/OperationsIcon.jsx';
import BatteryTestPanel from './BatteryTestPanel.jsx';
import { useBatteryRobot } from './useBatteryRobot.js';
import './batteryPolicy.css';

const displayName = (...names) => names.find(name => typeof name === 'string' && name.trim() && name.trim().toLowerCase() !== 'string')?.trim();
const robotName = robot => displayName(robot?.robotName, robot?.robotCode, robot?.robotId);
const chargerName = charger => displayName(charger?.endpointName, charger?.endpointCode, charger?.endpointId);
const localTime = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const localDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
function timeLabel(value, includeDate = false) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '—';
  return localTime.format(date) + (includeDate ? ' · ' + localDate.format(date) : '');
}
const percentLabel = value => value == null ? '—' : `${value}%`;

function BatteryReading({ view }) {
  const { percent, level, fresh, batteryNote, capturedAt, voltageV, batteryError } = view;
  return <article className="bp-reading" data-level={level} data-fresh={fresh}>
    <h3><Icon name="battery" /> Mức pin</h3>
    <div className="bp-reading-line">
      <strong className="bp-percent">{percent == null ? '—' : <>{percent}<span>%</span></>}</strong>
      <span className="bp-reading-note">{level === 'critical' ? 'Pin nguy cấp' : level === 'low' ? 'Pin thấp' : batteryNote}</span>
    </div>
    <div className="bp-gauge" aria-hidden="true"><i style={{ width: `${percent ?? 0}%` }} /></div>
    <dl className="bp-reading-meta"><div><dt>Điện áp</dt><dd>{voltageV == null ? '—' : `${voltageV} V`}</dd></div>
      <div><dt>Lần đo gần nhất</dt><dd>{timeLabel(view.sensorCapturedAt || capturedAt, true)}</dd></div></dl>
    {batteryError && <p role="alert" className="bp-read-error">{batteryError}</p>}
  </article>;
}

const thresholds = [
  { field: 'lowThreshold', name: 'Cảnh báo pin thấp', sign: '≤', tone: 'low' },
  { field: 'criticalThreshold', name: 'Tự động về sạc', sign: '≤', tone: 'critical' },
  { field: 'rearmThreshold', name: 'Phục hồi', sign: '≥', tone: 'normal' },
];

function BatteryThresholds({ policy }) {
  return <section className="bp-card bp-thresholds"><h3><Icon name="activity" /> Ngưỡng xử lý pin</h3>
    <dl>{thresholds.map(({ field, name, sign, tone }) => <div key={field}>
      <dt><i className={`bp-dot bp-dot-${tone}`} />{name}</dt><dd>{policy?.[field] == null ? '—' : <><small>{sign}</small> {percentLabel(policy[field])}</>}</dd>
    </div>)}</dl>
  </section>;
}

function OpenBatteryAlerts({ alerts, id }) {
  const rows = alerts.value?.content || [];
  const params = new URLSearchParams({ type: 'BATTERY', status: 'OPEN', robotId: id });
  return <section className="bp-card bp-alerts">
    <header className="bp-card-head"><h3><Icon name="alert" /> Cảnh báo đang mở {alerts.value && <span className="bp-count">{alerts.value.totalElements}</span>}</h3>
      <Link className="bp-link" to={`/admin/alerts?${params}`}>Xem tất cả <span aria-hidden="true">→</span></Link></header>
    {alerts.error && <p role="alert" className="bp-error">Chưa cập nhật được cảnh báo pin. {alerts.error}</p>}
    {rows.length > 0 ? <ul>{rows.map(alert => <li key={alert.alertId}>
      <i className={`bp-dot bp-dot-${alert.notificationType === 'LOW_BATTERY' ? 'low' : 'critical'}`} />
      <div><strong>{notificationLabels[alert.notificationType] || 'Cảnh báo pin'}</strong><p>{alert.message}</p></div>
      <time title={timeLabel(alert.createdAt, true)} dateTime={alert.createdAt}>{timeLabel(alert.createdAt)}</time>
    </li>)}</ul> : !alerts.error && <p className="bp-alert-empty">{alerts.value ? 'Robot này hiện chưa có cảnh báo pin mở.' : 'Đang tải cảnh báo…'}</p>}
  </section>;
}

export default function BatteryPolicyPanel() {
  const [params, setParams] = useSearchParams();
  const [robots, setRobots] = useState(null);
  const [catalogError, setCatalogError] = useState('');
  const [catalogRevision, setCatalogRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readCatalog('GET /api/v1/robots', { signal: controller.signal }).then(list => {
      if (!controller.signal.aborted) { setRobots(list); setCatalogError(''); }
    }).catch(error => { if (!controller.signal.aborted) setCatalogError(error.message); });
    return () => controller.abort();
  }, [catalogRevision]);
  const requestedId = params.get('robotId');
  const selected = requestedId ? robots?.find(robot => robot.robotId === requestedId) : robots?.[0];
  function selectRobot(id) {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('tab', 'battery');
      next.set('robotId', id);
      return next;
    });
  }
  return <RobotBatteryDetails key={selected?.robotId || ''} selected={selected} robots={robots || []}
    missing={!!requestedId && !!robots && !selected} loading={robots === null && !catalogError}
    catalogError={catalogError} reloadCatalog={() => setCatalogRevision(value => value + 1)} selectRobot={selectRobot} />;
}

function RobotBatteryDetails({ selected, robots, missing, loading, catalogError, reloadCatalog, selectRobot }) {
  const id = selected?.robotId;
  const admin = getSession()?.account?.role === 'ADMIN';
  const [manualBusy, setManualBusy] = useState(false), [testBusy, setTestBusy] = useState(false);
  const [actionError, setActionError] = useState(''), [notice, setNotice] = useState('');
  const busy = manualBusy || testBusy;
  const lock = useRef(false), alive = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const view = useBatteryRobot(selected, busy);
  const { robot, policy, chargers, policyError, chargerError, target, endpointId, returnUnderway } = view;
  const alerts = useMonitoringData('GET /api/v1/alerts', { type: 'BATTERY', status: 'OPEN', robotId: id, page: 0, size: 3 },
    { enabled: !!id, auto: true, loader: readAlertPage });
  const targetName = chargerName(target);
  const immobile = view.offline || robot?.status === 'RETIRED' || policy?.blockedReason === 'ROBOT_UNAVAILABLE';
  const fixedTarget = immobile || returnUnderway || policy?.testMode;
  const statusLabel = policy ? batteryStateLabel(policy.state) : policyError?.unsupported ? 'Chưa hỗ trợ trên máy chủ' : policyError ? 'Chưa có dữ liệu' : 'Đang tải…';
  let statusDetail = view.blockedReason;
  if (view.offline) statusDetail = [
    'Robot đang ngoại tuyến. Chờ robot kết nối lại để gửi lệnh về sạc.',
    policy?.blockedReason !== 'ROBOT_UNAVAILABLE' && view.blockedReason,
  ].filter(Boolean).join(' ');
  else if (robot?.status === 'RETIRED') statusDetail = 'Robot đã ngừng hoạt động.';
  else if (policy?.testMode) statusDetail = `Đang kiểm thử với mức pin ${percentLabel(policy.requestedPercent)}.`;
  else if (policy?.state === 'ARRIVED') statusDetail = 'Robot đã đến trạm. Chưa có tín hiệu xác nhận đang nạp điện.';

  function refresh() { view.refresh(); alerts.refresh(); reloadCatalog(); }
  function testChanged(result) {
    if (!alive.current) return;
    view.acceptPolicy(result);
    alerts.refresh();
  }
  async function requestReturn() {
    if (!view.canReturn || busy || lock.current) return;
    lock.current = true; setManualBusy(true); setActionError(''); setNotice('');
    try {
      const destination = chargerName(chargers.find(item => item.endpointId === endpointId)) || 'điểm sạc do hệ thống chọn';
      const confirmed = await confirmAction(`Yêu cầu ${robotName(robot)} về ${destination}? Robot có thể dừng nhiệm vụ hiện tại để di chuyển.`);
      if (!confirmed || !alive.current) return;
      const result = await apiRequest(`/api/v1/robots/${encodeURIComponent(id)}/return-to-charger`, {
        method: 'POST', body: endpointId ? { endpointId } : {}, retry: false, signal: AbortSignal.timeout(15000),
      });
      if (result?.robotId !== id || !result.state) throw Error('Chưa xác minh được phản hồi cho robot đã chọn.');
      if (alive.current) { view.acceptPolicy(result); setNotice('Đã tiếp nhận yêu cầu về sạc.'); alerts.refresh(); }
    } catch (error) { if (alive.current) setActionError(error.message); }
    finally { lock.current = false; if (alive.current) setManualBusy(false); }
  }

  return <section className="bp-panel" aria-label="Pin và về sạc">
    <header className="bp-heading"><div><h2>Pin &amp; về sạc</h2>
      <p>{view.updatedAt ? `Cập nhật lúc ${timeLabel(view.updatedAt)}` : 'Theo dõi trạng thái pin của robot'}</p></div>
      <div className="bp-tools"><label className="bp-picker"><Icon name="robot" /><select aria-label="Chọn robot" disabled={busy || !robots.length} value={id || ''} onChange={e => selectRobot(e.target.value)}>
        {!id && <option value="">Chọn robot</option>}{robots.map(item => <option key={item.robotId} value={item.robotId}>{robotName(item)}</option>)}
      </select></label><button className="bp-refresh" type="button" aria-label="Tải lại" title="Tải lại" disabled={busy} onClick={refresh}><Icon name="refresh" /></button></div>
    </header>
    {catalogError && <p className="bp-error" role="alert">Chưa tải được danh sách robot. {catalogError}</p>}
    {missing && <p className="bp-error" role="alert">Robot trong liên kết không có trong danh sách của bạn. Hãy chọn một robot để tiếp tục.</p>}
    {!id && !missing && !catalogError && <p>{loading ? 'Đang tải danh sách robot…' : 'Chưa có robot để theo dõi.'}</p>}
    {id && <>
      <div className="bp-primary-grid">
        <BatteryReading view={view} />
        <section className="bp-card bp-chargers">
          <header className="bp-card-head"><h3><Icon name="pin" /> Điều phối về sạc</h3>
            <span role="status" className={`bp-state bp-state-${policy?.state || 'unknown'}`}>{statusLabel}</span></header>
          {policyError && <p className="bp-error" role="alert">{policyError.message}</p>}
          {statusDetail && <p className={immobile || view.blockedReason ? 'bp-blocker' : 'bp-status-note'}>{statusDetail}</p>}
          {(policy?.chargerEndpointId || fixedTarget || !admin) && <div className="bp-destination">
            <span>Trạm đích</span><strong className="bp-target">{targetName || (policy?.chargerEndpointId ? 'Trạm đã chọn' : policy ? 'Chưa có trạm đích' : '—')}</strong>
            {target?.endpointCode && target.endpointCode !== targetName && <small>{target.endpointCode}</small>}
          </div>}
          {chargerError && <p className="bp-error" role="alert">{chargerError.message}</p>}
          {admin && <div className="bp-dispatch-actions">
            {!fixedTarget && <label>Điểm sạc<select aria-label="Chọn điểm sạc" disabled={busy || !!chargerError || !chargers?.length} value={endpointId} onChange={e => view.setEndpoint(e.target.value)}>
              <option value="">{chargers === null ? 'Đang tải điểm sạc…' : chargers.length ? 'Tự chọn theo mã trạm' : 'Chưa có trạm sạc khả dụng'}</option>
              {chargers?.map(item => <option key={item.endpointId} value={item.endpointId}>{chargerName(item)}{item.endpointCode && item.endpointCode !== chargerName(item) ? ` · ${item.endpointCode}` : ''}</option>)}
            </select></label>}
            <button type="button" className="bp-return-button" disabled={busy || !view.canReturn} onClick={requestReturn}>{manualBusy ? 'Đang gửi yêu cầu…' : 'Yêu cầu về sạc'}</button>
          </div>}
          {policy?.returnJobId && <Link className="bp-link bp-job-link" to={`/admin/live-operations?jobId=${encodeURIComponent(policy.returnJobId)}`}>Xem tiến trình về sạc →</Link>}
          {actionError && <p className="bp-error" role="alert">{actionError}</p>}{notice && <p className="bp-notice" role="status">{notice}</p>}
          {policy && <div className="bp-admission"><span>Nhận nhiệm vụ mới</span><strong>{policy.foregroundBlocked ? 'Đang bị chặn' : 'Được phép'}</strong></div>}
        </section>
      </div>
      <div className="bp-secondary-grid"><BatteryThresholds policy={policy} /><OpenBatteryAlerts alerts={alerts} id={id} /></div>
      {admin && <BatteryTestPanel robotId={id} robotName={robotName(robot)} chargers={chargers || []} policy={policy}
        disabled={manualBusy || !policy || !!policyError} executionDisabled={immobile || returnUnderway} onChange={testChanged} onBusyChange={setTestBusy} />}
    </>}
  </section>;
}
