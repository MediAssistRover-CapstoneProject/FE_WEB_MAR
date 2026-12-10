import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '../../../shared/notifications/toast.js';
import { clearSession } from '../../../shared/session/session.js';
import { callBackend } from '../../../features/facility/operationalCatalog.js';
import { requestSchema, initialValue, prepareBody, prepareValue } from '../../../shared/api/contract.js';
import { actionLabel, fieldLabel, recordTitle } from '../../../features/admin/workspace/workspaceCatalog.js';
import { vi } from '../../../shared/i18n/vi.js';
import { DEFAULT_ROOM_DEPARTMENT_CODE, roomTypePatch, validateSosRoom } from '../../../features/facility/roomDefaults.js';
import { useRoomCodeSuggestion } from '../../../features/facility/useRoomCodeSuggestion.js';
import RoomSosNotice from '../facility/RoomSosNotice.jsx';
import SchemaFields from './SchemaFields.jsx';
import RecordDetails from './RecordDetails.jsx';
import { unwrap, paths, paramsSchema, sensitiveAction, write } from './resourceFields.js';

const queryParams = op => op.parameters.filter(p => p.in === 'query');

function localChoices(raw) {
  const choices = {};
  for (const [array, key, fields] of [['tasks', 'taskId', ['taskId']], ['steps', 'stepId', ['stepId', 'fromStepId', 'toStepId', 'startStepId']], ['transitions', 'transitionId', ['transitionId']], ['slots', 'slotId', ['slotId']]]) {
    if (raw?.[array]) for (const field of fields) choices[field] = raw[array].filter(r => r[key]).map(r => ({ value: r[key], label: recordTitle(r) === 'Thông tin chưa có tên' ? `${fieldLabel(field)} ${r.sequenceNo ?? ''}` : recordTitle(r) }));
  }
  if (raw?.steps) for (const field of ['jobStepId', 'authJobStepId']) choices[field] = raw.steps.filter(s => s.jobStepId && (field !== 'authJobStepId' || s.stepTypeSnapshot === 'AUTHENTICATE')).map(s => ({ value: s.jobStepId, label: `${s.stepCodeSnapshot} · ${vi(s.status)}` }));
  return choices;
}

export function OperationDialog({ op, resource, row: raw, bindings, role, preset, onClose, onSaved, title: customTitle, description, choiceOverrides, beforeSubmit, lockShiftTimes = false, notifySuccess = true }) {
  const ref = useRef(null), lock = useRef(false), requestIdentity = useRef(null);
  const roomOperation = op.key === 'POST /api/v1/rooms' || op.key === 'PUT /api/v1/rooms/{id}';
  const roomCode = useRoomCodeSuggestion(roomOperation);
  const row = unwrap(raw), choices = useMemo(() => localChoices(raw), [raw]);
  const currentStep = raw?.steps?.find(s => s.jobStepId === raw.job?.selectedJobStepId);
  const responseAction = op.path === '/api/v1/job-steps/{id}/responses';
  const initialPath = Object.fromEntries(paths(op).map(p => [p.name, op.path.startsWith('/api/v1/auth-verifications/') ? '' : responseAction && p.name === 'id' ? currentStep?.jobStepId || '' : bindings[p.name] ?? '']));
  const [path, setPath] = useState(initialPath), [query, setQuery] = useState(() => initialValue(paramsSchema(queryParams(op))) || {}), [body, setBody] = useState(() => {
    const data = initialValue(requestSchema(op.key), op.method === 'PUT' ? { ...row, ...row?.rollout, expectedRevision: row?.rollout?.revision } : undefined) || {};
    if (op.key === 'POST /api/v1/rooms') data.departmentCode = DEFAULT_ROOM_DEPARTMENT_CODE;
    if (op.path.endsWith('/auth-verifications') || op.path.endsWith('/qr-challenges')) { data.authJobStepId = currentStep?.jobStepId; data.purpose = currentStep?.resolvedInputsJson?.purpose; data.validForSeconds = 120; if (op.path.endsWith('/auth-verifications')) data.method = 'STAFF_CONFIRMATION'; }
    return { ...data, ...preset };
  });
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [result, setResult] = useState(undefined), [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (roomCode.code) setBody(current => current.roomCode ? current : { ...current, roomCode: roomCode.code });
  }, [roomCode.code]);
  useEffect(() => { ref.current?.showModal(); }, []);
  const title = customTitle || actionLabel(op);
  const isWrite = write(op);
  const schema = requestSchema(op.key);
  const missingPaths = paths(op).filter(p => !initialPath[p.name]);
  const hasBody = !!op.body;
  const changeBody = next => setBody(current => roomOperation && next.roomType !== current.roomType
    ? { ...next, ...roomTypePatch(next, next.roomType, roomCode.rooms, { roomId: row?.roomId }) } : next);
  const selectPath = next => {
    setPath(next);
    const child = raw?.steps?.find(s => s.stepId === next.stepId) || raw?.tasks?.find(s => s.taskId === next.taskId) || raw?.transitions?.find(s => s.transitionId === next.transitionId) || raw?.slots?.find(s => s.slotId === next.slotId);
    if (op.method === 'PUT' && child) setBody(initialValue(schema, child));
  };
  const submit = async event => {
    event.preventDefault(); if (lock.current || roomCode.loading) return;
    setError('');
    try {
      if (sensitiveAction(op) && !confirm) throw Error('Vui lòng xác nhận thao tác.');
      const payload = hasBody ? responseAction ? staffResponse(currentStep, body) : prepareBody(op.key, body) : undefined;
      if (op.key === 'POST /api/v1/rooms' || op.key === 'PUT /api/v1/rooms/{id}') validateSosRoom(payload, row);
      const typedQuery = prepareValue(query, paramsSchema(queryParams(op)));
      const signature = JSON.stringify({ path, query: typedQuery, body: payload });
      if (requestIdentity.current?.signature !== signature) requestIdentity.current = { signature, key: crypto.randomUUID() };
      lock.current = true; setBusy(true);
      if (beforeSubmit) await beforeSubmit({ path, body: payload });
      const download = op.path.endsWith('/export.csv');
      const output = await callBackend(op.key, { path, query: typedQuery, body: payload, idempotencyKey: requestIdentity.current.key }, download ? { responseType: 'blob', headers: { Accept: 'text/csv' } } : {});
      if (download) {
        const url = URL.createObjectURL(output), anchor = document.createElement('a'); anchor.href = url; anchor.download = 'bao-cao-cong-viec.csv'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast.success('Đã tải báo cáo.');
        onClose();
      } else if (!isWrite || output != null) setResult(output ?? null);
      else onClose();
      if (isWrite) {
        onSaved(output);
        if (notifySuccess) {
          if (responseAction || op.path === '/api/v1/mapping-jobs' || /\/jobs\/.*\/cancel(?:\/recover)?$/.test(op.path)) toast.info('Đã gửi yêu cầu.', title);
          else toast.success('Thao tác thành công.', title);
        }
        if (op.path.startsWith('/api/v1/rooms')) window.dispatchEvent(new Event('mediassist-facility-updated'));
      }
      if (op.path === '/api/v1/auth/change-password') { clearSession(); window.location.assign('/login'); }
    } catch (e) {
      if (lock.current) toast.error(isWrite ? 'Không thực hiện được thao tác.' : 'Không tải được dữ liệu.', e.message);
      else setError(e.message || 'Thông tin không hợp lệ.');
    }
    finally { lock.current = false; setBusy(false); }
  };
  return <dialog className="be-dialog be-workspace" ref={ref} aria-label={title} onCancel={e => { if (busy) e.preventDefault(); else onClose(); }}>
    <header className="be-heading"><div><h2>{title}</h2><p>{description || <>{resource.title}{raw ? ` · ${recordTitle(row)}` : ''}</>}</p></div><button type="button" disabled={busy} aria-label="Đóng biểu mẫu" onClick={onClose}>Đóng</button></header>
    {result !== undefined ? <><RecordDetails value={result} /><button className="primary" onClick={onClose}>Hoàn tất</button></> : <form onSubmit={submit}>
      <fieldset disabled={busy || roomCode.loading} className="be-form-body">
        {!!missingPaths.length && <SchemaFields schema={paramsSchema(missingPaths)} value={path} onChange={selectPath} context={{ role, choices: { ...choices, ...choiceOverrides } }} />}
        {!!queryParams(op).length && <SchemaFields schema={paramsSchema(queryParams(op))} value={query} onChange={setQuery} context={{ role }} />}
        {hasBody && (responseAction ? <StepConfirmation step={currentStep} value={body} onChange={setBody} /> : <SchemaFields key={JSON.stringify(path)} schema={schema} value={body} onChange={changeBody} visibleFields={lockShiftTimes && op.method === 'PUT' ? ['staffProfileId', 'roomId', 'note'] : undefined} lockedFields={lockShiftTimes ? ['startsAt', 'endsAt'] : undefined} context={{ role, choices: { ...choices, ...choiceOverrides }, quickRoomCreate: op.key === 'POST /api/v1/admin/shifts' || op.key === 'PUT /api/v1/admin/shifts/{shiftId}' }} />)}
        {(op.key === 'POST /api/v1/rooms' || op.key === 'PUT /api/v1/rooms/{id}') && <RoomSosNotice type={body.roomType} previousType={row?.roomType} active={body.active} />}
        {!hasBody && write(op) && <p>Thực hiện “{title}” cho bản ghi đang chọn.</p>}
        {op.path.endsWith('/retention/runs') && <p className={query.dryRun ? 'be-muted' : 'be-error'}>{query.dryRun ? 'Chỉ xem trước; không xóa dữ liệu.' : 'Thao tác thật có thể lưu trữ hoặc xóa dữ liệu theo chính sách máy chủ. Hãy kiểm tra kết quả xem trước trước khi tiếp tục.'}</p>}
        {sensitiveAction(op) && <label className="be-check be-confirm"><input type="checkbox" checked={confirm} onChange={e => setConfirm(e.target.checked)} />Tôi xác nhận thực hiện thao tác này.</label>}
      </fieldset>
      {roomCode.error && <p className="be-error" role="alert">{roomCode.error}</p>}{error && <p className="be-error" role="alert">{error}</p>}
      <footer className="be-actions"><button type="button" disabled={busy} onClick={onClose}>Hủy</button><button className="primary" disabled={busy || roomCode.loading || responseAction && !currentStep} type="submit">{busy ? 'Đang xử lý…' : write(op) ? 'Xác nhận' : 'Xem kết quả'}</button></footer>
    </form>}
  </dialog>;
}

function responseType(step) {
  if (step?.stepTypeSnapshot === 'HANDLE_PAYLOAD') return 'PAYLOAD_CONFIRMED';
  const input = step?.resolvedInputsJson || {};
  if (['CLOSE_SENDER', 'CLOSE_RECEIVER', 'CONFIRM_COMPARTMENT_CLOSED', 'STAFF_CLOSE_DOOR_AND_CLEAR_MECHANISM'].includes(input.prompt_key)) return 'DOOR_CLOSED';
  if (['VERIFY_SENDER', 'VERIFY_RECEIVER', 'VERIFY_COMPARTMENT_LOCKED', 'STAFF_PHYSICALLY_VERIFY_LOCK'].includes(input.prompt_key)) return 'LOCK_CHECKED';
  return input.action === 'DISPLAY' ? 'UI_DISPLAYED' : 'INTERACTION_CONFIRMED';
}
function StepConfirmation({ step, value, onChange }) {
  if (!step) return <p>Chọn công việc có bước đang chạy trước khi xác nhận.</p>;
  const type = responseType(step);
  const label = { PAYLOAD_CONFIRMED: 'Tôi đã kiểm tra hàng đúng danh sách', DOOR_CLOSED: 'Tôi đã kiểm tra cửa đóng', LOCK_CHECKED: 'Tôi đã kiểm tra khóa chốt', UI_DISPLAYED: 'Tôi đã đọc hướng dẫn', INTERACTION_CONFIRMED: 'Tôi đã thực hiện yêu cầu' }[type];
  return <div className="be-instruction"><p>{step.resolvedInputsJson?.text || step.resolvedInputsJson?.message || step.resolvedInputsJson?.prompt_key || step.stepCodeSnapshot}</p>{step.resolvedInputsJson?.items && <RecordDetails value={step.resolvedInputsJson.items} />}<label className="be-check"><input type="checkbox" checked={value.confirmed === true} onChange={e => onChange({ ...value, confirmed: e.target.checked })} />{label}</label><SchemaFields schema={{ type: 'object', properties: { note: { type: 'string', maxLength: 2000 }, ...(step.resolvedInputsJson?.action === 'CAPTURE_INPUT' ? { values: { type: 'object' } } : {}) } }} value={value} onChange={onChange} /></div>;
}
function staffResponse(step, body) {
  if (!step || step.status !== 'RUNNING' || !['HANDLE_PAYLOAD', 'INTERACT'].includes(step.stepTypeSnapshot) || step.resolvedInputsJson?.action === 'SPEAK') throw Error('Bước này không nhận xác nhận từ giao diện.');
  if (!body.confirmed) throw Error('Vui lòng kiểm tra và xác nhận trước khi gửi.');
  const type = responseType(step), input = step.resolvedInputsJson || {};
  const data = type === 'PAYLOAD_CONFIRMED' ? { confirmed: true, items: input.items } : type === 'DOOR_CLOSED' ? { closed: true } : type === 'LOCK_CHECKED' ? { locked: true } : type === 'UI_DISPLAYED' ? { prompt_key: input.prompt_key } : { confirmed: true, ...(body.values ? { values: prepareValue(body.values, { type: 'object' }) } : {}) };
  return { responseType: type, data, ...(body.note?.trim() ? { note: body.note.trim() } : {}) };
}
