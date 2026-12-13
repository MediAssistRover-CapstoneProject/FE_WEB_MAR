import { ArrowUpRight, RefreshCw, Send, UsersRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSession } from '../../../shared/session/session.js';
import { toast } from '../../../shared/notifications/toast.js';
import { getIncidentRouting, retryIncidentRouting, emergencyError } from '../../../features/operations/emergencyApi.js';
import { canRetryIncidentRouting, SOS_ROUTING_REASONS } from '../../../features/operations/emergencyCenter.js';

export default function IncidentRouting({ incident, account, onChange, onSaved, disabled }) {
  const [result, setResult] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0), [loading, setLoading] = useState(true);
  const lock = useRef(false), write = useRef(null);
  const eligible = canRetryIncidentRouting(incident, account);
  useEffect(() => () => write.current?.abort(), []);
  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    setLoading(true); setError(''); setResult(null);
    getIncidentRouting(incident.incidentId, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      validate(value, incident.incidentId);
      setResult(value);
    }).catch(cause => { if (!controller.signal.aborted) setError(emergencyError(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [incident.incidentId, incident.rowVersion, eligible, revision]);

  if (!eligible) return null;
  const retry = async () => {
    if (disabled || lock.current || !result?.canRetry || loading) return;
    if (getSession()?.account?.accountId !== account.accountId || getSession()?.account?.role !== 'ADMIN') {
      setError('Tài khoản đăng nhập đã thay đổi. Hãy tải lại trang.'); return;
    }
    lock.current = true; setBusy(true); setError('');
    write.current = new AbortController();
    try {
      const value = await retryIncidentRouting(incident.incidentId, result.incident.rowVersion, write.current.signal);
      if (write.current.signal.aborted) return;
      validate(value, incident.incidentId);
      setResult(value); onChange(value.incident);
      if (value.incident.sosResponderAccountId) {
        toast.success('Đã điều phối sự cố', 'Đã giao cho nhân viên đang trực.');
        onSaved();
      } else {
        toast.warning('Chưa điều phối được sự cố', SOS_ROUTING_REASONS[value.eligibility.reason]);
      }
    } catch (cause) {
      if (!write.current.signal.aborted) {
        setResult(null);
        toast.error('Không thể điều phối lại', emergencyError(cause));
        setError('Bấm “Kiểm tra lại” để lấy trạng thái mới nhất trước khi gửi lại.');
      }
    } finally { lock.current = false; setBusy(false); }
  };
  const eligibility = result?.eligibility;
  const staffing = {
    READY: 'Có 1 nhân viên đủ điều kiện',
    NO_CHECKED_IN_STAFF: 'Chưa có người đủ điều kiện',
    MULTIPLE_CHECKED_IN_STAFF: 'Có nhiều người đủ điều kiện',
  };
  return <section className="ec-routing-check" aria-label="Kiểm tra điều phối SOS">
    <h4><UsersRound size={19}/>Điều phối hỗ trợ</h4>
    {loading && <p role="status">Đang kiểm tra phòng SOS và nhân viên đã check-in…</p>}
    {eligibility && <>
      <dl>
        <div><dt>Phòng tiếp nhận</dt><dd>{eligibility.roomName || 'Chưa xác định'}</dd></div>
        <div><dt>Nhân viên trực</dt><dd>{staffing[eligibility.reason] || 'Chưa xác định'}</dd></div>
      </dl>
      <p>{eligibility.reason === 'NO_CHECKED_IN_STAFF'
        ? 'Kiểm tra ca trực và trạng thái check-in tại phòng SOS.'
        : SOS_ROUTING_REASONS[eligibility.reason] || 'Chưa xác định điều kiện điều phối. Hãy kiểm tra lại cấu hình.'}</p>
      {!result.canRetry && <p className="ec-inline-warning">Sự cố đã thay đổi hoặc đã có người phụ trách. Hãy tải lại chi tiết.</p>}
    </>}
    {error && <p className="ec-inline-warning" role="alert">{error}</p>}
    <div className="ec-routing-links">
      <Link to="/admin/staff-shifts">Kiểm tra ca trực <ArrowUpRight size={15}/></Link>
      <Link to="/admin/facility?tab=rooms">Kiểm tra phòng SOS <ArrowUpRight size={15}/></Link>
    </div>
    <div className="ec-routing-actions">
      <button className="ec-button" disabled={busy || loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={16}/>Kiểm tra lại</button>
      <button className="ec-button ec-primary" disabled={disabled || busy || loading || !!error || !result?.canRetry}
        title="Kiểm tra lại ca trực và gửi cảnh báo cho nhân viên phù hợp" onClick={retry}>
        <Send size={16}/>{busy ? 'Đang điều phối…' : 'Điều phối lại'}
      </button>
    </div>
  </section>;
}

function validate(value, id) {
  if (value?.incident?.incidentId !== id || !Number.isFinite(value.incident.rowVersion)
    || !value.eligibility?.reason || typeof value.canRetry !== 'boolean')
    throw Error('Máy chủ chưa xác nhận kết quả kiểm tra điều phối. Hãy tải lại.');
}
