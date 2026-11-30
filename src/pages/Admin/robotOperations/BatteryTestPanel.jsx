import { useLayoutEffect, useRef, useState } from 'react';
import { confirmAction } from '../../../components/appDialog.js';
import { apiRequest } from '../../../features/api/client.js';
import { getSession } from '../../../features/auth/session.js';
import { batteryBlockReason } from '../../../features/robotOperations/batteryPolicy.js';
import './batteryTest.css';

export default function BatteryTestPanel(props) {
  if (!props.robotId || getSession()?.account?.role !== 'ADMIN') return null;
  return <BatteryTestForm key={props.robotId} {...props} />;
}

function BatteryTestForm({ robotId, robotName, chargers = [], policy, onChange, onBusyChange, disabled, executionDisabled }) {
  const [percent, setPercent] = useState('10');
  const [duration, setDuration] = useState('120');
  const [endpointId, setEndpointId] = useState('');
  const [pending, setPending] = useState('');
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const requestRef = useRef(null);
  const latest = useRef(null);
  const active = policy?.testMode === true;
  const available = !disabled && policy?.robotId === robotId;
  const endpointAvailable = !endpointId || chargers.some(charger => charger.endpointId === endpointId);
  const valid = percent.trim() !== '' && Number.isFinite(Number(percent)) && Number(percent) >= 0 && Number(percent) <= 100
    && Number.isInteger(Number(duration)) && Number(duration) >= 15 && Number(duration) <= 300 && endpointAvailable;

  useLayoutEffect(() => {
    latest.current = { available, active, valid, executionDisabled, onBusyChange };
  }, [available, active, valid, executionDisabled, onBusyChange]);
  useLayoutEffect(() => () => {
    if (requestRef.current) {
      requestRef.current.abort();
      latest.current.onBusyChange?.(false);
    }
  }, []);

  async function submit(action) {
    const ending = action === 'end';
    const previewing = action === 'preview';
    function allowed() {
      return getSession()?.account?.role === 'ADMIN' && latest.current.available &&
        (ending ? latest.current.active : !latest.current.active && latest.current.valid && (previewing || !latest.current.executionDisabled));
    }
    if (requestRef.current || !allowed()) return;
    const request = new AbortController();
    requestRef.current = request;
    onBusyChange?.(true);
    setPending(action);
    setPreview(null);
    setError('');
    setMessage('');
    let sent = false;
    try {
      if (action === 'run') {
        const accepted = await confirmAction(`Chạy thử mức pin ${percent}% trong ${duration} giây trên ${robotName || robotId}? Thử nghiệm có thể phát cảnh báo, dừng nhiệm vụ hiện tại và điều khiển robot về điểm sạc.`);
        if (!accepted || request.signal.aborted || !allowed()) return;
      }
      sent = true;
      const result = await apiRequest(`/api/v1/admin/robots/${encodeURIComponent(robotId)}/battery-policy/test`, {
        method: ending ? 'DELETE' : 'POST',
        body: ending ? undefined : {
          percent: Number(percent), ttlSec: Number(duration), dryRun: previewing,
          ...(endpointId ? { endpointId } : {}),
        },
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(15000)]),
        retry: false,
      });
      if (request.signal.aborted) return;
      if (result?.robotId !== robotId || result.dryRun !== previewing) {
        throw new Error('Phản hồi kiểm thử chưa khớp với yêu cầu.');
      }
      if (previewing) {
        setPreview(result);
      } else {
        setMessage(ending ? 'Đã gửi yêu cầu kết thúc thử nghiệm.' : 'Máy chủ đã tiếp nhận thử nghiệm.');
        onChange(result);
      }
    } catch (cause) {
      if (!request.signal.aborted) {
        setError(cause.message);
        if (sent && !previewing) onChange();
      }
    } finally {
      if (!request.signal.aborted) {
        requestRef.current = null;
        setPending('');
        latest.current.onBusyChange?.(false);
      }
    }
  }

  function clearResult() {
    setPreview(null);
    setMessage('');
    setError('');
  }

  return <details className="bp-card bp-test">
    <summary>Kiểm thử pin{active && <span>Đang thử nghiệm</span>}</summary>
    {active ? <div className="bp-test-active">
      <p>Mức pin thử <strong>{policy.requestedPercent != null ? `${policy.requestedPercent}%` : 'chưa xác định'}</strong>
        {policy.testExpiresAt && <> · Hết hạn lúc <time dateTime={policy.testExpiresAt}>{new Date(policy.testExpiresAt).toLocaleTimeString('vi-VN')}</time></>}
      </p>
      <button type="button" className="bp-secondary" disabled={!available || !!pending} onClick={() => submit('end')}>{pending === 'end' ? 'Đang kết thúc…' : 'Kết thúc thử nghiệm'}</button>
    </div> : <form onChange={clearResult} onSubmit={event => { event.preventDefault(); submit('preview'); }}>
      <div className="bp-test-fields">
        <label>Mức pin thử (%)<input type="number" min="0" max="100" step="any" required value={percent} disabled={!available || !!pending} onChange={event => setPercent(event.target.value)} /></label>
        <label>Thời hạn (giây)<input type="number" min="15" max="300" step="1" required value={duration} disabled={!available || !!pending} onChange={event => setDuration(event.target.value)} /></label>
        <label>Điểm sạc thử nghiệm<select value={endpointId} disabled={!available || !!pending} onChange={event => setEndpointId(event.target.value)}>
          <option value="">Tự chọn điểm sạc</option>
          {!endpointAvailable && <option value={endpointId} disabled>Điểm sạc đã ngừng hoạt động</option>}
          {chargers.map(charger => <option key={charger.endpointId} value={charger.endpointId}>{charger.endpointName || charger.endpointCode}</option>)}
        </select></label>
      </div>
      <div className="bp-test-actions">
        <button type="submit" disabled={!available || !valid || !!pending}>{pending === 'preview' ? 'Đang xem trước…' : 'Xem trước'}</button>
        <button type="button" className="bp-secondary" disabled={!available || !valid || !!pending || executionDisabled} onClick={() => submit('run')}>{pending === 'run' ? 'Đang xử lý…' : 'Chạy thử trên robot'}</button>
      </div>
      {preview && available && endpointAvailable && <div className="bp-test-result" role="status">
        <strong>Dự kiến với mức pin thử {preview.requestedPercent}%</strong>
        <p>{preview.wouldAlert ? 'Phát cảnh báo pin.' : 'Chưa đến ngưỡng cảnh báo.'} {preview.wouldReturn ? 'Yêu cầu robot về sạc.' : 'Chưa đến ngưỡng tự về sạc.'}</p>
        {preview.wouldReturn && preview.blockedReason && <p>{batteryBlockReason(preview.blockedReason)}</p>}
      </div>}
    </form>}
    {message && <p className="bp-notice" role="status">{message}</p>}
    {error && <p className="bp-error" role="alert">{error}</p>}
  </details>;
}
