import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Database, Radio, RefreshCw, SlidersHorizontal } from 'lucide-react';
import AdminNotificationLink from '../../../app/layouts/AdminNotificationLink.jsx';
import { getSession } from '../../../shared/session/session.js';
import { systemSettingsApi as api } from '../../../features/admin/settings/systemSettingsApi.js';
import '@fontsource-variable/inter/wght.css';
import './systemSettings.css';
import './settingsFrame.css';
import GeneralSettings from './GeneralSettings.jsx';
import MqttSettings from './MqttSettings.jsx';
import RetentionSettings from './RetentionSettings.jsx';
import { Feedback } from './SettingsControls.jsx';

const tabs = [
  { id: 'settings', title: 'Vận hành chung', icon: SlidersHorizontal, page: GeneralSettings },
  { id: 'mqtt', title: 'Chẩn đoán MQTT', icon: Radio, page: MqttSettings },
  { id: 'retention', title: 'Lưu trữ dữ liệu', icon: Database, page: RetentionSettings },
];

export default function SystemSettingsPage() {
  const session = getSession();
  if (session?.account?.role !== 'ADMIN' || session.mode === 'demo') {
    return <section className="sys-page"><Feedback error="Đăng nhập tài khoản quản trị viên để xem và thay đổi cài đặt hệ thống." /></section>;
  }
  return <SettingsWorkspace account={session.account} />;
}

// A refresh invalidates the previous snapshot immediately, even before the next effect runs.
function useResource(loader, revision) {
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!loader) {
      setState(null);
      return;
    }
    const controller = new AbortController();
    loader(controller.signal).then(data => {
      if (!controller.signal.aborted) setState({ revision, data });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ revision, error: error.message || 'Không thể tải dữ liệu.' });
    });
    return () => controller.abort();
  }, [loader, revision]);
  if (!loader) return {};
  return state?.revision === revision ? state : { loading: true, data: state?.data };
}

function SettingsWorkspace({ account }) {
  const [params, setParams] = useSearchParams();
  const tab = tabs.find(item => item.id === params.get('tab')) || tabs[0];
  const Page = tab.page;
  const [refresh, setRefresh] = useState(0);
  const revision = tab.id + '-' + refresh;
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => setRefresh(value => value + 1), []);
  const general = tab.id === 'settings', mqtt = tab.id === 'mqtt';
  const settings = useResource(!mqtt && api.listSettings, revision);
  const rooms = useResource(general && api.listRooms, revision);
  const floors = useResource(general && api.listFloors, revision);
  const status = useResource((general || mqtt) && api.mqttStatus, revision);
  const robots = useResource(mqtt && api.listRobots, revision);
  const policies = useResource(tab.id === 'retention' && api.retentionPolicies, revision);
  const loading = [settings, rooms, floors, status, robots, policies].some(item => item.loading);

  useEffect(() => {
    if (!general) return;
    window.addEventListener('mediassist-facility-updated', reload);
    return () => window.removeEventListener('mediassist-facility-updated', reload);
  }, [general, reload]);

  function switchTab(id) {
    if (busy || tab.id === id) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('tab', id);
      return next;
    }, { replace: true });
  }

  return <section className="sys-page" aria-label="Cài đặt hệ thống">
    <header className="sys-heading">
      <div><h1>Cài đặt hệ thống</h1><p>Quản lý kết nối robot, tiếp nhận SOS và dữ liệu vận hành.</p></div>
      <div className="sys-actions">
        <button type="button" className="sys-button sys-refresh" disabled={loading || busy} onClick={reload} aria-label="Tải lại" title="Tải lại">
          <RefreshCw className={loading ? 'sys-spinning' : ''} /><span>Tải lại</span>
        </button>
        <AdminNotificationLink />
        <Link to="/admin/my-account" className="sys-account" aria-label="Tài khoản quản trị viên"
          title={account.fullName || account.username || 'Quản trị viên'}>QT</Link>
      </div>
    </header>
    <nav className="sys-tabs" aria-label="Danh mục chức năng">
      {tabs.map(({ id, title, icon: Icon }) => <button type="button" key={id} onClick={() => switchTab(id)}
        aria-current={id === tab.id ? 'page' : undefined} disabled={busy}>
        <Icon />{title}
      </button>)}
    </nav>
    <div className="sys-panel-heading sys-sr-only">
      <h2>{tab.title}</h2>
      {loading && <span role="status">Đang tải cấu hình…</span>}
    </div>
    <Page {...{ settings, rooms, floors, status, robots, policies, busy, setBusy, reload, revision }} />
  </section>;
}
