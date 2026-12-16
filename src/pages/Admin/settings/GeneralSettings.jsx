import { Link } from 'react-router-dom';
import {
  ArrowRight, ArrowUpRight, Bot, CalendarDays, Check, CircleAlert, DoorOpen, Hospital,
  Settings, Siren, SlidersHorizontal, Timer, Volume2, WifiOff,
} from 'lucide-react';
import { settingLabels } from '../../../features/admin/workspace/workspaceCatalog.js';
import { mqttOverview, settingSpecs } from '../../../features/admin/settings/systemSettings.js';
import { Badge, Details, Feedback, SettingForm, timestamp } from './SettingsControls.jsx';
import SettingsArt from './SettingsArt.jsx';
import './generalSettings.css';

function ConnectionSummary({ status }) {
  const data = status.data;
  const summary = data?.rollout && mqttOverview(data);
  const dispatchReady = data?.dispatchEffective;
  return <section className="sys-summary" aria-label="Tình trạng kết nối MQTT">
    <SettingsArt name="hospital">
      {!summary?.connected && <span className="sys-no-signal"><WifiOff /></span>}
    </SettingsArt>
    <div className="sys-summary-body">
      <Badge good={summary?.connected}>
        {summary?.broker || (status.loading ? 'Đang kiểm tra' : 'Chưa có dữ liệu')}
      </Badge>
      <h3>Kết nối robot</h3>
      {summary ? <dl className="sys-stats" title={'Cập nhật lúc ' + timestamp(data.observedAt)}>
        <div><dt>Robot sẵn sàng</dt><dd>{summary.ready}<span> / {summary.total}</span></dd></div>
        <div><dt>Phát lệnh</dt><dd className={dispatchReady ? 'sys-positive' : 'sys-caution'}>
          {dispatchReady ? <Check /> : <CircleAlert />}{summary.dispatch}
        </dd></div>
      </dl> : status.loading ? <p>Đang kiểm tra kết nối…</p> :
        <Feedback error={status.error || 'Không có thông tin kết nối MQTT.'} />}
      <Link className="sys-button sys-primary" to="?tab=mqtt">Xem chẩn đoán MQTT <ArrowRight /></Link>
    </div>
  </section>;
}

function SosRoom({ settings, rooms, floors }) {
  const row = settings.find(item => item.settingKey === 'sos.monitoring-room-id');
  const id = row?.active === false ? null : row?.settingValue?.value;
  const room = rooms.data?.find(item => item.roomId === id);
  const floor = floors.data?.find(item => item.floorId === room?.floorId);
  const available = room?.active && (!room.floorId || floor?.active);
  const error = rooms.error || floors.error;
  const pending = floors.loading || rooms.loading;
  return <section className="sys-card sys-sos" aria-label="Phòng tiếp nhận SOS">
    <header>
      <span className="sys-icon"><Siren /></span>
      <h3>Tiếp nhận SOS</h3>
      {!pending && !error && <Badge good={!!available}>{available ? 'Đã cấu hình' : id ? 'Cần kiểm tra' : 'Chưa cấu hình'}</Badge>}
    </header>
    <div className="sys-room">
      <SettingsArt name="reception" />
      {error ? <Feedback error={error} /> : pending ? <p>Đang tải phòng…</p> :
        <div className="sys-room-copy">
          <Hospital />
          <div>
            <strong>{!id ? 'Chưa cấu hình phòng tiếp nhận SOS.' : !available ? 'Phòng tiếp nhận SOS không còn khả dụng.' :
              room.roomName || room.roomCode}</strong>
            {available && <p>{[room.roomName && room.roomCode, floor?.floorName].filter(Boolean).join('  ·  ')}</p>}
          </div>
        </div>}
    </div>
    <footer>
      <Link to="/admin/facility?tab=rooms"><DoorOpen />Quản lý phòng<ArrowUpRight /></Link>
      <Link to="/admin/staff-shifts" title="Phòng cần đúng một nhân viên đã vào ca và chưa kết thúc ca trực.">
        <CalendarDays />Xem lịch trực<ArrowUpRight />
      </Link>
    </footer>
  </section>;
}

function Shortcuts() {
  return <aside className="sys-card sys-shortcuts">
    <h3>Truy cập nhanh</h3>
    <Link to="/admin/robot-setup"><Settings />Thiết lập vận hành</Link>
    <Link to="/admin/voice-scripts"><Volume2 />Giọng nói &amp; kịch bản</Link>
    <Link to="/admin/robots"><Bot />Trạng thái robot</Link>
  </aside>;
}

export default function GeneralSettings({ settings, rooms, floors, status, reload, busy, setBusy }) {
  const values = settings.data || [];
  const other = values.filter(row => !settingSpecs[row.settingKey] && !row.settingKey.startsWith('retention.') && row.settingKey !== 'robot.speech.profile');
  return <div className="sys-stack sys-general">
    <ConnectionSummary status={status} />
    <Feedback error={settings.error} />
    {settings.loading && !settings.data && <div className="sys-card sys-placeholder">Đang tải thiết lập vận hành…</div>}
    {settings.data && <div className="sys-general-grid">
      <section className="sys-card sys-threshold">
        <header>
          <span className="sys-icon"><Timer /></span>
          <div><h3>Ngưỡng mất kết nối</h3><p>Thời gian chờ tín hiệu từ robot</p></div>
        </header>
        <SettingForm timer rows={values} settingKey="operations.robot_offline_threshold_seconds"
          onSaved={reload} setBusy={setBusy} disabled={settings.loading || busy} />
      </section>
      <SosRoom settings={values} rooms={rooms} floors={floors} />
    </div>}
    <Shortcuts />
    {settings.data && <Details title="Cấu hình khác" icon={SlidersHorizontal}>
      <p>{other.length ? 'Các thông số kỹ thuật chỉ cho phép xem.' : 'Không có cấu hình khác.'}</p>
      {other.map(row => <div className="sys-technical-row" key={row.systemSettingId}>
        <strong>{settingLabels[row.settingKey] || row.settingKey}</strong>
        <code>{row.settingKey}</code><pre>{JSON.stringify(row.settingValue?.value, null, 2)}</pre>
      </div>)}
    </Details>}
  </div>;
}
