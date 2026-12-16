import { useEffect, useRef, useState } from 'react';
import {
  Bot, CalendarClock, ChevronDown, CircleAlert, CircleCheckBig, Clock3, Hourglass,
  Layers, RefreshCw, Save, Send, SlidersHorizontal, Wifi, WifiOff,
} from 'lucide-react';
import robotImage from '../../../shared/assets/mentorpi-m1.png';
import { toast } from '../../../shared/notifications/toast.js';
import { mqttChange, mqttModes, mqttOverview } from '../../../features/admin/settings/systemSettings.js';
import { systemSettingsApi as api } from '../../../features/admin/settings/systemSettingsApi.js';
import { Badge, count, Details, Feedback, timestamp } from './SettingsControls.jsx';
import SettingsArt from './SettingsArt.jsx';
import './mqttSettings.css';

const clock = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', timeStyle: 'medium' });

function NetworkStatus({ data }) {
  const { broker, connected, dispatch, total, ready, reason } = mqttOverview(data);
  const links = [
    ['server', 'Máy chủ MQTT', broker, connected],
    ['cloud', 'Phát lệnh', dispatch, data.dispatchEffective],
    ['rover', 'Robot sẵn sàng', ready + ' / ' + total, ready > 0],
  ];
  const observed = Date.parse(data.observedAt);
  return <section className="sys-card sys-mqtt-network">
    <header>
      <h3>Đường truyền lệnh</h3>
      <p><Clock3 />{Number.isFinite(observed)
        ? <time dateTime={data.observedAt} title={timestamp(data.observedAt)}>Cập nhật lúc {clock.format(observed)}</time>
        : 'Chưa có thời gian cập nhật'}</p>
    </header>
    <dl className="sys-mqtt-flow">{links.map(([art, label, value, good]) => <div key={art}>
      <dt>
        <span className="sys-mqtt-illustration" aria-hidden="true"><SettingsArt name={art} /></span>
        {label}
      </dt>
      <dd><Badge good={good}>{value}</Badge></dd>
    </div>)}</dl>
    {reason && <p className="sys-notice"><CircleAlert />{reason}</p>}
  </section>;
}

function RobotTable({ data, robots }) {
  const sessions = data.robots || [];
  return <section className="sys-card sys-mqtt-roster">
    <h3><Bot />Trạng thái robot</h3>
    <Feedback error={robots.error} />
    {sessions.length ? <table className="sys-mqtt-table" aria-label="Trạng thái robot MQTT">
      <thead><tr><th>Robot</th><th>Kết nối</th><th>Tín hiệu gần nhất</th><th>Nhận lệnh</th></tr></thead>
      <tbody>{sessions.map((session, index) => {
        const robot = robots.data?.find(item => item.robotId === session.robotId);
        const connected = session.handshakeAccepted && session.handshakeAcked;
        const SignalIcon = connected ? Wifi : WifiOff;
        const ready = session.dispatchReady;
        const failure = session.failureReason === 'HELLO required' ? 'Chờ robot gửi tín hiệu kết nối.' : session.failureReason;
        return <tr key={session.robotId}>
          <td><div className="sys-mqtt-device">
            <img src={robotImage} alt="" />
            <div><strong>{robot?.robotName || robot?.robotCode || 'Robot ' + (index + 1)}</strong>
              {failure && <small>{failure}</small>}</div>
          </div></td>
          <td data-label="Kết nối"><span className="sys-mqtt-signal" data-connected={connected}><SignalIcon />
            {connected ? 'Đã xác nhận' : 'Chưa kết nối'}</span></td>
          <td data-label="Tín hiệu gần nhất">{session.heartbeatAgeSeconds == null ? 'Chưa có tín hiệu' : count(Math.round(session.heartbeatAgeSeconds)) + ' giây trước'}</td>
          <td data-label="Nhận lệnh"><Badge good={ready}>{ready ? 'Sẵn sàng' : 'Chưa sẵn sàng'}</Badge></td>
        </tr>;
      })}</tbody>
    </table> : <p className="sys-empty">Chưa có robot được đăng ký MQTT.</p>}
  </section>;
}

function DispatchControls({ data, busy, setBusy, reload }) {
  const { rollout } = data;
  const [mode, setMode] = useState(rollout.mode);
  const [halted, setHalted] = useState(rollout.dispatchHalted);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const lock = useRef(false);
  useEffect(() => {
    setMode(rollout.mode);
    setHalted(rollout.dispatchHalted);
    setNote('');
    setError('');
  }, [rollout.revision, rollout.mode, rollout.dispatchHalted]);

  async function submit(event) {
    event.preventDefault();
    if (lock.current || busy) return;
    setError('');
    try {
      const body = mqttChange(data, mode, halted, note);
      lock.current = true;
      setBusy(true);
      await api.changeMqtt(body);
      toast.success('Đã cập nhật điều phối MQTT.');
      reload();
    } catch (cause) {
      if (cause.status === 409) {
        toast.warning('Cấu hình đã được thay đổi ở nơi khác.', 'Kiểm tra trạng thái sau khi tải lại.');
        reload();
      } else setError(cause.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const current = Object.keys(mqttModes).indexOf(rollout.mode);
  return <Details title="Điều khiển điều phối" icon={SlidersHorizontal} meta={rollout.dispatchHalted ? 'Đang tạm ngừng' : 'Nâng cao'}>
    <form onSubmit={submit}>
      <fieldset className="sys-stack" disabled={busy}>
        <label className="sys-checkbox"><input type="checkbox" checked={halted} onChange={event => setHalted(event.target.checked)} />
          Tạm ngừng phát lệnh mới</label>
        <p>Robot đang di chuyển vẫn có thể tiếp tục thực hiện lệnh đã nhận.</p>
        <details className="sys-nested">
          <summary>Chuyển chế độ tương thích<ChevronDown /></summary>
          <p>Chỉ được chuyển tiếp từng bước. Sau khi lưu, bạn không thể quay lại chế độ trước.</p>
          <label className="sys-field">Chế độ vận hành
            <select value={mode} onChange={event => setMode(event.target.value)}>
              {Object.entries(mqttModes).map(([value, label], index) =>
                <option key={value} value={value} disabled={index < current || index > current + 1}>{label}</option>)}
            </select>
          </label>
          {data.legacyJobsBlockingCutover > 0 && <p>Còn {count(data.legacyJobsBlockingCutover)} công việc cũ cần hoàn tất hoặc đối soát.</p>}
        </details>
        <label className="sys-field">Lý do thay đổi
          <textarea value={note} onChange={event => setNote(event.target.value)} maxLength={1000} required placeholder="Nhập lý do để lưu vào nhật ký" />
        </label>
        <Feedback error={error} />
        <button className="sys-button sys-primary" disabled={!note.trim() || mode === rollout.mode && halted === rollout.dispatchHalted}>
          <Save />Lưu điều phối
        </button>
      </fieldset>
    </form>
  </Details>;
}

export default function MqttSettings({ status, robots, busy, setBusy, reload }) {
  const data = status.data;
  if (status.error) return <Feedback error={status.error} />;
  if (!data?.rollout) return status.loading ? <div className="sys-card sys-placeholder">Đang kiểm tra kết nối…</div>
    : <Feedback error="Máy chủ chưa trả về cấu hình MQTT hợp lệ." />;
  const pending = [
    [Send, 'Lệnh chưa gửi', data.unpublished?.count],
    [Hourglass, 'Sự kiện đang chờ', data.inbox?.count],
    [CircleCheckBig, 'Xác nhận chưa gửi', data.eventAcks?.count],
    [RefreshCw, 'Cần phục hồi', data.recoveryJobs],
  ];
  const blockers = data.workflows?.filter(item => !item.configurationReady) || [];
  return <div className="sys-stack sys-mqtt">
    <NetworkStatus data={data} />
    <RobotTable data={data} robots={robots} />
    <section className="sys-card sys-mqtt-queues">
      <h3><Layers />Hàng đợi</h3>
      <dl>{pending.map(([Icon, label, number]) => <div key={label}>
        <dt><span><Icon /></span>{label}</dt>
        <dd>{count(number)}</dd>
      </div>)}</dl>
      {blockers.length > 0 && <details className="sys-nested">
        <summary><span><CalendarClock />{blockers.length} quy trình chưa sẵn sàng</span><ChevronDown /></summary>
        {blockers.map(item => <p key={item.workflowId}><strong>{item.workflowCode}</strong> · {item.blocker || 'Kiểm tra cấu hình quy trình.'}</p>)}
      </details>}
    </section>
    <DispatchControls data={data} busy={busy || status.loading} setBusy={setBusy} reload={reload} />
  </div>;
}
