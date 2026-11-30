import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../../features/robotOperations/api.js';
import { batteryDetailsUrl, batteryStateLabel, batteryBlockReason, batteryLevel } from '../../../features/robotOperations/batteryPolicy.js';

export function useRobotBatteryRead(robotId, resource, auto, revision) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!robotId) return;
    const controller = new AbortController();
    let timer;
    const load = async () => {
      if (document.hidden) {
        if (!controller.signal.aborted && auto) timer = setTimeout(load, 15000);
        return;
      }
      try {
        const data = await request(`/api/v1/robots/${encodeURIComponent(robotId)}/${resource}`, { signal: controller.signal });
        if (data?.robotId !== robotId) throw new Error('Dữ liệu pin không khớp robot.');
        if (!controller.signal.aborted) setState({ robotId, data, receivedAt: Date.now() });
      } catch (error) {
        if (!controller.signal.aborted) setState(previous => ({
          ...(previous?.robotId === robotId ? previous : {}), robotId, error: error.message,
        }));
        if (error.status === 404 && /API endpoint not found|No static resource/i.test(error.message)) return;
      }
      if (!controller.signal.aborted && auto) timer = setTimeout(load, 15000);
    };
    load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [robotId, resource, auto, revision]);

  return state?.robotId === robotId ? state : null;
}

export default function RobotBattery({ robotId, auto, revision, now, policy, policyUnavailable, chargerName }) {
  const current = useRobotBatteryRead(robotId, 'battery', auto, revision);
  const data = current?.data;
  // Advance the server's measurement age locally, including when auto refresh is paused.
  const age = data ? (data.ageSec ?? 0) + Math.max(0, now - current.receivedAt) / 1000 : 0;
  const stale = data?.estimateStatus === 'STALE' || data?.fresh === true && age > 60;
  const rawPercent = data?.batteryPercent;
  const percent = typeof rawPercent === 'number' ? rawPercent
    : typeof rawPercent === 'string' && rawPercent.trim() ? Number(rawPercent) : NaN;
  const available = Number.isFinite(percent) && percent >= 0 && percent <= 100;
  const outdated = stale || data?.fresh === false || !!current?.error;
  const level = available && !outdated && data?.fresh === true ? batteryLevel(percent, policy) : '';
  const text = available ? `${percent}%` : '--%';
  const note = current?.error ? available ? 'Lần gần nhất · Lỗi cập nhật' : 'Chưa tải được'
    : !available ? !robotId || data ? 'Chưa có dữ liệu' : 'Đang tải…'
    : outdated ? 'Dữ liệu cũ' : level === 'critical' ? 'Pin nguy cấp' : level === 'low' ? 'Pin thấp' : '';
  const tone = level === 'normal' ? 'is-good' : level ? `is-${level}` : '';
  const stateLabel = policy?.state && policy.state !== 'NORMAL' ? batteryStateLabel(policy.state) : '';
  const showState = stateLabel && stateLabel !== note;
  const reason = batteryBlockReason(policy?.blockedReason);
  const title = current?.error || (available ? `Mức pin ước tính của robot: ${text}${note ? ` · ${note}` : ''}.`
    : 'Đang chờ phần trăm pin từ robot.');

  const content = <span><small>Pin robot{robotId && <span aria-hidden="true"> ↗</span>}</small>
      <span className="rm-battery-gauge">
        <span className="rm-battery-track" aria-hidden="true"><span className="rm-battery-fill" style={{ width: `${available ? percent : 0}%` }} /></span>
        <strong role="status" aria-label={`Pin robot: ${text}${note ? ` · ${note}` : ''}`}>{text}</strong>
      </span>
      {note && <span className="rm-battery-note">{note}</span>}
      {policy?.testMode && <span className="rm-battery-policy">Đang kiểm thử</span>}
      {showState && <span className="rm-battery-policy">{stateLabel}{chargerName && ` · ${chargerName}`}</span>}
      {reason && <span className="rm-battery-policy">{reason}</span>}
      {policyUnavailable && <span className="rm-battery-policy">Chưa cập nhật trạng thái về sạc</span>}
    </span>;
  if (!robotId) return <div className="rm-robot-battery">{content}</div>;
  return <Link className={`rm-robot-battery ${tone}`} title={title} to={batteryDetailsUrl(robotId)}>{content}</Link>;
}
