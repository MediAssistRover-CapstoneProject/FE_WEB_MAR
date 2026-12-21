import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, Bot, Check, Clock3, ListChecks, MapPin, ShieldAlert, UserRoundCheck } from 'lucide-react';
import { useAdminNotifications, useMarkAdminNotificationRead } from '../../../features/monitoring/AdminNotifications.jsx';
import { availableAlertActions, newerAlert } from '../../../features/monitoring/monitoringModel.js';
import { useMonitoringData } from '../../../features/monitoring/useMonitoringData.js';
import { HISTORY_INCIDENT_STATUSES, incidentPresentation } from '../../../features/operations/emergencyCenter.js';
import { normalizeRestrictedAlert } from '../../../features/operations/restrictedIncidents.js';
import { getSession } from '../../../shared/session/session.js';
import { toast } from '../../../shared/notifications/toast.js';
import AlertAction, { actionLabels } from '../monitoring/AlertAction.jsx';
import { restrictedReviewInfo } from '../monitoring/RestrictedAlertDetails.jsx';
import { Badge, IncidentSection, Severity } from './IncidentParts.jsx';
import RestrictedMedia from './RestrictedMedia.jsx';

const mobile = window.matchMedia('(max-width: 680px)');
function subscribeMobile(listener) {
  mobile.addEventListener('change', listener);
  return () => mobile.removeEventListener('change', listener);
}
const readMobile = () => mobile.matches;
const time = (value, full = false) => {
  const at = Date.parse(value);
  if (!Number.isFinite(at)) return 'Chưa ghi nhận';
  const date = new Date(at);
  return date.toLocaleString('vi-VN', { timeStyle: 'medium',
    dateStyle: full || date.toDateString() !== new Date().toDateString() ? 'short' : undefined });
};

function ReviewDetails({ incident, account, info, finished }) {
  const { alert } = incident;
  const assigned = info.responder || restrictedReviewInfo(alert, account).assigned;
  const owner = incident.acknowledgedByAccountId ? info.owner : info.responder;
  const progress = [[incident.occurredAt, `${info.robot} phát hiện người trong vùng cấm tại ${incident.zoneName}.`]];
  if (incident.acknowledgedAt) progress.push([incident.acknowledgedAt, `${info.owner} đã tiếp nhận.`]);
  if (finished) progress.push([null, incident.status === 'FALSE_ALARM'
    ? `${info.resolver || 'Người phụ trách'} xác nhận báo nhầm.` : 'Đã xử lý xong.']);
  return <div className="ec-details">
    <IncidentSection className="ec-coordination" icon={UserRoundCheck} title="Người phụ trách"
      meta={owner || 'Chưa phân công'} defaultOpen={finished}>
      <section className="ec-info-card"><dl>
        <div><dt>Phân công</dt><dd>{assigned}</dd></div>
        <div><dt>Đã tiếp nhận</dt><dd>{info.owner}</dd></div>
        {info.resolver && <div><dt>Xác nhận kết quả</dt><dd>{info.resolver}</dd></div>}
      </dl></section>
    </IncidentSection>
    <IncidentSection className="ec-progress" icon={ListChecks} title="Tiến trình xử lý"
      meta={`${progress.length} mốc`} defaultOpen={finished}>
      <ol className="ec-zone-events">{progress.map(([at, label], index) =>
        <li key={index}>{at && <time dateTime={at}>{time(at)}</time>}{label}</li>)}</ol>
    </IncidentSection>
    <IncidentSection className="ec-description-details" icon={ShieldAlert} title="Thông tin vùng cấm" meta={incident.zoneName}>
      <section className="ec-description">
        <p>{alert.message || incident.zoneName}</p>
        <p>{info.map} · {info.robot}</p>
        <p>Mã cảnh báo · {alert.alertId}</p>
      </section>
    </IncidentSection>
  </div>;
}

export default function RestrictedIncidentDetail({ id, account, catalogs, tick, opened, history, onHistory, onBack, onRefresh }) {
  const compact = useSyncExternalStore(subscribeMobile, readMobile);
  const visible = !compact || opened;
  const [intent, setIntent] = useState(null);
  const { refreshUnread } = useAdminNotifications();
  const panel = useRef(null);
  const detail = useMonitoringData('GET /api/v1/alerts/{id}', {}, {
    path: { id }, enabled: visible, refreshKey: tick, merge: newerAlert,
  });
  const alert = !detail.stale && detail.value?.alertId === id ? detail.value : null;
  const incident = alert && normalizeRestrictedAlert(alert);
  const finished = !!incident && HISTORY_INCIDENT_STATUSES.includes(incident.status);
  useMarkAdminNotificationRead('alert', opened && incident ? id : null);
  useEffect(() => {
    if (opened && compact) panel.current?.scrollIntoView({ block: 'start' });
  }, [opened, compact]);
  // Patrol links may not carry a status, or the review can finish before opening.
  useEffect(() => {
    if (finished && opened && !history && !intent) onHistory();
  }, [finished, opened, history, intent, onHistory]);
  if (!visible) return null;
  const back = compact && <button type="button" className="ec-zone-back" onClick={onBack}><ArrowLeft size={17}/>Danh sách sự cố</button>;
  if (!incident) {
    const error = detail.error || (detail.value && 'Cảnh báo này không thuộc nhóm phát hiện người vào vùng cấm.');
    return <section className="ec-detail" ref={panel}>{back}
      <div className="ec-empty" role={error ? 'alert' : 'status'}>{error || 'Đang tải chi tiết…'}
        {error && <button className="ec-button" onClick={detail.refresh}>Thử lại</button>}
      </div>
    </section>;
  }
  const info = incidentPresentation(incident, catalogs, account);
  const map = catalogs.maps.find(item => item.mapId === incident.mapId);
  const floor = map?.floorName || catalogs.floors.find(item => item.floorId === map?.floorId)?.floorName;
  const past = history || finished;
  const actions = past ? [] : availableAlertActions(alert, getSession());
  const open = action => setIntent({ action, alert, accountId: account.accountId, role: account.role });
  const save = next => {
    detail.accept(next);
    setIntent(null);
    const reviewed = normalizeRestrictedAlert(next);
    if (reviewed && HISTORY_INCIDENT_STATUSES.includes(reviewed.status)) {
      onHistory();
      toast.success(reviewed.status === 'FALSE_ALARM' ? 'Đã ghi nhận báo nhầm.' : 'Đã xử lý cảnh báo vùng cấm.');
    } else toast.success('Đã tiếp nhận cảnh báo vùng cấm.');
    refreshUnread?.();
    onRefresh();
  };
  const waiting = incident.status === 'OPEN';
  const canReceive = actions.includes('acknowledge');
  const guidance = waiting && !canReceive
    ? info.responder ? `Đã phân công cho ${info.responder}.` : 'Tài khoản hiện tại chưa thể tiếp nhận cảnh báo này.'
    : 'Kiểm tra camera và vị trí trên bản đồ.';
  return <article ref={panel} className="ec-detail ec-zone-detail" aria-label="Chi tiết sự cố">
    {back}
    <header className="ec-detail-header">
      <div className="ec-detail-kicker">
        <h3>Phát hiện người vào vùng cấm</h3>
        <Badge status={incident.status} zone/>
        <span className="ec-reference" title={alert.alertId}>#{id.slice(-8).toUpperCase()}</span>
      </div>
      <div className="ec-detail-meta">
        <span title={info.map}><MapPin size={16}/>{[incident.zoneName, floor || map?.mapName].filter(Boolean).join(' · ')}</span>
        <span><Bot size={17}/>{info.robot}</span>
        <span><Clock3 size={15}/><time dateTime={incident.occurredAt}>{time(incident.occurredAt, past)}</time></span>
        <Severity value={incident.severity}/>
      </div>
    </header>
    {past ? <section className="ec-next-step">
      <span><strong>Kết quả xử lý</strong>{incident.status === 'FALSE_ALARM'
        ? incident.resolutionNote || 'Đã xác nhận báo nhầm.' : finished ? `Đã xử lý cảnh báo tại ${incident.zoneName}.` : 'Cảnh báo đang được xử lý.'}</span>
      <RestrictedMedia alert={alert} account={account} catalogs={catalogs} history/>
    </section> : <>
      <RestrictedMedia alert={alert} account={account} catalogs={catalogs} history={false}/>
      <section className="ec-next-step">
        <span><strong>{waiting ? 'Chờ nhân viên tiếp nhận' : 'Đang xử lý'}</strong>{guidance}</span>
        <div className="ec-step-actions">
          {actions.includes('false-alarm') && <button className="ec-button ec-false-alarm" onClick={() => open('false-alarm')}>Báo nhầm</button>}
          {['acknowledge','resolve'].filter(action => actions.includes(action)).map(action =>
            <button className="ec-button ec-primary" key={action} onClick={() => open(action)}><Check size={17}/>{actionLabels[action]}</button>)}
        </div>
      </section>
    </>}
    <ReviewDetails incident={incident} account={account} info={info} finished={finished}/>
    {intent && <div className="mw-page"><AlertAction intent={intent} onClose={() => setIntent(null)}
      onFresh={detail.accept} onRefresh={onRefresh} onSaved={save}/></div>}
  </article>;
}
