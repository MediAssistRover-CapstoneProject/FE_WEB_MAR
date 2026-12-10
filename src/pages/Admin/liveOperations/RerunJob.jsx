import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { getSession } from '../../../shared/session/session.js';
import { toast } from '../../../shared/notifications/toast.js';
import { patrolApi } from '../../../features/patrol/patrolApi.js';

const supported = ['NAVIGATION', 'ROBOT_TEST', 'SPEECH', 'MAPPING', 'PATROL', 'CUSTOM'];

async function confirmedStopped(job, signal) {
  if (job.status !== 'FAILED') return false;
  if (job.stopStatus) return ['CONFIRMED', 'NOT_REQUIRED'].includes(job.stopStatus);
  if (!job.beOrchestrated) return false;
  const proof = await callBackend('GET /api/v1/jobs/{jobId}/operations/recovery', { path: { jobId: job.jobId } }, { signal });
  return proof?.jobId === job.jobId && proof.status === 'FAILED' && proof.recoveryRequired === false
    && proof.physicalUncertainty?.stopUnconfirmed === false;
}

async function newRunBody(job) {
  const definition = await patrolApi.getWorkflow(job.workflowId);
  if (definition?.workflow?.workflowId !== job.workflowId || !definition.workflow.acceptsNewJobs || !Array.isArray(definition.steps))
    throw Error('Quy trình hiện chưa nhận lượt mới.');
  const inputs = { ...job.inputJson };
  for (const key of ['navigation_session_id', 'requested_by_account_id', 'service_request_id', 'test_request_key', 'test_request_fingerprint', 'test_sequence', 'test_confirm_keys']) delete inputs[key];
  const body = { robotId: job.robotId, inputs, priority: job.priority };
  if (definition.steps.some(step => step.enabled !== false && step.stepTypeCode === 'MOVE')) {
    const snapshot = await patrolApi.getRobotSnapshot(job.robotId);
    const nav = snapshot?.navigationSession;
    const mapId = job.mapId || inputs.map_id;
    if (snapshot?.robot?.robotId !== job.robotId || !nav?.sessionId || nav.state !== 'READY' || !mapId || nav.mapId !== mapId)
      throw Error('Robot cần định vị trên đúng bản đồ trước khi tạo lượt mới.');
    body.mapId = mapId;
    body.navigationSessionId = nav.sessionId;
  }
  return body;
}

export default function RerunJob({ detail, workflow, disabled }) {
  const { job } = detail;
  const eligible = !!job.robotId && workflow?.schemaVersion === 3 && workflow.acceptsNewJobs !== false && supported.includes(workflow.serviceType);
  const [ready, setReady] = useState(false), [review, setReview] = useState(false);
  const [proofError, setProofError] = useState(false), [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false), [created, setCreated] = useState(null);
  const lock = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setReady(false); setProofError(false);
    if (eligible) confirmedStopped(job, controller.signal).then(ok => {
      if (!controller.signal.aborted) setReady(ok);
    }).catch(() => { if (!controller.signal.aborted) setProofError(true); });
    return () => controller.abort();
  }, [eligible, job.jobId, job.rowVersion, job.status, job.stopStatus, revision]);

  async function submit() {
    if (lock.current || disabled || !ready) return;
    lock.current = true; setBusy(true);
    try {
      const account = getSession()?.account;
      const operatorId = account?.accountId || account?.username;
      if (!operatorId) throw Error('Cần đăng nhập lại trước khi tạo lượt mới.');
      const storageKey = 'mediassist.rerun:' + operatorId + ':' + job.jobId;
      let key = sessionStorage.getItem(storageKey);
      let result = key ? await patrolApi.findJob(job.workflowId, key) : null;
      if (!result) {
        const fresh = await callBackend('GET /api/v1/jobs/{id}', { path: { id: job.jobId } });
        if (fresh?.job?.jobId !== job.jobId || fresh.job.workflowId !== job.workflowId || fresh.job.robotId !== job.robotId || !await confirmedStopped(fresh.job))
          throw Error('Máy chủ chưa xác nhận lượt cũ đã thất bại và dừng.');
        const body = await newRunBody(fresh.job);
        if (!key) { key = crypto.randomUUID(); sessionStorage.setItem(storageKey, key); }
        result = await patrolApi.createJob(job.workflowId, body, key);
      }
      if (!result?.jobId || result.jobId === job.jobId || result.workflowId !== job.workflowId) throw Error('Chưa xác nhận được mã của lượt mới. Kiểm tra lại cùng yêu cầu.');
      setCreated(result.jobId); setReview(false); sessionStorage.removeItem(storageKey);
      toast.success('Đã tạo lượt chạy mới', result.jobCode);
    } catch (cause) { toast.error('Chưa tạo được lượt chạy mới', cause.message); }
    finally { lock.current = false; setBusy(false); }
  }
  if (created) return <p><Link to={'/admin/live-operations?jobId=' + encodeURIComponent(created)}>Mở chi tiết công việc</Link></p>;
  if (eligible && proofError) return <p role="alert">Chưa tải được xác nhận dừng của lượt cũ. <button type="button" className="lo-text-button" onClick={() => setRevision(value => value + 1)}>Kiểm tra lại</button></p>;
  if (!eligible || !ready) return null;
  if (!review) return <button className="lo-button" type="button" disabled={disabled} onClick={() => setReview(true)}>Tạo lượt chạy mới</button>;
  return <section className="lo-recovery" aria-label="Tạo lượt chạy mới">
    <p>Tạo lượt mới cho {workflow.workflowName} với cùng robot và dữ liệu đầu vào của {job.jobCode || job.jobId}?</p>
    <div className="lo-recovery-actions"><button type="button" className="lo-button" disabled={busy} onClick={() => setReview(false)}>Quay lại</button>
      <button type="button" className="lo-button lo-primary" disabled={busy || disabled} onClick={submit}>{busy ? 'Đang kiểm tra…' : 'Xác nhận tạo lượt'}</button></div>
  </section>;
}
