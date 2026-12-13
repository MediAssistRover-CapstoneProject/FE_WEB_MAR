import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { API_BASE_URL } from '../../../shared/api/client.js';
import { toast } from '../../../shared/notifications/toast.js';
import { getSession } from '../../../shared/session/session.js';
import { Button, Icon, Modal } from '../../../shared/ui/WorkspaceControls.jsx';
import AdminNotificationLink from '../../../app/layouts/AdminNotificationLink.jsx';
import DeliveryFlow from './DeliveryFlow.jsx';
import {
  applyDeliveryTimeouts, deliveryTimeoutFields, deliveryTimeoutValues, deliveryTypes,
  DeliveryTimeoutVersionChanged, isDeliveryTimeout, loadDeliveryTimeoutWorkflows,
} from '../../../features/workflows/deliveryTimeouts.js';
import { workflowApi } from '../../../features/workflows/workflowApi.js';
import './deliveryTimeouts.css';

const formatTime = new Intl.NumberFormat('vi-VN');
const seconds = value => formatTime.format(value) + ' giây';
const deliveryHelp = {
  standard: 'Quét mã QR khi gửi và nhận hàng.',
  important: 'Gửi bằng mã QR, nhận bằng khuôn mặt.',
};
const steps = {
  AUTH_SENDER: <path d="M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M12 15V3m-5 5 5-5 5 5" />,
  AUTH_RECEIVER: <path d="M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M12 3v12m-5-5 5 5 5-5" />,
  AUTH_SOS: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 0 1 16 0Z" /><path d="M12 7v6m-3-3h6" /></>,
};

function TimeoutRow({ field, face, current, input, disabled, onChange }) {
  const { code, label } = field;
  const value = Number(input);
  const valid = isDeliveryTimeout(value);
  const changed = valid && current !== value;
  const id = 'dt-' + code;
  const base = valid ? value : current;
  const waitFor = { AUTH_SENDER: 'người gửi', AUTH_RECEIVER: 'người nhận', AUTH_SOS: 'tại SOS' }[code];
  return <tr className={changed ? 'dt-modified' : undefined}>
    <th scope="row">
      <div className="dt-step">
        <span className={'dt-icon ' + code} aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{steps[code]}</svg>
        </span>
        <div>
          <label htmlFor={id}>{label}</label>
          <small>{face ? 'Khuôn mặt' : 'Mã QR'}</small>
        </div>
      </div>
    </th>
    <td className="dt-current">
      <span className="dt-mobile-label">Đang áp dụng</span>
      {seconds(current)}
    </td>
    <td className="dt-new">
      <span className="dt-mobile-label">Thời gian mới</span>
      <div className="dt-field">
        <button type="button" aria-label={'Giảm 1 giây chờ ' + waitFor}
          disabled={disabled || !isDeliveryTimeout(base - 1)} onClick={() => onChange(base - 1)}>−</button>
        <input id={id} type="number" min="1" max="2147483647" step="1" inputMode="numeric"
          value={input ?? ''} required disabled={disabled} aria-invalid={!valid || undefined}
          aria-describedby={valid ? id + '-unit' : id + '-error'}
          onChange={event => onChange(event.target.value)} />
        <span id={id + '-unit'}>giây</span>
        <button type="button" aria-label={'Tăng 1 giây chờ ' + waitFor}
          disabled={disabled || !isDeliveryTimeout(base + 1)} onClick={() => onChange(base + 1)}><Icon name="plus" /></button>
      </div>
      {!valid && <small id={id + '-error'} className="dt-error">Nhập số nguyên từ 1 đến 2.147.483.647 giây.</small>}
      {changed && <small className="dt-delta">{value > current ? 'Tăng ' : 'Giảm '}{seconds(Math.abs(value - current))}</small>}
    </td>
  </tr>;
}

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
  function draftFor(id) {
    const workflowId = active[id]?.workflow.workflowId;
    if (!workflowId) return null;
    if (edits[id]?.sourceId === workflowId) return edits[id].inputs;
    return attempts[id]?.sourceId === workflowId ? attempts[id].values : null;
  }
  const inputs = draftFor(kind) ?? current;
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
      toast.success(`Đã áp dụng phiên bản ${published.workflow.versionNo} cho nhiệm vụ mới.`, deliveryTypes[saveKind].label);
      setReview(null);
    } catch (error) {
      if (error instanceof DeliveryTimeoutVersionChanged) {
        rememberAttempt(saveKind, null);
        setReview(null);
        reload();
      }
      setSaveError(error.message || 'Chưa thể áp dụng thay đổi. Vui lòng thử lại.');
      toast.error('Không áp dụng được thời gian mới.', error.message);
    } finally {
      setSaving(false);
      saveLock.current = false;
    }
  }

  function resetChanges() {
    setEdits(previous => ({ ...previous, [kind]: null }));
    // Keep the draft ID for retries, without restoring discarded edits after a reload.
    if (attempt) rememberAttempt(kind, { ...attempt, values: current });
  }

  return <section className="dt-page">
    <header className="dt-header">
      <div>
        <div className="dt-path">Tự động hóa <Icon name="chevron" /> Giao hàng</div>
        <h1>Thời gian giao hàng</h1>
      </div>
      <div className="dt-actions">
        {!demo && <Button icon="refresh" className="dt-refresh" disabled={loading || saving}
          aria-label="Làm mới" title="Làm mới" onClick={reload} />}
        {workflow && !loading && !loadError && <Link className="pt-btn" to={'/admin/workflow-dispatch?' + new URLSearchParams({ workflowId: sourceId })}>
          Mở điều phối <Icon name="launch" />
        </Link>}
        <AdminNotificationLink />
      </div>
    </header>
    <div className="dt-types" role="group" aria-label="Loại giao hàng">
      {Object.entries(deliveryTypes).map(([id, type]) => {
        const selected = id === kind;
        const draft = draftFor(id);
        const published = deliveryTimeoutValues(active[id]);
        const dirty = draft && deliveryTimeoutFields.some(({ code }) => Number(draft[code]) !== published[code]);
        return <div key={id} className={'dt-type dt-' + id + (selected ? ' dt-selected' : '')}>
          <span className="dt-icon"><Icon name={id === 'standard' ? 'package' : 'shield'} /></span>
          <div>
            <button type="button" aria-pressed={selected} disabled={saving} aria-describedby={'dt-help-' + id}
              onClick={() => { setKind(id); setSaveError(''); }}>
              {type.label}
            </button>
            {dirty && <span className="dt-dirty" title="Chưa áp dụng" />}
            <p id={'dt-help-' + id}>{deliveryHelp[id]}{dirty && <span className="sr-only"> Có thay đổi chưa áp dụng.</span>}</p>
          </div>
          <span className="dt-choice">{selected && <Icon name="check" />}</span>
        </div>;
      })}
    </div>
    {demo ? <p className="dt-state">Đăng nhập tài khoản quản trị viên để chỉnh thời gian giao hàng.</p>
      : loading ? <p className="dt-state" role="status">Đang tải cấu hình giao hàng…</p>
      : loadError ? <div className="dt-state dt-error" role="alert">
        <p>{loadError}</p><Button onClick={reload}>Tải lại</Button>
      </div>
      : !workflow ? <div className="dt-state" role="status">
        <span className="dt-icon"><Icon name="workflow" /></span>
        <h2>Chưa có quy trình phù hợp</h2>
        <p>Hãy phát hành quy trình {deliveryTypes[kind].label.toLowerCase()} có bước bàn giao tại SOS.</p>
        <Link className="pt-btn" to="/workflow">Mở thiết kế quy trình <Icon name="launch" /></Link>
      </div>
      : <div className="dt-workspace">
        <form className="dt-editor" onSubmit={openReview}>
          <div className="dt-version">
            <h2>Thời gian chờ xác thực</h2>
            <span title={workflow.workflowName}>Đang dùng v{workflow.versionNo}</span>
          </div>
          <table className="dt-table" aria-label="Thời gian chờ từng bước">
            <thead><tr><th scope="col">Bước xác thực</th><th scope="col">Đang áp dụng</th><th scope="col">Thời gian mới</th></tr></thead>
            <tbody>
              {deliveryTimeoutFields.map(field => <TimeoutRow key={field.code} field={field}
                face={kind === 'important' && field.code === 'AUTH_RECEIVER'} current={current[field.code]}
                input={inputs[field.code]} disabled={saving} onChange={value => setEdits(previous => ({
                  ...previous, [kind]: { sourceId, inputs: { ...inputs, [field.code]: value } },
                }))} />)}
            </tbody>
          </table>
          <div className="dt-notes">
            <Icon name="info" />
            <div>
              {kind === 'important' && <p>Mỗi phiên quét khuôn mặt tối đa 120 giây.</p>}
              <p>Thay đổi chỉ áp dụng cho nhiệm vụ mới.</p>
            </div>
          </div>
          <footer className="dt-footer">
            <p role="status" className={invalid ? 'dt-error' : differences.length ? 'dt-pending' : ''}>
              {invalid ? 'Kiểm tra lại thời gian đã nhập.'
                : differences.length ? differences.length + ' bước đã chỉnh' : 'Chưa có thay đổi'}
            </p>
            {!!differences.length && <Button disabled={saving} onClick={resetChanges}>Đặt lại</Button>}
            <Button type="submit" icon="arrow" tone="primary" disabled={invalid || !differences.length || saving}>Xem thay đổi</Button>
          </footer>
        </form>
        <DeliveryFlow kind={kind} values={values} current={current} />
      </div>}
    {review && <Modal title="Xác nhận thay đổi" subtitle={deliveryTypes[review.kind].label}
      onClose={() => setReview(null)} busy={saving}>
      <ul className="dt-changes">
        {review.differences.map(({ code, label }) => <li key={code}>
          <strong>{label}</strong><span>{seconds(review.current[code])} → <b>{seconds(review.values[code])}</b></span>
        </li>)}
      </ul>
      <p className="dt-modal-note">Thời gian mới áp dụng khi tạo nhiệm vụ mới.</p>
      {saveError && <p className="dt-modal-note dt-error">{saveError}</p>}
      <footer className="dt-footer pt-dialog-footer">
        <Button disabled={saving} onClick={() => setReview(null)}>Quay lại</Button>
        <Button tone="primary" disabled={saving} onClick={save}>
          {saving ? 'Đang kiểm tra và phát hành…' : saveError ? 'Thử áp dụng lại' : 'Áp dụng cho nhiệm vụ mới'}
        </Button>
      </footer>
    </Modal>}
  </section>;
}
