import { resumeDispatch } from '../workflows/dispatchModel.js';
import { isPatrolPriority, newPatrolDispatch } from './patrolModel.js';
import { createPatrolJob, patrolApi, patrolDispatchApi } from './patrolApi.js';

export async function dispatchFixedPatrol(pending, { workflow, robotId, mapId, navigationSessionId, priority = 0, legacyTemplatesUnavailable = false }, save) {
  const resumeSchedule = schedule => resumeDispatch(schedule, patrolDispatchApi, save, { onInvalidCreate: () => save(null) });
  if (pending?.body.scheduleCode) return resumeSchedule(pending);
  if (!pending && !isPatrolPriority(priority)) throw new Error('Mức ưu tiên phải là số nguyên từ 0 đến 10.');

  const workflowId = pending?.workflowId || workflow.workflowId;
  const key = pending?.key || `PATROL_${crypto.randomUUID()}`;
  if (pending || legacyTemplatesUnavailable) {
    let previous;
    try {
      previous = await patrolApi.findJob(workflowId, key);
    } catch (error) {
      // Only probe for schedule-only compatibility before a job has ever been sent.
      if (pending || ![404, 405].includes(error.status)) throw error;
      const schedule = newPatrolDispatch(workflow, robotId, key.slice('PATROL_'.length), new Date(), priority);
      save(schedule);
      return resumeSchedule(schedule);
    }
    if (previous?.jobId) return previous;
    if (previous != null) throw new Error('Máy chủ trả kết quả tra nhiệm vụ không hợp lệ.');
  }
  const attempt = pending || {
    kind: 'job', key, workflowId, workflowName: workflow.workflowName,
    body: { robotId, mapId, navigationSessionId, inputs: {}, priority: Number(priority) },
  };
  if (!attempt.body.navigationSessionId) throw new Error('Cần phiên định vị hiện tại để chạy ngay trên bản đồ này.');
  save(attempt);
  return createPatrolJob(attempt, save);
}
