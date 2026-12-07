import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../../../shared/api/client.js';
import { getSession } from '../../../shared/session/session.js';
import { Button, Modal } from '../../../shared/ui/WorkspaceControls.jsx';
import {
  applyDeliveryTimeouts, deliveryTimeoutFields, deliveryTimeoutValues, deliveryTypes,
  DeliveryTimeoutVersionChanged, isDeliveryTimeout, loadDeliveryTimeoutWorkflows,
} from '../../../features/workflows/deliveryTimeouts.js';
import { workflowApi } from '../../../features/workflows/workflowApi.js';
import './deliveryTimeouts.css';

const formatTime = new Intl.NumberFormat('vi-VN');
const seconds = value => formatTime.format(value) + ' giây';

function readAttempt(key) {
  try {
    const value = JSON.parse(sessionStorage.getItem(key));
    return value?.sourceId && value.draftId && deliveryTimeoutFields.every(({ code }) => isDeliveryTimeout(value.values?.[code]))
      ? value : null;
  } catch { return null; }
}

export default function DeliveryTimeoutsPage() {
  const session = getSession();
  const attemptKey = 'mediassist.delivery-timeout:' + API_BASE_URL + ':' + session?.account?.accountId;
  return <DeliveryTimeoutsWorkspace key={attemptKey} attemptKey={attemptKey} demo={session?.mode === 'demo'} />;
}

function DeliveryTimeoutsWorkspace({ attemptKey, demo }) {
  const [kind, setKind] = useState('standard');
  const [active, setActive] = useState({});
  const [edits, setEdits] = useState({});
  const [attempts, setAttempts] = useState(() => Object.fromEntries(
    Object.keys(deliveryTypes).map(id => [id, readAttempt(attemptKey + ':' + id)]),
  ));
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [review, setReview] = useState(null);
  const [saveError, setSaveError] = useState('');
  const [notice, setNotice] = useState(null);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);

  useEffect(() => {
    if (demo) return;
    const abort = new AbortController();
    loadDeliveryTimeoutWorkflows(workflowApi, { signal: abort.signal })
      .then(({ active: catalog }) => { if (!abort.signal.aborted) setActive(catalog); })
      .catch(error => { if (!abort.signal.aborted) setLoadError(error.message); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [demo, revision]);

  const source = active[kind];
  const workflow = source?.workflow;
  const sourceId = workflow?.workflowId;
  const current = deliveryTimeoutValues(source);
  const attempt = attempts[kind]?.sourceId === sourceId ? attempts[kind] : null;
  const inputs = (edits[kind]?.sourceId === sourceId ? edits[kind]?.inputs : null) ?? attempt?.values ?? current;
  const values = Object.fromEntries(deliveryTimeoutFields.map(({ code }) => [
    code, Number(inputs[code]),
  ]));
  const differences = deliveryTimeoutFields.filter(({ code }) => current[code] !== values[code]);
  const invalid = !!workflow && !deliveryTimeoutFields.every(({ code }) => isDeliveryTimeout(values[code]));

  function rememberAttempt(id, value) {
    setAttempts(previous => ({ ...previous, [id]: value }));
    try {
      const key = attemptKey + ':' + id;
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch { /* The open page can still recover the draft if storage is unavailable. */ }
  }

  function reload() {
    setLoadError('');
    setLoading(true);
    setRevision(value => value + 1);
  }

  function openReview(event) {
    event.preventDefault();
    if (loading || invalid || !differences.length || saving) return;
    setSaveError('');
    setReview({ kind, source, values, differences, current });
  }

  async function save() {
    if (!review || saveLock.current || getSession()?.account?.role !== 'ADMIN') return;
    saveLock.current = true;
    setSaving(true);
    setSaveError('');
    const saveKind = review.kind;
    const reviewSourceId = review.source.workflow.workflowId;
    const remembered = attempts[saveKind];
    const draftId = remembered?.sourceId === reviewSourceId ? remembered.draftId : null;
    const operation = {
      ...review,
      draftId,
      onDraft: id => rememberAttempt(saveKind, { sourceId: reviewSourceId, draftId: id, values: review.values }),
    };
    if (draftId) operation.onDraft(draftId);
    try {
      const apply = () => applyDeliveryTimeouts(workflowApi, operation);
      const published = await (navigator.locks
        ? navigator.locks.request(attemptKey + ':' + saveKind, apply)
        : apply());
      rememberAttempt(saveKind, null);
      setActive(previous => ({ ...previous, [saveKind]: published }));
      setEdits(previous => ({ ...previous, [saveKind]: null }));
      setNotice({ kind: saveKind, version: published.workflow.versionNo });
      setReview(null);
    } catch (error) {
      if (error instanceof DeliveryTimeoutVersionChanged) {
        rememberAttempt(saveKind, null);
        setReview(null);
        reload();
      }
      setSaveError(error.message);
    } finally {
      setSaving(false);
      saveLock.current = false;
    }
  }

  return <section className="dt-page">
    <header className="dt-header">
      <h2>Cấu hình thời gian</h2>
      <div className="dt-types" role="group" aria-label="Loại giao hàng">
        {Object.entries(deliveryTypes).map(([id, type]) =>
          <Button key={id} aria-pressed={id === kind} disabled={saving} onClick={() => {
            setKind(id);
            setSaveError('');
          }}>{type.label}</Button>)}
      </div>
    </header>
    {demo ? <p className="dt-state">Đăng nhập tài khoản quản trị viên để chỉnh thời gian giao hàng.</p>
      : loading ? <p className="dt-state" role="status">Đang tải workflow đang áp dụng…</p>
      : loadError ? <div className="dt-state dt-error" role="alert">
        <p>{loadError}</p><Button onClick={reload}>Tải lại</Button>
      </div>
      : !workflow ? <p className="dt-state" role="status">Chưa có workflow {deliveryTypes[kind].label.toLowerCase()} đã phát hành có nhánh bàn giao tại SOS.</p>
      : <form className="dt-editor" onSubmit={openReview}>
        <div className="dt-version">
          <span>Đang dùng phiên bản {workflow.versionNo}</span>
          <Link to={'/admin/workflow-dispatch?' + new URLSearchParams({ workflowId: sourceId })}>Mở điều phối</Link>
        </div>
        <table className="dt-table">
          <thead><tr><th scope="col">Bước xác thực</th><th scope="col">Đang áp dụng</th><th scope="col">Thời gian mới</th></tr></thead>
          <tbody>
            {deliveryTimeoutFields.map(({ code, label }) => <tr key={code}>
              <th scope="row"><label htmlFor={'dt-' + code}>{label}</label>
                <small>{kind === 'important' && code === 'AUTH_RECEIVER' ? 'Khuôn mặt' : 'QR'}</small>
              </th>
              <td>{seconds(current[code])}</td>
              <td><div className="dt-field">
                <input id={'dt-' + code} type="number" min="1" max="2147483647" step="1" inputMode="numeric"
                  value={inputs[code]} required disabled={saving}
                  aria-invalid={!isDeliveryTimeout(values[code]) || undefined}
                  onChange={event => {
                    const value = event.target.value;
                    setNotice(null);
                    setEdits(previous => ({
                      ...previous, [kind]: { sourceId, inputs: { ...inputs, [code]: value } },
                    }));
                  }}/>
                <span aria-hidden="true">giây</span>
              </div></td>
            </tr>)}
          </tbody>
        </table>
        {kind === 'important' && <p className="dt-note">Mỗi phiên quét khuôn mặt tối đa 120 giây.</p>}
        {saveError && !review && <p className="dt-error" role="alert">{saveError}</p>}
        <footer className="dt-footer">
          <p role="status">
            {invalid ? 'Nhập số giây nguyên hợp lệ cho từng bước.'
              : differences.length ? differences.length + ' bước đã chỉnh'
              : notice?.kind === kind ? 'Đã áp dụng phiên bản ' + notice.version + ' cho nhiệm vụ mới.'
              : 'Chưa có thay đổi'}
          </p>
          <Button type="submit" tone="primary" disabled={invalid || !differences.length || saving}>Xem thay đổi</Button>
        </footer>
      </form>}
    {review && <Modal title="Xác nhận thay đổi" subtitle={deliveryTypes[review.kind].label}
      onClose={() => setReview(null)} busy={saving}>
      <ul className="dt-changes">
        {review.differences.map(({ code, label }) => <li key={code}>
          <strong>{label}</strong><span>{seconds(review.current[code])} → {seconds(review.values[code])}</span>
        </li>)}
      </ul>
      <p className="dt-modal-note">Thời gian mới áp dụng khi tạo nhiệm vụ mới.</p>
      {saveError && <p className="dt-modal-note dt-error" role="alert">{saveError}</p>}
      <footer className="dt-footer pt-dialog-footer">
        <Button disabled={saving} onClick={() => setReview(null)}>Quay lại</Button>
        <Button tone="primary" disabled={saving} onClick={save}>
          {saving ? 'Đang kiểm tra và phát hành…' : saveError ? 'Thử áp dụng lại' : 'Áp dụng cho nhiệm vụ mới'}
        </Button>
      </footer>
    </Modal>}
  </section>;
}
