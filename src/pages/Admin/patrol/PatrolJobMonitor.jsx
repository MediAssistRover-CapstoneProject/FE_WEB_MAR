import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { restrictedAlertsUrl } from '../../../features/monitoring/monitoringModel.js';
import { needsRecovery, selectedStep } from '../../../features/operations/liveOperations.js';
import { patrolApi } from '../../../features/patrol/patrolApi.js';
import { HOLD_LABELS, OPEN_PATROL_STATUSES, jobStatus, jobStopPending, patrolHoldSummary, patrolJobCheckpoints } from '../../../features/patrol/patrolModel.js';
import { Button, Empty, Icon, Modal } from '../../../shared/ui/WorkspaceControls.jsx';
import BrandMark from '../../../shared/ui/BrandMark.jsx';
import PatrolScheduleDialog from './PatrolScheduleDialog.jsx';
import './patrolRunDetails.css';

const phaseLabels = {
  MOVE: 'Di chuyển đến điểm',
  EXECUTE_SENSING: 'Quan sát tại điểm',
  WAIT: 'Đang chờ',
  SPEAK: 'Đang giao tiếp',
  ASK_CONFIRM: 'Đang chờ phản hồi',
};

const blockedLabels = {
  NOT_A_PATROL_JOB: 'Nhiệm vụ chưa hỗ trợ tiếp tục tuần tra.',
  NOT_SUSPENDED: 'Nhiệm vụ chưa ở trạng thái tạm dừng.',
  RESUME_DISABLED: 'Chưa được phép tự tiếp tục. Kiểm tra yêu cầu tạm dừng hoặc kết thúc.',
  ACTIVE_SUSPENSION_HOLDS: 'Một hoặc nhiều yêu cầu tạm dừng vẫn còn hiệu lực.',
  ROBOT_NOT_ASSIGNED: 'Nhiệm vụ chưa được giao robot.',
  ROBOT_NOT_IDLE: 'Robot chưa trở về trạng thái nghỉ.',
  VOICE_INTERACTION_ACTIVE: 'Robot đang giao tiếp với bệnh nhân.',
  MEDIA_ASSIST_ACTIVE: 'Robot đang thực hiện cuộc gọi hỗ trợ.',
  INCIDENT_ACTIVE: 'Robot đang xử lý một sự cố hoặc SOS.',
  RESTRICTED_REVIEW_ACTIVE: 'Đang xác minh cảnh báo khu vực hạn chế.',
  FALL_OBSERVATION_ACTIVE: 'Đang xác minh dấu hiệu ngã.',
  WAIT_POST_OBSERVATION_HEARTBEAT: 'Đang chờ robot báo lại trạng thái sau khi xác minh dấu hiệu ngã.',
  FOREGROUND_JOB_PENDING: 'Robot còn nhiệm vụ khác chưa kết thúc.',
  HIGHER_PRIORITY_JOB_PENDING: 'Đang chờ nhiệm vụ có mức ưu tiên cao hơn.',
  UNRESOLVED_PI_OPERATION: 'Đang chờ xác nhận thao tác hiện tại của robot.',
  MQTT_ROBOT_NOT_READY: 'Kết nối robot chưa sẵn sàng để tiếp tục.',
  PATROL_MAP_CHANGED: 'Bản đồ đã thay đổi. Cần kiểm tra trước khi tiếp tục.',
  LOCALIZATION_NOT_READY: 'Robot chưa xác nhận định vị trên bản đồ.',
  NAVIGATION_PROFILE_NOT_READY: 'Cấu hình di chuyển chưa sẵn sàng.',
};

export function patrolControlState(detail) {
  const job = detail?.job;
  const holds = patrolHoldSummary(detail?.patrol);
  const cancelling = jobStopPending(job);
  const canControl = !!job && !cancelling && !job.cancelRequestedAt;
  const queuedIntent = job?.status === 'QUEUED' && !job.acceptedAt && !job.startedAt && !job.selectedJobStepId;
  const canReleaseManual = queuedIntent || ['SUSPENDING', 'SUSPENDED', 'RUNNING'].includes(job?.status);
  return {
    suspend: canControl && !!detail.patrol && !holds.manual && ['QUEUED', 'ACCEPTED', 'RUNNING', 'SUSPENDING', 'SUSPENDED'].includes(job.status),
    resume: canControl && !!detail.patrol && (holds.manual ? canReleaseManual : ['SUSPENDING', 'SUSPENDED'].includes(job.status) && !holds.external && !detail.patrol.resumeRequested),
    cancel: canControl && OPEN_PATROL_STATUSES.has(job.status),
    cancelling,
  };
}

const shortId = id => String(id ?? '').slice(0, 8);
function timeLabel(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : 'Chưa có';
}

function activity(job, patrol, holds) {
  if (jobStopPending(job)) return 'Chờ dừng an toàn';
  if (!OPEN_PATROL_STATUSES.has(job.status)) return 'Lượt đã kết thúc';
  if (job.status === 'QUEUED') return holds.manual || holds.external ? 'Đang giữ lượt trong hàng đợi' : 'Đang chờ robot nhận';
  if (job.status === 'ACCEPTED') return 'Robot đã nhận lượt, chờ bắt đầu';
  if (job.status === 'SUSPENDING') return 'Chờ xác nhận dừng';
  if (job.status === 'SUSPENDED') return holds.external ? 'Chờ việc ưu tiên kết thúc' : 'Đang tạm dừng';
  if (job.status === 'RECOVERY_REQUIRED') return 'Chờ kiểm tra robot';
  return phaseLabels[patrol?.phase] || (patrol?.phase ? 'Đang thực hiện bước tuần tra' : 'Chưa có bước thực thi');
}

const navigationStates = { READY: 'Đã định vị', LOCALIZING: 'Đang định vị', WAITING_FOR_PI: 'Chờ robot kết nối', CLOSED: 'Phiên đã đóng', EXPIRED: 'Phiên đã hết hạn' };
function navigationLabel(job, snapshot) {
  if (!snapshot || snapshot.robot?.robotId !== job.robotId) return 'Chưa có dữ liệu robot';
  const observedAt = Date.parse(snapshot.observedAt);
  if (!Number.isFinite(observedAt) || Date.now() - observedAt > 20000) return 'Chưa có cập nhật mới';
  if (!Object.hasOwn(snapshot, 'navigationSession')) return 'Chưa có thông tin điều hướng';
  const nav = snapshot.navigationSession;
  if (!nav) return 'Chưa mở phiên điều hướng';
  if (nav.robotId && nav.robotId !== job.robotId) return 'Chưa có phiên của robot này';
  if (nav.state !== 'READY') return navigationStates[nav.state] || nav.state || 'Chưa rõ trạng thái phiên';
  if (!nav.sessionId || !nav.mapId) return 'Thiếu thông tin phiên điều hướng';
  if ((job.mapId && job.mapId !== nav.mapId) || (snapshot.robot.mapAssetHash && nav.mapAssetHash && snapshot.robot.mapAssetHash.toLowerCase() !== nav.mapAssetHash.toLowerCase())) return 'Phiên khác bản đồ của nhiệm vụ';
  if (snapshot.mqttConnected === false || snapshot.heartbeatFresh === false) return 'Chờ cập nhật kết nối robot';
  return navigationStates.READY;
}

function HoldDetails({ job, patrol, holds }) {
  const blocked = patrol.resumeBlockedReason;
  const suspended = job.status === 'SUSPENDED';
  return <>
    {patrol.holds?.length > 0 && <div className="pt-monitor-holds">
      <span className="pt-eyebrow">Lý do tạm dừng</span>
      <div className="pt-hold-list">{patrol.holds.map((hold, index) =>
        <span className="pt-hold-chip" key={`${hold.source}-${hold.sourceId || index}`} title={hold.createdAt ? `Ghi nhận ${timeLabel(hold.createdAt)}` : undefined}>
          <Icon name={hold.source === 'MANUAL' ? 'pause' : 'shield'}/>{HOLD_LABELS[hold.source] || hold.source || 'Chưa rõ nguồn tạm dừng'}
          {hold.source === 'RESTRICTED_ALERT' && hold.sourceId && <Link to={restrictedAlertsUrl('ALL', hold.sourceId)}>Mở cảnh báo</Link>}
        </span>
      )}</div>
    </div>}
    {job.status === 'SUSPENDING' && <p className="pt-monitor-note"><Icon name="info"/>Đã yêu cầu tạm dừng. Đang chờ robot xác nhận dừng an toàn.</p>}
    {job.status === 'QUEUED' && (holds.manual || holds.external) && <p className="pt-monitor-note"><Icon name="info"/>Lượt đang được giữ trong hàng đợi và chưa bắt đầu.</p>}
    {suspended && <div className="pt-monitor-note"><Icon name="info"/><div>
      {holds.manual && <p>Cần người vận hành bỏ tạm dừng thủ công.</p>}
      {holds.external && <p>Máy chủ sẽ kiểm tra lại khi các công việc ưu tiên kết thúc.</p>}
      {blocked && <p title={blocked}>{blockedLabels[blocked] || `Máy chủ báo điều kiện chặn: ${blocked}`}</p>}
      {!holds.manual && !holds.external && <p>{patrol.resumeRequested ? 'Đã yêu cầu tiếp tục. Máy chủ đang kiểm tra điều kiện của robot.' : 'Có thể yêu cầu tiếp tục lượt tuần tra hiện tại.'}</p>}
    </div></div>}
  </>;
}

export default function PatrolJobMonitor({ detail, catalog = {}, snapshot, writable = false, onAction }) {
  const [inspectedSchedule, setInspectedSchedule] = useState('');
  const job = detail?.job;
  if (!job) return <Empty title="Chọn một lượt tuần tra" icon="robot">Chọn nhiệm vụ để xem robot, tiến độ và lý do tạm dừng.</Empty>;
  const patrol = detail.patrol;
  const robot = catalog.robots?.find(item => item.robotId === job.robotId);
  const point = catalog.endpoints?.find(item => item.endpointId === patrol?.targetEndpointId);
  const status = jobStatus(job);
  const holds = patrolHoldSummary(patrol);
  const controls = patrolControlState(detail);
  const checkpoints = patrolJobCheckpoints(detail, catalog);
  const activeCheckpoint = checkpoints.find(checkpoint => checkpoint.current);
  const endpointLabel = point?.endpointName || point?.endpointCode || (patrol?.targetEndpointId ? `Điểm ${shortId(patrol.targetEndpointId)}` : 'Chưa có dữ liệu');
  const roundLabel = patrol?.round == null ? 'Chưa có dữ liệu' : `Vòng ${patrol.round}${patrol.continuous ? ' · Liên tục' : patrol.repeatCount != null ? ` / ${patrol.repeatCount}` : ''}`;
  const milestones = [
    ['Vào hàng đợi', job.queuedAt], ['Robot nhận', job.acceptedAt], ['Bắt đầu', job.startedAt],
    ['Yêu cầu tạm dừng', patrol?.suspendRequestedAt], ['Xác nhận tạm dừng', patrol?.suspendedAt],
    ['Yêu cầu kết thúc', job.cancelRequestedAt], ['Xác nhận dừng', job.stopConfirmedAt], ['Kết thúc', job.endedAt],
  ].filter(([, value]) => value);
  return <section className="pt-monitor" aria-label="Chi tiết lượt tuần tra">
    <div className="pt-monitor-head">
      <div className="pt-monitor-identity"><span className="pt-monitor-robot"><BrandMark /></span><div><strong>{robot?.robotName || robot?.robotCode || (job.robotId ? `Robot ${shortId(job.robotId)}` : 'Chưa giao robot')}</strong><span className="pt-job-code">{job.jobCode || shortId(job.jobId)}</span></div></div>
      <span className={`pt-badge pt-badge-${status.tone}`}>{status.label}</span>
    </div>
    <dl className="pt-monitor-grid">
      <div className="pt-monitor-cell"><dt>Vòng tuần tra</dt><dd>{roundLabel}</dd></div>
      <div className="pt-monitor-cell"><dt>Điểm đang xử lý</dt><dd>{activeCheckpoint ? `Điểm ${activeCheckpoint.index} · ${activeCheckpoint.label}` : endpointLabel}</dd></div>
      <div className="pt-monitor-cell"><dt>Hoạt động</dt><dd title={patrol?.phase || undefined}>{activity(job, patrol, holds)}</dd></div>
      {job.robotId && OPEN_PATROL_STATUSES.has(job.status) && <div className="pt-monitor-cell"><dt>Điều hướng của robot</dt><dd>{navigationLabel(job, snapshot)}</dd></div>}
      {job.scheduleId && <div className="pt-monitor-cell"><dt>Lịch tạo lượt</dt><dd><button type="button" className="pt-run-schedule-link" onClick={() => setInspectedSchedule(job.scheduleId)}>Xem lịch tạo lượt</button></dd></div>}
    </dl>
    {!!checkpoints.length && <div className="pt-job-checkpoints"><h4>Điểm ghé của nhiệm vụ</h4><ol>{checkpoints.map(checkpoint => <li key={checkpoint.routeIndex} className={checkpoint.current ? 'is-current' : ''} aria-current={checkpoint.current ? 'step' : undefined}><div><strong>Điểm {checkpoint.index} · {checkpoint.label}</strong><span>{checkpoint.phase}{checkpoint.concreteEndpointId && checkpoint.endpoint_group_id ? ` → ${catalog.endpoints?.find(endpoint => endpoint.endpointId === checkpoint.concreteEndpointId)?.endpointName || 'Điểm đã chọn'}` : ''}</span></div>{checkpoint.technical.length > 0 && <details><summary>Chi tiết kỹ thuật ({checkpoint.technical.length} lượt bước)</summary><ol>{checkpoint.technical.map(step => <li key={step.jobStepId || step.executionSequenceNo}><code>{step.stepCodeSnapshot}</code> · {step.stepTypeSnapshot} · {step.status}{step.errorCode ? ` · ${step.errorCode}` : ''}</li>)}</ol></details>}</li>)}</ol></div>}
    {patrol && OPEN_PATROL_STATUSES.has(job.status) && !job.cancelRequestedAt && !controls.cancelling && <HoldDetails job={job} patrol={patrol} holds={holds}/>}
    {controls.cancelling && <p className="pt-monitor-note"><Icon name="info"/>{job.stopStatus === 'RECOVERY_REQUIRED' ? 'Chưa xác nhận robot đã dừng. Kiểm tra robot tại trang vận hành trước khi giao lượt mới.' : 'Đã gửi yêu cầu kết thúc. Đang chờ xác nhận an toàn từ robot.'}</p>}
    {needsRecovery(job, selectedStep(detail)) && <p className="pt-alert pt-alert-error" role="status">Lượt này cần đối soát. <Link to={'/admin/live-operations?jobId=' + encodeURIComponent(job.jobId)}>Mở chi tiết công việc</Link></p>}
    {job.status === 'FAILED' && <p className="pt-monitor-note"><Link to={'/admin/live-operations?jobId=' + encodeURIComponent(job.jobId)}>Xem chi tiết lượt thất bại</Link></p>}
    {(job.failureReason || job.errorCode) && <p className="pt-alert pt-alert-error" role="status">{job.failureReason || job.errorCode}</p>}
    {!patrol && <p className="pt-monitor-note"><Icon name="info"/>Máy chủ chưa cung cấp trạng thái vòng và tạm dừng cho nhiệm vụ này.</p>}
    {milestones.length > 0 && <details className="pt-run-timeline"><summary>Mốc xử lý của lượt</summary>
      <dl>{milestones.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><time dateTime={value}>{timeLabel(value)}</time></dd></div>)}</dl>
    </details>}
    <div className="pt-monitor-actions">
      <span className="pt-monitor-meta">{job.endedAt ? `Kết thúc ${timeLabel(job.endedAt)}` : `Tạo ${timeLabel(job.queuedAt)}`}</span>
      {writable && onAction && <div className="pt-action-group">
        {controls.suspend && <Button icon="pause" onClick={() => onAction('suspend')}>Tạm dừng</Button>}
        {controls.resume && <Button icon="play" tone="primary" onClick={() => onAction('resume')}>Tiếp tục</Button>}
        {controls.cancel && <Button icon="stop" tone="danger" onClick={() => onAction('cancel')}>Hủy lượt này</Button>}
      </div>}
    </div>
    {inspectedSchedule && inspectedSchedule === job.scheduleId && <PatrolScheduleDialog scheduleId={inspectedSchedule} catalog={catalog} onClose={() => setInspectedSchedule('')}/>}
  </section>;
}

const actionText = {
  suspend: { title: 'Tạm dừng tuần tra', button: 'Yêu cầu tạm dừng', icon: 'pause', description: 'Giữ lượt trong hàng đợi nếu chưa bắt đầu. Nếu robot đang chạy, máy chủ yêu cầu dừng an toàn và giữ tiến độ hiện tại.' },
  resume: { title: 'Tiếp tục tuần tra', button: 'Yêu cầu tiếp tục', icon: 'play', description: 'Bỏ tạm dừng thủ công cho lượt hiện tại. Robot chỉ tiếp tục khi các công việc ưu tiên đã kết thúc và đủ điều kiện vận hành.' },
  cancel: { title: 'Hủy lượt tuần tra này?', button: 'Hủy lượt này', icon: 'stop', description: 'Lượt tuần tra hiện tại sẽ kết thúc và không tự tiếp tục. Nếu robot đang hoạt động, hệ thống chờ xác nhận dừng an toàn. Muốn tuần tra lại, bạn cần bắt đầu một lượt mới.' },
};

export function JobAction({ kind, detail, canAct = true, onClose, onSaved }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [failureState, setFailureState] = useState(null);
  const locked = useRef(false);
  const copy = actionText[kind];
  if (!copy || !detail?.job) return null;
  const allowed = canAct && patrolControlState(detail)[kind];
  const submit = async event => {
    event.preventDefault();
    if (locked.current || failureState || !allowed) return;
    const explanation = reason.trim();
    if (!explanation || explanation.length > 1000) { setError('Nhập lý do từ 1 đến 1000 ký tự.'); return; }
    locked.current = true;
    setBusy(true);
    setError('');
    let receipt, submitted = false;
    try {
      const fresh = await callBackend('GET /api/v1/jobs/{id}', { path: { id: detail.job.jobId } });
      if (fresh?.job?.jobId !== detail.job.jobId || !patrolControlState(fresh)[kind]) throw new Error('Lượt tuần tra đã đổi trạng thái. Hãy tải lại để xem thao tác hiện tại.');
      const method = { suspend: patrolApi.suspendJob, resume: patrolApi.resumeJob, cancel: patrolApi.cancelJob }[kind];
      submitted = true;
      const response = await method(detail.job.jobId, explanation);
      const job = kind === 'cancel' ? response : response?.job;
      if (job?.jobId !== detail.job.jobId || !job.status) throw new Error('Phản hồi chưa xác nhận đúng lượt tuần tra.');
      const confirmation = kind === 'cancel' ? 'Máy chủ đã nhận yêu cầu kết thúc' : 'Máy chủ đã ghi nhận yêu cầu và lý do';
      receipt = `${confirmation}. ${job.jobCode || detail.job.jobCode || job.jobId} · ${jobStatus(job).label}.`;
      if (kind === 'resume' && patrolHoldSummary(response.patrol).external) receipt += ' Còn yêu cầu tạm dừng từ công việc ưu tiên.';
    } catch (failure) {
      setError(failure?.message || 'Chưa xác nhận được kết quả thao tác.');
      setFailureState(submitted ? ([400, 401, 403, 404, 409, 422].includes(failure?.status) ? 'rejected' : 'uncertain') : 'refresh');
    } finally {
      locked.current = false;
      setBusy(false);
    }
    if (receipt) onSaved(receipt);
  };
  return <Modal title={copy.title} subtitle={detail.job.jobCode || shortId(detail.job.jobId)} onClose={onClose} busy={busy}>
    <form onSubmit={submit}>
      <div className="pt-form-body"><p className="pt-job-action-copy">{copy.description}</p>
      <label className="pt-field"><span>Lý do <span aria-hidden="true">*</span></span><textarea aria-label="Lý do" autoFocus value={reason} onChange={event => setReason(event.target.value)} disabled={busy || !!failureState} maxLength={1000} required rows={3} placeholder="Ghi lý do thao tác để tiện theo dõi"/></label>
      {!allowed && !failureState && <p className="pt-alert" role="status">Trạng thái nhiệm vụ đã thay đổi. Hãy tải lại trước khi thao tác.</p>}
      {error && <div className="pt-alert pt-alert-error" role="alert"><p>{error}</p>
        {failureState === 'uncertain' && <p>Yêu cầu có thể đã được máy chủ xử lý. Tải lại trạng thái trước khi thao tác tiếp.</p>}
        {failureState === 'rejected' && <p>Máy chủ đã từ chối yêu cầu. Tải lại để xem trạng thái hiện tại.</p>}
      </div>}</div>
      <div className="pt-dialog-footer"><Button disabled={busy} onClick={onClose}>Đóng</Button>{failureState || !allowed ? <Button icon="refresh" tone="primary" onClick={() => onSaved('Đang tải lại trạng thái nhiệm vụ.')} disabled={busy}>Tải lại trạng thái</Button> : <Button type="submit" tone={kind === 'cancel' ? 'danger' : 'primary'} icon={copy.icon} disabled={busy || !reason.trim()}>{busy ? 'Đang gửi yêu cầu…' : copy.button}</Button>}</div>
    </form>
  </Modal>;
}
