import { useRef, useState } from 'react';
import { getSession } from '../../../shared/session/session.js';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { toast } from '../../../shared/notifications/toast.js';
import { alertSignature, availableAlertActions, isRestrictedAlert, notificationLabels } from '../../../features/monitoring/monitoringModel.js';
import { applyAlertAction } from '../../../features/monitoring/monitoringApi.js';
import { Field, Modal } from './shared.jsx';
import './monitoring.css';
import './inbox.css';

export const actionLabels = { 'false-alarm': 'Báo nhầm', acknowledge: 'Tiếp nhận', resolve: 'Xử lý xong', close: 'Đóng cảnh báo' };
export const titleFor = alert => notificationLabels[alert?.notificationType] || alert?.notificationType || 'Cảnh báo hệ thống';

export default function AlertAction({ intent, onClose, onFresh, onSaved, onRefresh }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [changed, setChanged] = useState(false), [checked, setChecked] = useState(false);
  const [reason, setReason] = useState('');
  const falseAlarm = intent.action === 'false-alarm';
  const validReason = reason.trim().length >= 5 && reason.trim().length <= 500;
  const restricted = isRestrictedAlert(intent.alert);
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
      if (restricted) {
        const expected = { acknowledge: 'ACKNOWLEDGED', resolve: 'RESOLVED', 'false-alarm': 'RESOLVED', close: 'CLOSED' };
        if (result.status !== expected[intent.action] || !isRestrictedAlert(result)
          || result.dataJson.detection_event_id !== fresh.dataJson.detection_event_id
          || falseAlarm && result.dataJson.review_outcome !== 'FALSE_ALARM') {
          throw Error('Máy chủ chưa xác nhận kết quả xử lý vùng cấm. Vui lòng kiểm tra lại cảnh báo.');
        }
      }
      onSaved(result);
    } catch (cause) {
      toast.error('Không thể cập nhật cảnh báo', cause.message);
      if (submitted) { setChanged(true); onRefresh(); }
    }
    finally { lock.current = false; setBusy(false); }
  };
  const description = falseAlarm ? 'Ghi nhận lý do báo nhầm và kết thúc rà soát cảnh báo này.'
    : restricted && intent.action === 'acknowledge' ? 'Tiếp nhận để tiếp tục kiểm tra tình huống tại vùng cấm.'
    : restricted && intent.action === 'resolve' ? 'Xác nhận đã kiểm tra vùng cấm và hoàn tất xử lý cảnh báo này.'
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
