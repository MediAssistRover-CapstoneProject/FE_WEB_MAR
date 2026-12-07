import { allFacilityPages } from '../facility/facilityApi.js';

export const deliveryTypes = {
  standard: { label: 'Giao hàng thường', receiverMethod: 'QR_CODE', workflowPrefix: 'WF_STAFF_QR_DELIVERY_' },
  important: { label: 'Giao hàng quan trọng', receiverMethod: 'FACE_VERIFICATION', workflowPrefix: 'WF_STAFF_FACE_DELIVERY_' },
};

export const deliveryTimeoutFields = [
  { code: 'AUTH_SENDER', label: 'Xác thực người gửi', purpose: 'DELIVERY_SENDER' },
  { code: 'AUTH_RECEIVER', label: 'Xác thực người nhận', purpose: 'DELIVERY_RECEIVER' },
  { code: 'AUTH_SOS', label: 'Xác thực tại SOS', purpose: 'DELIVERY_SOS' },
];

function staffDeliveryKind(detail) {
  const { workflow, steps = [] } = detail ?? {};
  if (workflow?.serviceType !== 'DELIVERY' || workflow.schemaVersion !== 3) return null;
  const auth = steps.filter(step => step.enabled && step.stepTypeCode === 'AUTHENTICATE');
  const sender = auth.find(step => step.stepCode === 'AUTH_SENDER');
  const receiver = auth.find(step => step.stepCode === 'AUTH_RECEIVER');
  const receiverMethod = receiver?.paramsJson?.method;
  const kind = Object.keys(deliveryTypes).find(key => deliveryTypes[key].receiverMethod === receiverMethod);
  if (!kind || sender?.paramsJson?.purpose !== 'DELIVERY_SENDER' ||
      receiver.paramsJson.purpose !== 'DELIVERY_RECEIVER') return null;
  const methods = { DELIVERY_SENDER: 'QR_CODE', DELIVERY_RECEIVER: receiverMethod, DELIVERY_SOS: 'QR_CODE' };
  return auth.every(step => Object.hasOwn(methods, step.paramsJson?.purpose) &&
    methods[step.paramsJson.purpose] === step.paramsJson.method &&
    (step.paramsJson.purpose !== 'DELIVERY_SOS' || step.stepCode === 'AUTH_SOS') &&
    !Object.hasOwn(step.inputMappingJson ?? {}, 'method') &&
    !Object.hasOwn(step.inputMappingJson ?? {}, 'purpose')) ? kind : null;
}

function hasSosHandover({ workflow, steps, transitions }) {
  if (workflow.inputUiJson?.deliverySosHandover !== true) return false;
  const enabled = steps.filter(step => step.enabled);
  const receiver = enabled.find(step => step.stepCode === 'AUTH_RECEIVER');
  const prepare = enabled.find(step => step.stepCode === 'PREPARE_SOS');
  return !!prepare && enabled.some(step => step.stepCode === 'MOVE_SOS') &&
    enabled.some(step => step.stepCode === 'AUTH_SOS' && step.stepTypeCode === 'AUTHENTICATE' &&
      step.paramsJson?.purpose === 'DELIVERY_SOS') &&
    transitions?.some(route => route.fromStepId === receiver.stepId && route.toStepId === prepare.stepId &&
      route.outcome === 'TIMEOUT' && route.defaultTransition);
}

export function deliveryTimeoutKind(detail) {
  const kind = staffDeliveryKind(detail);
  return kind && hasSosHandover(detail) ? kind : null;
}

export function deliveryTimeoutValues(detail) {
  return Object.fromEntries(deliveryTimeoutFields.map(({ code }) => [
    code, detail?.steps?.find(step => step.enabled && step.stepCode === code)?.timeoutSec,
  ]));
}

export function isDeliveryTimeout(value) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

export async function loadDeliveryTimeoutWorkflows(api, { signal, summaries } = {}) {
  const published = summaries ?? await allFacilityPages(params =>
    api.listPublished({ ...params, serviceType: 'DELIVERY' }, { signal }));
  const candidates = published.filter(item => item.serviceType === 'DELIVERY' && item.schemaVersion === 3);
  // Match the backend order when two eligible SOS workflows share a version number.
  const details = await Promise.all(candidates.map(async ({ workflowId }) => {
    try { return await api.getPublished(workflowId, { signal }); }
    catch (error) { if (error.status !== 404) throw error; return null; }
  }));
  const active = {};
  const kindById = new Map();
  for (const detail of details) {
    const kind = staffDeliveryKind(detail);
    if (!kind || detail.workflow.status !== 'PUBLISHED' || !detail.workflow.acceptsNewJobs) continue;
    kindById.set(detail.workflow.workflowId, kind);
    if (!hasSosHandover(detail)) continue;
    const current = active[kind]?.workflow;
    if (!current || detail.workflow.versionNo > current.versionNo ||
        (detail.workflow.versionNo === current.versionNo && detail.workflow.workflowCode < current.workflowCode)) {
      active[kind] = detail;
    }
  }
  for (const item of published) {
    if (item.serviceType !== 'DELIVERY' || kindById.has(item.workflowId)) continue;
    const kind = Object.keys(deliveryTypes).find(key => item.workflowCode &&
      (item.workflowCode.startsWith(deliveryTypes[key].workflowPrefix) ||
        item.workflowCode === active[key]?.workflow.workflowCode));
    if (kind) kindById.set(item.workflowId, kind);
  }
  return { active, kindById };
}

export class DeliveryTimeoutVersionChanged extends Error {}

function stepRequest(step, timeoutSec) {
  const {
    taskId, stepTypeCode, stepCode, stepName, sequenceNo, description, enabled, paramsJson,
    inputMappingJson, maxAttempts, retryDelaySec, retryCodesJson, maxVisits, auditLevel,
  } = step;
  return {
    taskId, stepTypeCode, stepCode, stepName, sequenceNo, description, enabled, paramsJson,
    inputMappingJson, timeoutSec, maxAttempts, retryDelaySec, retryCodesJson, maxVisits, auditLevel,
  };
}

export async function applyDeliveryTimeouts(api, { kind, source, values, draftId, onDraft }) {
  if (deliveryTimeoutKind(source) !== kind ||
      !deliveryTimeoutFields.every(({ code }) => isDeliveryTimeout(values[code]))) {
    throw new Error('Cấu hình thời gian giao hàng không hợp lệ.');
  }
  const sourceId = source.workflow.workflowId;
  const checkCurrent = async expected => {
    const { active } = await loadDeliveryTimeoutWorkflows(api);
    if (active[kind]?.workflow.workflowId !== expected) {
      throw new DeliveryTimeoutVersionChanged('Workflow đang áp dụng đã thay đổi. Hãy xem thời gian mới nhất rồi xác nhận lại.');
    }
    return active[kind];
  };
  const matchesValues = detail => {
    const actual = deliveryTimeoutValues(detail);
    return deliveryTimeoutFields.every(({ code }) => actual[code] === values[code]);
  };
  const checkDraft = detail => {
    if (!detail?.workflow?.workflowId || detail.workflow.workflowId === sourceId ||
        detail.workflow.workflowCode !== source.workflow.workflowCode ||
        detail.workflow.versionNo <= source.workflow.versionNo || deliveryTimeoutKind(detail) !== kind) {
      throw new Error('Máy chủ trả về bản workflow không khớp với bản cần chỉnh.');
    }
    return detail;
  };

  let draft = null;
  if (draftId) {
    const previous = await api.get(draftId).catch(error => {
      if (error.status !== 404) throw error;
      return null;
    });
    if (previous && previous.workflow?.status !== 'ARCHIVED') draft = checkDraft(previous);
  }
  if (draft?.workflow.status === 'PUBLISHED' && matchesValues(draft)) return checkCurrent(draftId);
  await checkCurrent(sourceId);
  if (!draft) {
    draft = checkDraft(await api.clone(sourceId, {}));
    draftId = draft.workflow.workflowId;
    onDraft(draftId);
  }
  if (!['DRAFT', 'VALIDATED'].includes(draft.workflow.status)) {
    throw new Error('Bản workflow đã tạo hiện không còn cho phép chỉnh sửa.');
  }
  for (const { code } of deliveryTimeoutFields) {
    const step = draft.steps.find(item => item.enabled && item.stepCode === code);
    if (step.timeoutSec !== values[code]) await api.updateStep(draftId, step.stepId, stepRequest(step, values[code]));
  }
  const validated = await api.validate(draftId);
  if (validated?.status !== 'VALIDATED') throw new Error('Máy chủ chưa xác nhận bản nháp hợp lệ.');
  await checkCurrent(sourceId);
  try {
    const published = await api.publish(draftId);
    if (published?.workflowId !== draftId || published.status !== 'PUBLISHED') {
      throw new Error('Máy chủ chưa xác nhận phiên bản đã được phát hành.');
    }
  } catch (error) {
    const latest = await api.get(draftId).catch(() => null);
    if (latest?.workflow.status !== 'PUBLISHED' || !matchesValues(latest)) throw error;
  }
  const active = await checkCurrent(draftId);
  if (!matchesValues(active)) throw new Error('Thời gian được phát hành không khớp với thay đổi đã xác nhận.');
  return active;
}
