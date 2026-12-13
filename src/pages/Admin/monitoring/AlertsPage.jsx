import {
  ArrowUpRight, BatteryCharging, BatteryLow, BatteryWarning, Bell, Check, CircleAlert, ClipboardCheck,
  Clock3, Flag, Inbox, ListFilter, PackageCheck, PackageX, ScanLine, ShieldAlert, Siren, TriangleAlert, WifiOff,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useStaffAlertEvents } from '../../../features/monitoring/useStaffAlertEvents.js';
import { useMarkAdminNotificationRead } from '../../../features/monitoring/AdminNotifications.jsx';
import { useEffect, useRef, useState } from 'react';
import { getSession } from '../../../shared/session/session.js';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { toast } from '../../../shared/notifications/toast.js';
import { alertSignature, alertStates, availableAlertActions, batteryAlertTypes, dateQuery, newerAlert, notificationLabels, restrictedAlertType, severityLabels } from '../../../features/monitoring/monitoringModel.js';
import { applyAlertAction, readAlertPage } from '../../../features/monitoring/monitoringApi.js';
import { batteryDetailsUrl } from '../../../features/robotOperations/batteryPolicy.js';
import { useMonitoringData } from '../../../features/monitoring/useMonitoringData.js';
import {
  Badge, DateFields, Empty, Facts, FeedError, FeedStatus, Field, FilterButton, Filters, Frame, Metrics,
  Modal, Notice, RefreshButton, revealDetail, RelatedJob, SelectField, Tabs, Technical, number, stamp, clock, day,
} from './shared.jsx';
import MonitoringInbox, { InboxItem } from './MonitoringInbox.jsx';
import RestrictedAlertDetails, { restrictedReviewInfo } from './RestrictedAlertDetails.jsx';

const actionLabels = { 'false-alarm': 'Báo nhầm', acknowledge: 'Tiếp nhận', resolve: 'Xử lý xong', close: 'Đóng cảnh báo' };
const titleFor = alert => notificationLabels[alert?.notificationType] || alert?.notificationType || 'Cảnh báo hệ thống';
const typeFilters = { BATTERY: 'Pin robot', ...notificationLabels };
const batteryRobot = alert => batteryAlertTypes.includes(alert?.notificationType) ? alert.dataJson?.robot_id : null;
const isBatteryFilter = type => type === 'BATTERY' || batteryAlertTypes.includes(type);
const alertIcons = {
  [restrictedAlertType]: ShieldAlert, SOS: Siren, SOS_UNASSIGNED: Siren, WORKFLOW_FAILURE: PackageX,
  LOW_BATTERY: BatteryLow, CRITICAL_BATTERY: BatteryWarning, BATTERY_RETURN_BLOCKED: BatteryCharging,
  ROBOT_OFFLINE: WifiOff, DELIVERY_ARRIVED: PackageCheck,
};

function AlertRow({ item, account, active, onClick, showStatus }) {
  const robotId = batteryRobot(item);
  const review = item.notificationType === restrictedAlertType ? restrictedReviewInfo(item, account) : null;
  const time = review?.detectedAt || item.createdAt;
  const robot = item.dataJson?.robot_code || item.dataJson?.robot_name;
  const context = review ? [review.robot, review.zone] : [robot, item.message];
  const summary = context.filter(Boolean).join(' · ') || 'Chưa có mô tả';
  return <InboxItem active={active} onClick={onClick} icon={alertIcons[item.notificationType] || Bell}
    tone={item.severity === 'CRITICAL' ? 'red' : item.severity === 'WARNING' ? 'amber' : 'blue'}
    title={titleFor(item)}
    description={<>
      {summary}
      {showStatus && <span> · {alertStates[item.status] || item.status}</span>}
      {review && <span className="mw-assignment">Phụ trách · {review.assigned}</span>}
    </>}
    meta={<>
      <Badge value={item.severity} severity />
      <time title={stamp(time)}>{day(time) === day(Date.now()) ? clock(time).slice(0, 5) : stamp(time)}</time>
    </>}
    link={robotId && <Link className="mw-link" to={batteryDetailsUrl(robotId)} aria-label={`Xem robot ${item.dataJson.robot_code || robotId}`}>Xem robot <ArrowUpRight /></Link>}
  />;
}

export default function AlertsPage() {
  const [params, setParams] = useSearchParams();
  const [auto, setAuto] = useState(true);
  const initial = Object.fromEntries(['type', 'severity', 'from', 'to'].filter(key => params.get(key)).map(key => [key, params.get(key)]));
  if (params.get('robotId') && isBatteryFilter(initial.type)) initial.robotId = params.get('robotId');
  const requestedStatus = params.get('status');
  const status = requestedStatus === 'ALL' ? '' : Object.hasOwn(alertStates, requestedStatus) ? requestedStatus : 'OPEN';
  const update = (filters, nextStatus) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      for (const key of ['type', 'severity', 'from', 'to', 'robotId', 'alertId']) next.delete(key);
      for (const [key, value] of Object.entries(filters)) if (value) next.set(key, value);
      next.set('status', nextStatus || 'ALL');
      return next;
    });
  };
  const selectAlert = (id, replace = false) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (id) next.set('alertId', id);
      else next.delete('alertId');
      return next;
    }, { replace });
  };
  const account = getSession()?.account;
  return <AlertsWorkspace key={JSON.stringify([account?.accountId, account?.role, initial, status])} initial={initial} status={status}
    selectedId={params.get('alertId') || null} selectAlert={selectAlert} update={update} auto={auto} setAuto={setAuto} />;
}

function AlertsWorkspace({ initial, status, selectedId, selectAlert, update, auto, setAuto }) {
  const [page, setPage] = useState(0), [draft, setDraft] = useState(initial), [filterError, setFilterError] = useState('');
  const [customType, setCustomType] = useState(!!initial.type && !Object.hasOwn(typeFilters, initial.type));
  const [intent, setIntent] = useState(null);
  useEffect(() => {
    setIntent(null);
    if (selectedId) revealDetail('mw-alert-detail', true);
  }, [selectedId]);
  const session = getSession();
  let applied = {}, dateError = '';
  try { applied = dateQuery(initial); } catch (error) { dateError = error.message; }
  const [filtersOpen, setFiltersOpen] = useState(!!dateError);
  const list = useMonitoringData('GET /api/v1/alerts', { ...applied, ...(status ? { status } : {}), page, size: 20 }, { auto, enabled: !dateError, loader: readAlertPage });
  const fleetMetrics = session?.account?.role === 'ADMIN' && !initial.robotId;
  const openCount = useMonitoringData('GET /api/v1/alerts', { status: 'OPEN', page: 0, size: 1 }, { auto, enabled: fleetMetrics });
  const criticalCount = useMonitoringData('GET /api/v1/alerts', { status: 'OPEN', severity: 'CRITICAL', page: 0, size: 1 }, { auto, enabled: fleetMetrics });
  const detail = useMonitoringData('GET /api/v1/alerts/{id}', {}, { path: { id: selectedId }, enabled: !!selectedId, auto, merge: newerAlert });
  const stream = useStaffAlertEvents(() => { list.refresh(); detail.refresh(); }, auto && !isBatteryFilter(initial.type));
  const candidate = !detail.error && detail.value?.alertId === selectedId ? detail.value : null;
  const typeMatches = !initial.type || (initial.type === 'BATTERY'
    ? batteryAlertTypes.includes(candidate?.notificationType) : candidate?.notificationType === initial.type);
  const scopeMismatch = candidate && (!typeMatches || (initial.robotId && batteryRobot(candidate) !== initial.robotId));
  const alert = scopeMismatch ? null : candidate;
  useMarkAdminNotificationRead('alert', alert?.alertId);
  const incident = useMonitoringData('GET /api/v1/emergency-incidents/{id}', {}, { path: { id: alert?.incidentId }, enabled: !!alert?.incidentId, auto });
  const incidentData = incident.value?.incidentId === alert?.incidentId && !incident.stale ? incident.value : null;
  const actions = availableAlertActions(alert, session, incidentData);
  const rows = list.value?.content || [];
  const robotLabel = rows.find(item => item.dataJson?.robot_code)?.dataJson.robot_code || initial.robotId;
  const apply = () => { try { dateQuery(draft); update(draft, status); setPage(0); setFiltersOpen(false); setFilterError(''); } catch (error) { setFilterError(error.message); } };
  const reset = () => { setDraft({}); update({}, status); setCustomType(false); setPage(0); setFilterError(''); };
  const refresh = () => { list.refresh(); detail.refresh(); incident.refresh(); openCount.refresh(); criticalCount.refresh(); };
  const filterCount = Object.values(initial).filter(Boolean).length;
  const restricted = initial.type === restrictedAlertType;
  const toolbar = <>
    <Tabs label="Trạng thái cảnh báo" active={status} items={[[ '', 'Tất cả' ], ...Object.entries(alertStates)]} onChange={value => { update(initial, value); setPage(0); }} />
    <div className="mw-actions">
      <button type="button" className="mw-button" aria-pressed={restricted} onClick={() => {
        update({ ...initial, type: restricted ? undefined : restrictedAlertType, robotId: undefined }, status);
        setPage(0);
      }}><ScanLine />Vùng cấm</button>
      <FilterButton open={filtersOpen} count={filterCount} onClick={() => setFiltersOpen(!filtersOpen)} />
    </div>
  </>;
  const filters = filtersOpen ? <Filters onApply={apply} onReset={reset} error={filterError || dateError}>
      <SelectField label="Mức độ" value={draft.severity} onChange={severity => setDraft({ ...draft, severity })} options={Object.entries(severityLabels)} />
      <SelectField label="Loại thông báo" value={customType ? 'CUSTOM' : draft.type} options={[...Object.entries(typeFilters), ['CUSTOM', 'Nhập mã loại khác…']]} onChange={type => {
        setCustomType(type === 'CUSTOM'); setDraft({ ...draft, type: type === 'CUSTOM' ? '' : type, robotId: isBatteryFilter(type) ? initial.robotId : undefined });
      }} />
      {customType && <Field label="Mã loại thông báo"><input value={draft.type || ''} onChange={event => setDraft({ ...draft, type: event.target.value })} /></Field>}
      <DateFields value={draft} onChange={setDraft} />
    </Filters> : filterCount > Number(restricted) && <div className="mw-applied">
      <span>{[severityLabels[initial.severity] || initial.severity, typeFilters[initial.type] || initial.type,
        initial.from && 'Từ ' + initial.from, initial.to && 'Đến ' + initial.to].filter(Boolean).join(' · ')}</span>
      <button type="button" className="mw-link" onClick={reset}>Đặt lại</button>
    </div>;
  let detailContent;
  if (!selectedId) {
    detailContent = <Empty title="Chọn một cảnh báo">Nội dung, đối tượng liên quan và thao tác phù hợp sẽ hiển thị tại đây.</Empty>;
  } else if (detail.error) {
    detailContent = <FeedError feed={detail} />;
  } else if (scopeMismatch) {
    detailContent = <Notice>Cảnh báo trong liên kết thuộc bộ lọc khác.</Notice>;
  } else if (!alert) {
    detailContent = <p role="status">Đang tải chi tiết…</p>;
  } else {
    detailContent = <AlertDetail alert={alert} account={session?.account} actions={actions} detail={detail} auto={auto}
      disabled={!!intent} onAction={action => setIntent({ action, alert, accountId: session.account.accountId, role: session.account.role })} />;
  }
  return <Frame title="Cảnh báo" feed={list} auto={auto} actions={<>
    <label className="mw-auto"><input type="checkbox" checked={auto} onChange={event => setAuto(event.target.checked)} />Tự cập nhật</label>
    <RefreshButton feed={{ ...list, refresh }} />
  </>}>
    <Metrics items={fleetMetrics ? [
      ['Đang mở', openCount.stale ? '—' : number(openCount.value?.totalElements), null, Inbox, 'blue'],
      ['Khẩn cấp đang mở', criticalCount.stale ? '—' : number(criticalCount.value?.totalElements), null, TriangleAlert, 'red'],
      ['Phù hợp bộ lọc', number(list.value?.totalElements), null, ListFilter, 'green'],
    ] : [
      ['Phù hợp bộ lọc', number(list.value?.totalElements), null, ListFilter, 'blue'],
      ['Khẩn cấp trên trang này', number(rows.filter(item => item.severity === 'CRITICAL').length), null, CircleAlert, 'red'],
      ['Cần xác nhận trên trang này', number(rows.filter(item => item.requireAck && item.status === 'OPEN').length), null, ClipboardCheck, 'amber'],
    ]} />
    {initial.robotId && <Notice><div className="mw-actions">
      <span>Cảnh báo pin của <strong>{robotLabel}</strong></span>
      <button type="button" className="mw-link" onClick={() => update({ ...initial, robotId: undefined }, status)}>Xem tất cả robot</button>
    </div></Notice>}
    {session?.account?.role === 'STAFF' && auto && <p className="mw-muted" role="status">
      {stream === 'live' ? 'Thông báo giao hàng được cập nhật trực tiếp. Danh sách cảnh báo tự làm mới định kỳ.' : 'Danh sách cảnh báo tự làm mới định kỳ.'}
    </p>}
    <FeedError feed={list} />
    <MonitoringInbox toolbar={toolbar} filters={filters} listLabel="Danh sách cảnh báo"
      detailLabel="Chi tiết cảnh báo" detailId="mw-alert-detail" selectedId={selectedId} onClose={() => selectAlert(null)}
      feed={list} page={page} onPage={value => { setPage(value); if (selectedId) selectAlert(null, true); }} detail={detailContent}>
      {!rows.length && !list.loading && <Empty title="Chưa có cảnh báo phù hợp">Thay đổi trạng thái hoặc bộ lọc để tra cứu các thông báo khác.</Empty>}
      {rows.map(item => <AlertRow key={item.alertId} item={item} account={session?.account}
        active={item.alertId === selectedId} showStatus={!status}
        onClick={() => item.alertId === selectedId ? revealDetail('mw-alert-detail', true) : selectAlert(item.alertId)} />)}
    </MonitoringInbox>
    {alert && intent?.alert.alertId === alert.alertId && <AlertAction intent={intent} onRefresh={refresh} onClose={() => setIntent(null)} onFresh={value => detail.accept(value)} onSaved={value => {
      detail.accept(value); setIntent(null);
      toast.success('Đã cập nhật cảnh báo', `Trạng thái: ${alertStates[value.status] || value.status}.`);
      refresh();
    }} />}
  </Frame>;
}

function AlertDetail({ alert, account, actions, detail, auto, disabled, onAction }) {
  const isRestricted = alert.notificationType === restrictedAlertType;
  const batteryRobotId = batteryRobot(alert);
  return <>
    <div className="mw-detail-top"><Badge value={alert.severity} severity /><Badge value={alert.status} /></div>
    <h3>{titleFor(alert)}</h3>
    <p className="mw-message">{alert.message || 'Chưa có mô tả'}</p>
    {isRestricted && <RestrictedAlertDetails alert={alert} account={account} />}
    {(detail.stale || detail.loading) && <FeedStatus feed={detail} auto={auto} />}
    {alert.notificationType === 'WORKFLOW_FAILURE' && <Notice>Tiếp nhận và phục hồi tại công việc liên quan. Cảnh báo này được đóng theo kết quả đối soát công việc.</Notice>}
    {!alert.requireAck && alert.status === 'OPEN' && <Notice>Thông báo này không yêu cầu xác nhận tiếp nhận.</Notice>}
    {alert.expiresAt && Date.parse(alert.expiresAt) <= Date.now() && <Notice>Thời hạn xác nhận đã hết. Kiểm tra công việc hoặc sự cố liên quan trước khi xử lý.</Notice>}
    {alert.incidentId && <><Notice>Trạng thái cảnh báo phụ thuộc vào sự cố liên quan. Xử lý sự cố trước khi xác nhận hoàn tất hoặc đóng cảnh báo.</Notice><Link className="mw-link" to={`/admin/emergency-center?incidentId=${encodeURIComponent(alert.incidentId)}`}>Mở sự cố liên quan →</Link></>}
    {batteryRobotId && <Link className="mw-link" to={batteryDetailsUrl(batteryRobotId)}>Xem robot{alert.dataJson.robot_code ? ` · ${alert.dataJson.robot_code}` : ''} →</Link>}
    <RelatedJob jobId={alert.dataJson?.job_id || alert.dataJson?.jobId} />
    {!actions.length && alert.requireAck && alert.status === 'OPEN' && !alert.incidentId && alert.notificationType !== 'WORKFLOW_FAILURE' && <p className="mw-muted">Chỉ tài khoản nhận cảnh báo hoặc nhân viên có quyền phù hợp mới có thể tiếp nhận.</p>}
    {!isRestricted && <Facts items={[
      ['Tạo lúc', stamp(alert.createdAt), Clock3],
      ['Yêu cầu xác nhận', alert.requireAck ? 'Có' : 'Không', ClipboardCheck],
    ]} />}
    {alert.expiresAt && <Facts items={[[ 'Hết hạn xác nhận', stamp(alert.expiresAt), Clock3 ]]} />}
    <Technical value={alert}>
      <Facts items={[
        ...(isRestricted ? [['Tạo lúc', stamp(alert.createdAt)]] : []),
        ...(!alert.expiresAt ? [['Hết hạn xác nhận', 'Không đặt thời hạn']] : []),
        ['Chính sách xác nhận', alert.ackPolicy === 'ALL' ? 'Tất cả người nhận' : 'Một người nhận phù hợp'],
      ]} />
    </Technical>
    {actions.length > 0 && <div className="mw-actions mw-alert-actions">
      {Object.keys(actionLabels).filter(action => actions.includes(action)).map(action =>
        <button key={action} type="button" className={action === 'false-alarm' ? 'mw-button' : 'mw-button mw-primary'}
          disabled={detail.stale || detail.loading || disabled} onClick={() => onAction(action)}>
          {action === 'false-alarm' ? <Flag /> : <Check />}{actionLabels[action]}
        </button>)}
    </div>}
  </>;
}

function AlertAction({ intent, onClose, onFresh, onSaved, onRefresh }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [changed, setChanged] = useState(false), [checked, setChecked] = useState(false);
  const [reason, setReason] = useState('');
  const falseAlarm = intent.action === 'false-alarm';
  const validReason = reason.trim().length >= 5 && reason.trim().length <= 500;
  const restricted = intent.alert.notificationType === restrictedAlertType;
  const lock = useRef(false);
  const submit = async event => {
    event.preventDefault(); if (lock.current || changed) return;
    if (!checked) { setError('Vui lòng kiểm tra và xác nhận trước khi gửi.'); return; }
    if (falseAlarm && !validReason) { setError('Nhập lý do báo nhầm từ 5 đến 500 ký tự.'); return; }
    lock.current = true; setBusy(true); setError('');
    let submitted = false;
    try {
      const fresh = await callBackend('GET /api/v1/alerts/{id}', { path: { id: intent.alert.alertId } });
      const current = getSession();
      if (current?.account?.accountId !== intent.accountId || current?.account?.role !== intent.role || fresh?.alertId !== intent.alert.alertId) {
        setChanged(true); throw Error('Tài khoản hoặc cảnh báo đã thay đổi. Vui lòng mở lại thao tác.');
      }
      onFresh(fresh);
      if (alertSignature(fresh) !== alertSignature(intent.alert)) { setChanged(true); throw Error('Cảnh báo đã thay đổi. Đóng biểu mẫu, kiểm tra trạng thái mới và mở lại thao tác.'); }
      const incident = fresh.incidentId ? await callBackend('GET /api/v1/emergency-incidents/{id}', { path: { id: fresh.incidentId } }) : null;
      const latestSession = getSession();
      if (latestSession?.account?.accountId !== intent.accountId || latestSession?.account?.role !== intent.role || !availableAlertActions(fresh, latestSession, incident).includes(intent.action)) { setChanged(true); throw Error('Điều kiện hoặc quyền xử lý đã thay đổi. Vui lòng kiểm tra lại cảnh báo.'); }
      submitted = true;
      const result = await applyAlertAction(fresh.alertId, intent.action, falseAlarm ? reason.trim() : undefined);
      if (result?.alertId !== fresh.alertId || !result.status) throw Error('Chưa nhận được trạng thái xác nhận từ máy chủ. Tải lại cảnh báo trước khi thử lại.');
      onSaved(result);
    } catch (cause) {
      toast.error('Không thể cập nhật cảnh báo', cause.message);
      if (submitted) { setChanged(true); onRefresh(); }
    }
    finally { lock.current = false; setBusy(false); }
  };
  const description = falseAlarm ? 'Ghi nhận lý do báo nhầm và kết thúc rà soát cảnh báo này.'
    : restricted && intent.action === 'acknowledge' ? 'Tiếp nhận để tiếp tục kiểm tra tình huống tại vùng cấm.'
    : intent.action === 'acknowledge' ? 'Xác nhận tiếp nhận có thể hoàn tất bước thông báo đang chờ trong quy trình.'
    : 'Máy chủ sẽ kiểm tra trạng thái cảnh báo và sự cố liên quan trước khi ghi nhận.';
  return <Modal title={actionLabels[intent.action]} onClose={onClose} busy={busy}>
    <form onSubmit={submit}>
      <div className="mw-review"><strong>{titleFor(intent.alert)}</strong><p className="mw-message">{intent.alert.message}</p></div>
      <p className="mw-muted">{description}</p>
      {falseAlarm && <Field label="Lý do báo nhầm">
        <textarea rows={3} required minLength={5} maxLength={500} aria-describedby="false-alarm-reason-help"
          value={reason} disabled={busy || changed} onChange={event => setReason(event.target.value)}/>
        <small id="false-alarm-reason-help">Từ 5 đến 500 ký tự.</small>
      </Field>}
      <label className="mw-confirm"><input type="checkbox" checked={checked} disabled={busy || changed} onChange={event => setChecked(event.target.checked)} />Tôi đã kiểm tra nội dung và xác nhận thao tác này</label>
      {error && <p className="mw-form-error" role="alert">{error}</p>}
      <footer className="mw-actions">
        <button className="mw-button" type="button" disabled={busy} onClick={onClose}>Đóng biểu mẫu</button>
        <button className="mw-button mw-primary" disabled={busy || changed || (falseAlarm && (!checked || !validReason))} type="submit">{busy ? 'Đang gửi…' : 'Xác nhận'}</button>
      </footer>
    </form>
  </Modal>;
}
