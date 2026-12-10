import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { allPatrolPages, patrolApi } from '../../../features/patrol/patrolApi.js';
import { jobStatus, patrolCheckpointLabel, scheduleTime } from '../../../features/patrol/patrolModel.js';
import { Button, Modal } from '../../../shared/ui/WorkspaceControls.jsx';
import { toast } from '../../../shared/notifications/toast.js';
import './patrolRunDetails.css';

const statuses = { ACTIVE: 'Đang kích hoạt', PAUSED: 'Tạm dừng', RETIRED: 'Đã ngừng sử dụng' };
const misfirePolicies = { SKIP: 'Bỏ qua lượt lỡ giờ', FIRE_ONCE: 'Chạy bù một lượt' };

function ScheduleDetails({ schedule, catalog }) {
  const inputs = schedule.inputTemplateJson || {};
  const workflow = catalog.workflows?.find(item => item.workflowId === schedule.workflowId);
  const robot = catalog.robots?.find(item => item.robotId === schedule.robotId);
  const mapId = inputs.map_id || workflow?.defaultInputsJson?.map_id;
  const map = mapId && catalog.maps?.find(item => item.mapId === mapId);
  const recurrence = { ONCE: 'Một lần', INTERVAL: `Mỗi ${schedule.intervalSec} giây`, CRON: schedule.cronExpression };
  const dueOnce = schedule.status === 'ACTIVE' && schedule.scheduleType === 'ONCE' && !schedule.lastRunAt && Date.parse(schedule.nextRunAt) <= Date.now();
  const rows = [
    ['Mã lịch', schedule.scheduleCode], ['Trạng thái', statuses[schedule.status] || schedule.status],
    ['Tuyến tuần tra', workflow?.workflowName || workflow?.workflowCode || schedule.workflowId],
    ['Robot', robot?.robotName || robot?.robotCode || schedule.robotId || 'Máy chủ chọn khi giao lượt'],
    ['Bản đồ', map?.mapName || map?.mapCode || mapId], ['Kiểu lịch', recurrence[schedule.scheduleType] || schedule.scheduleType],
    ['Múi giờ của lịch', schedule.timezone], ['Bắt đầu', scheduleTime(schedule.startsAt, schedule.timezone)],
    ['Kết thúc lịch', schedule.endsAt && scheduleTime(schedule.endsAt, schedule.timezone)],
    ['Lượt tiếp theo', schedule.nextRunAt ? scheduleTime(schedule.nextRunAt, schedule.timezone) : 'Chưa có lượt kế tiếp'],
    ['Lần tạo lượt gần nhất', schedule.lastRunAt ? scheduleTime(schedule.lastRunAt, schedule.timezone) : 'Chưa ghi nhận'],
    ['Khi lỡ giờ', misfirePolicies[schedule.misfirePolicy] || schedule.misfirePolicy],
    ['Số vòng mỗi lượt', inputs.patrol_repeat_count === 0 ? 'Liên tục' : inputs.patrol_repeat_count],
    ['Mức ưu tiên', schedule.priority],
  ];
  return <>
    <h4>{schedule.scheduleName}</h4>
    <dl className="pt-review-list">{rows.filter(([, value]) => value != null && value !== '').map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
    )}</dl>
    {dueOnce && <p className="pt-monitor-note"><span>Lịch đã đến giờ. Máy chủ chưa ghi nhận lượt được tạo.</span></p>}
    {Array.isArray(inputs.checkpoints) && inputs.checkpoints.length > 0 && <details className="pt-run-timeline">
      <summary>Điểm ghé theo lịch ({inputs.checkpoints.length})</summary>
      <ol>{inputs.checkpoints.map((point, index) => <li key={index}>{patrolCheckpointLabel(point, catalog)}</li>)}</ol>
    </details>}
  </>;
}

function ScheduleRuns({ schedule }) {
  const [expanded, setExpanded] = useState(false);
  const [revision, setRevision] = useState(0);
  const [runs, setRuns] = useState(null), [error, setError] = useState('');
  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    setError('');
    const query = { robotId: schedule.robotId, workflowId: schedule.workflowId,
      from: schedule.createdAt || schedule.startsAt, to: new Date().toISOString() };
    allPatrolPages((page, options) => patrolApi.listJobs({ ...query, ...page }, options), { signal: controller.signal })
      .then(jobs => { if (!controller.signal.aborted) setRuns(jobs.filter(job => job.scheduleId === schedule.scheduleId)); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause.message || 'Chưa tải được các lượt đã chạy.'); });
    return () => controller.abort();
  }, [expanded, revision, schedule]);
  return <details className="pt-run-timeline" onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Các lượt đã chạy</summary>
    {error ? <p role="alert">{error} <Button onClick={() => setRevision(value => value + 1)}>Thử lại</Button></p>
      : !runs ? <p role="status">Đang tải các lượt…</p>
      : !runs.length ? <p>Chưa ghi nhận lượt nào của lịch này.</p>
      : <ul>{runs.map(job => <li key={job.jobId}><Link to={'/admin/live-operations?jobId=' + encodeURIComponent(job.jobId)}>{job.jobCode || job.jobId}</Link> · {jobStatus(job).label} · {scheduleTime(job.queuedAt, schedule.timezone)}</li>)}</ul>}
  </details>;
}

export default function PatrolScheduleDialog({ scheduleId, retiring, writable, catalog = {}, onClose, onRetired }) {
  const [schedule, setSchedule] = useState(null), [error, setError] = useState('');
  const [revision, setRevision] = useState(0), [busy, setBusy] = useState(false), [reason, setReason] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setSchedule(null); setError('');
    patrolApi.getSchedule(scheduleId, { signal: controller.signal }).then(value => {
      if (value?.scheduleId !== scheduleId) throw new Error('Máy chủ chưa trả đúng lịch đã chọn.');
      if (!controller.signal.aborted) setSchedule(value);
    }).catch(cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [scheduleId, revision]);

  const canRetire = writable && retiring && ['PAUSED', 'ACTIVE'].includes(schedule?.status) && reason.trim().length >= 5;
  const retired = () => { toast.success('Đã ngừng sử dụng lịch tuần tra'); onRetired(); };
  const retire = async () => {
    if (lock.current || !canRetire) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await patrolApi.retireSchedule(scheduleId, reason.trim());
      if (result?.scheduleId !== scheduleId || result.status !== 'RETIRED') throw new Error('Chưa xác nhận được trạng thái lịch.');
      retired();
    } catch (cause) {
      // A timeout can follow a successful retirement. Read the record before offering another write.
      try {
        const latest = await patrolApi.getSchedule(scheduleId);
        if (latest?.scheduleId !== scheduleId) throw new Error();
        if (latest.status === 'RETIRED') { retired(); return; }
        setSchedule(latest);
      } catch { setSchedule(null); setError('Chưa đọc được trạng thái lịch.'); }
      toast.error('Không thể ngừng lịch tuần tra', cause.message);
    } finally { lock.current = false; setBusy(false); }
  };

  return <Modal title={retiring ? 'Ngừng sử dụng lịch' : 'Chi tiết lịch tuần tra'} onClose={onClose} busy={busy}>
    <div className="pt-form-body">
      {schedule ? <>
        <ScheduleDetails schedule={schedule} catalog={catalog}/>
        {!retiring && <ScheduleRuns key={schedule.scheduleId} schedule={schedule} /> }
        {retiring && schedule.status !== 'RETIRED' && <>
          <p>Lịch sẽ ngừng tạo lượt mới. Các nhiệm vụ đã vào hàng đợi tiếp tục theo trạng thái hiện tại.</p>
          <label className="pt-field">Lý do ngừng sử dụng (5–500 ký tự)
            <textarea minLength={5} maxLength={500} value={reason} disabled={busy} onChange={event => setReason(event.target.value)}/>
          </label>
        </>}
      </> : !error && <p role="status">Đang đọc lịch…</p>}
      {error && <div className="pt-alert" role="alert">{error} <Button onClick={() => setRevision(value => value + 1)}>Đọc lại lịch</Button></div>}
    </div>
    <footer className="pt-dialog-footer"><Button onClick={onClose} disabled={busy}>Đóng</Button>
      {retiring && schedule?.status !== 'RETIRED' && <Button tone="danger" disabled={busy || !canRetire} onClick={retire}>{busy ? 'Đang lưu…' : 'Xác nhận ngừng sử dụng'}</Button>}
    </footer>
  </Modal>;
}
