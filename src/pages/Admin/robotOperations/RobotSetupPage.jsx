import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight, Bot, Check, ChevronDown, Circle, CircleCheck, CloudCheck, CloudOff, Copy,
  Info, ListChecks, LocateFixed, MapPin, Play, Radar, Radio, RefreshCw, RotateCcw, Timer, WifiOff,
} from 'lucide-react';
import AdminNotificationLink from '../../../app/layouts/AdminNotificationLink.jsx';
import robotImage from '../../../shared/assets/mentorpi-m1.png';
import { getSession } from '../../../shared/session/session.js';
import { toast } from '../../../shared/notifications/toast.js';
import { isOperator } from '../../../features/robotOperations/model.js';
import { useRobotSetup } from '../../../features/robotOperations/useRobotSetup.js';
import { needsLocationHelp, setupConnection, setupLivePose, setupLocationDetail, setupNextExpiry, setupReadiness, setupPiCommand, setupSeed, setupWriteBlock } from '../../../features/robotOperations/robotSetup.js';
import RobotSetupMap from './RobotSetupMap.jsx';
import './robotSetup.css';

const number = value => Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
const noLivePose = () => false;
const expires = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }) : 'Chưa có phiên';

function useSetupClock(live) {
  const [, tick] = useState(0), now = Date.now();
  useEffect(() => {
    const expiry = setupNextExpiry(live, now);
    if (expiry === null) return;
    const timer = setTimeout(() => tick(value => value + 1), Math.max(1, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [live, now]);
  return now;
}

function SetupHeader({ onRefresh, disabled }) {
  return <header className="rsu-heading">
    <div>
      <h2>Thiết lập vận hành</h2>
      <p>Mở phiên dẫn đường và theo dõi robot tự định vị trên bản đồ.</p>
    </div>
    <div className="rsu-actions">
      <Link className="rsu-button" to="/admin/robots" aria-label="Trạng thái robot" title="Trạng thái robot">
        <Bot aria-hidden="true" /><span>Trạng thái robot</span><ArrowUpRight aria-hidden="true" />
      </Link>
      {onRefresh && <button type="button" className="rsu-icon-button" aria-label="Cập nhật trạng thái thiết lập"
        title="Cập nhật trạng thái thiết lập" disabled={disabled} onClick={onRefresh}><RefreshCw /></button>}
      <AdminNotificationLink />
    </div>
  </header>;
}

function RobotOverview({ setup, state, connection, battery, locked }) {
  const { catalog, robotId, loading, chooseRobot } = setup;
  const Cloud = state.fresh ? CloudCheck : CloudOff;
  const Signal = state.connected ? Radio : WifiOff;
  return <section className="rsu-card rsu-selection" aria-label="Robot và bản đồ vận hành">
    <div className="rsu-identity">
      <div className="rsu-portrait"><img src={robotImage} alt="" /></div>
      <label className="rsu-field">Robot vận hành
        <span className="rsu-select">
          <select aria-label="Robot cần thiết lập" value={robotId} disabled={locked || loading} onChange={event => chooseRobot(event.target.value)}>
            <option value="">Chọn robot</option>
            {catalog.robots.map(value => <option key={value.robotId} value={value.robotId}>{value.robotName || value.robotCode || value.robotId}</option>)}
          </select>
          <ChevronDown aria-hidden="true" />
        </span>
      </label>
    </div>
    <div className={`rsu-state ${state.ready ? 'is-ready' : ''}`} role="status">
      <span>Trạng thái vận hành</span>
      <strong><i aria-hidden="true" />{state.title}</strong>
    </div>
    <div className="rsu-power">
      <span>Mức pin</span>
      <strong><i className="rsu-battery" aria-hidden="true"><i style={{ width: `${battery ?? 0}%` }} /></i>{battery != null ? `${battery}%` : '—'}</strong>
    </div>
    <div className="rsu-sync" aria-label="Kết nối và đồng bộ">
      <p data-setup-transport className={state.fresh ? 'is-online' : ''}><Cloud aria-hidden="true" />{connection.web}</p>
      <p data-setup-robot className={state.connected ? 'is-online' : ''} title={connection.detail}><Signal aria-hidden="true" />{connection.robot}</p>
    </div>
  </section>;
}

function SetupStep({ index, state, children }) {
  const complete = state.ready || index < state.step;
  const current = !complete && index === state.step;
  return <li className={`rsu-step-card ${complete ? 'is-complete' : current ? 'is-current' : ''}`} aria-current={current ? 'step' : undefined}>
    <span className="rsu-step-number" aria-label={complete ? `Bước ${index + 1} đã xong` : undefined}>
      {complete ? <Check aria-hidden="true" /> : index + 1}
    </span>
    <div className="rsu-step-content">{children}</div>
  </li>;
}

function DurationField({ duration, onChange, disabled, label }) {
  return <label className="rsu-field">{label}
    <span className="rsu-select">
      <Timer aria-hidden="true" />
      <select aria-label={label} value={duration} disabled={disabled} onChange={event => onChange(Number(event.target.value))}>
        <option value={7200}>2 giờ</option>
        <option value={14400}>4 giờ</option>
        <option value={28800}>8 giờ</option>
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  </label>;
}

function LocationStatus({ state, session }) {
  if (state.open && !state.matches) return null;
  const waiting = state.matches && needsLocationHelp(session);
  const mode = !state.open || session?.initialization?.mode === 'GLOBAL' ? 'Định vị tự động' : 'Định vị robot';
  const stats = state.matches && state.connected && session.state === 'LOCALIZING' ? session.localization : null;
  const metrics = [
    Number.isFinite(stats?.scan_match) && `Khớp LiDAR ${number(stats.scan_match * 100)}%`,
    Number.isFinite(stats?.xy_std_m) && `Độ lệch ${number(stats.xy_std_m * 100)} cm`,
    Number.isFinite(stats?.verification_sec) && `Xác minh ${number(stats.verification_sec)} giây`,
  ].filter(Boolean);
  return <div className={`rsu-location${state.localized ? ' is-verified' : waiting ? ' is-waiting' : ''}`} data-setup-localization>
    {state.localized ? <CircleCheck aria-hidden="true" /> : <Radar aria-hidden="true" />}
    <div>
      <strong>{mode}</strong>
      <p>{!state.open ? 'Khi Pi kết nối, robot sẽ tự tìm vị trí. Giữ robot đứng yên trong lúc định vị.'
        : !state.fresh ? 'Đang cập nhật trạng thái phiên…' : setupLocationDetail(session, state.connected, state.localized)}</p>
      {metrics.length > 0 && <small>{metrics.join(' · ')}</small>}
    </div>
  </div>;
}

function ReadinessChecks({ state, profileError, expanded }) {
  const count = state.checks.filter(check => check.ok).length;
  return <details className="rsu-readiness" open={!expanded || state.step === 2 || undefined}>
    <summary>Kiểm tra sẵn sàng <span>{count}/{state.checks.length}</span><ChevronDown aria-hidden="true" /></summary>
    <ul className="rsu-checks">{state.checks.map(check => <li key={check.label} className={check.ok ? 'is-ok' : ''}>
      {check.ok ? <CircleCheck aria-hidden="true" /> : <Circle aria-hidden="true" />}
      <div><strong>{check.label}</strong><small>{check.detail}</small></div>
    </li>)}</ul>
    {profileError && <p className="rsu-hint">Chưa đọc được xác nhận cấu hình. Trang đang kiểm tra lại.</p>}
  </details>;
}

export default function RobotSetupPage() {
  if (!isOperator(getSession())) return <section className="rsu-page"><SetupHeader /><p className="rsu-message rsu-warning" role="alert">Chỉ quản trị viên đăng nhập thật được thiết lập vận hành robot.</p></section>;
  return <RobotSetupWorkspace />;
}

function RobotSetupWorkspace() {
  const [params, setParams] = useSearchParams();
  const setup = useRobotSetup(params.get('robotId') || '');
  const { catalog, robotId, mapId, live, asset, busy, pending } = setup;
  const now = useSetupClock(live);
  const [seed, setSeed] = useState(null), [endpointId, setEndpointId] = useState(''), [confirmed, setConfirmed] = useState(false);
  const [choosing, setChoosing] = useState(false), [duration, setDuration] = useState(7200), [editing, setEditing] = useState(false), [localError, setLocalError] = useState('');
  const [manual, setManual] = useState(false);
  const [compactContext, setCompactContext] = useState('');
  const map = catalog.maps.find(value => value.mapId === mapId), robot = catalog.robots.find(value => value.robotId === robotId);
  const snapshot = live.snapshot?.robot?.robotId === robotId ? live.snapshot : null, session = snapshot?.navigationSession;
  const currentAsset = asset?.mapId === mapId ? asset : null;
  const hasLivePose = useSyncExternalStore(setup.poseFeed.subscribe, useCallback(() => !!setupLivePose(setup.poseFeed.getSnapshot(), snapshot, currentAsset), [setup.poseFeed, snapshot, currentAsset]), noLivePose);
  const state = setupReadiness({ ...live, snapshot, livePose: hasLivePose ? setup.poseFeed.getSnapshot() : null, asset: currentAsset, map, now, pending });
  const connection = setupConnection(state, snapshot);
  const block = setupWriteBlock(snapshot, live.receivedAt, now), locked = !!busy || !!pending;
  const canInitialize = !locked && !block && state.fresh && state.idle && state.matches;
  const points = useMemo(() => catalog.endpoints.filter(point => point.mapId === mapId && point.active && point.accessible).sort((a, b) => (a.endpointType === 'PARK' ? 0 : 1) - (b.endpointType === 'PARK' ? 0 : 1)), [catalog.endpoints, mapId]);
  const command = state.matches ? setupPiCommand(session) : '';
  const context = JSON.stringify([robotId, mapId, currentAsset?.metadata.asset_hash, session?.sessionId, session?.initialization?.revision]);
  const expanded = compactContext !== context || editing;
  const manualVisible = expanded && state.matches && manual;
  useEffect(() => { if (state.ready) setCompactContext(context); }, [state.ready, context]);
  useEffect(() => {
    setSeed(null); setEndpointId(''); setConfirmed(false); setChoosing(false); setLocalError(''); setEditing(false); setManual(false);
  }, [robotId, mapId, currentAsset?.metadata.asset_hash, session?.sessionId, session?.initialization?.revision]);
  useEffect(() => {
    if (!robotId) return;
    setParams(previous => {
      if (previous.get('robotId') === robotId && (previous.get('mapId') || '') === mapId) return previous;
      const next = new URLSearchParams(previous); next.set('robotId', robotId);
      if (mapId) next.set('mapId', mapId); else next.delete('mapId');
      return next;
    }, { replace: true });
  }, [robotId, mapId, setParams]);
  const choosePoint = useCallback(point => {
    try { const value = setupSeed(point, { mapId, ...currentAsset?.geometry }); setSeed(value); setEndpointId(point.endpointId); setConfirmed(false); setChoosing(false); setLocalError(''); setEditing(true); }
    catch (error) { setLocalError(error.message); }
  }, [mapId, currentAsset?.geometry]);
  const place = useCallback(value => { setSeed(value); setEndpointId(''); setConfirmed(false); setLocalError(''); }, []);
  const reloadMap = useCallback(() => { setConfirmed(false); setSeed(null); setEndpointId(''); setup.reloadAsset(); }, [setup.reloadAsset]);
  const imageError = useCallback(() => setLocalError('Không đọc được ảnh bản đồ. Bấm tải lại bản đồ để thử lại.'), []);
  const copy = async () => {
    try { await navigator.clipboard.writeText(command); toast.success('Đã sao chép lệnh chạy Pi.'); }
    catch { toast.error('Không sao chép được lệnh chạy Pi.', 'Chọn và sao chép lệnh trong khung bên dưới.'); }
  };
  const check = () => setup.refresh().catch(() => {});
  const act = (kind, values) => { setLocalError(''); if (kind === 'seed') { setConfirmed(false); setChoosing(false); } setup.perform(kind, values); };
  const toggleManual = () => {
    setSeed(null); setEndpointId(''); setChoosing(false); setConfirmed(false);
    setLocalError(''); setManual(value => !value);
  };
  const completed = state.ready ? 3 : state.step;
  const mapLabel = map ? `${map.mapName} · v${map.versionNo}` : setup.loading ? 'Đang tải bản đồ…' : 'Chưa có bản đồ đang hoạt động';
  const durationProps = { duration, onChange: setDuration, disabled: locked };
  const cannotOpen = locked || !!block || !state.fresh || !state.loaded || map?.status !== 'ACTIVE' || currentAsset?.metadata.navigation_reload_safe !== true;

  return <section className="rsu-page" aria-label="Thiết lập vận hành robot">
    <SetupHeader onRefresh={check} disabled={!robotId || !!busy} />
    <RobotOverview setup={setup} state={state} connection={connection} locked={locked}
      battery={snapshot?.robot?.batteryPercent ?? robot?.batteryPercent} />

    <div className="rsu-workspace">
      <section className="rsu-card rsu-map-card" aria-label="Vị trí trên bản đồ">
        <RobotSetupMap key={`${mapId}:${currentAsset?.url}`}
          label={mapLabel} asset={currentAsset} presentation={setup.presentation} presentationNotice={setup.presentationNotice}
          endpoints={points} showEndpoints={manualVisible} seed={manualVisible ? seed : null}
          pose={pending ? null : state.pose} snapshot={snapshot} poseFeed={setup.poseFeed} allowLivePose={state.connected && state.matches && !pending}
          choosing={manualVisible && choosing} disabled={!canInitialize || !manualVisible} onPoint={place} onEndpoint={choosePoint}
          onLoaded={setup.markImageLoaded} onImageError={imageError} onReload={reloadMap} reloading={locked} />
      </section>

      <aside className="rsu-card rsu-panel" aria-label="Các bước thiết lập">
        <div className="rsu-panel-heading">
          <h3><ListChecks aria-hidden="true" />Tiến trình thiết lập</h3>
          <span>{completed}/3 bước</span>
        </div>
        <div className="rsu-panel-body">
          {!expanded && <div className={`rsu-ready-banner${state.ready ? '' : ' is-checking'}`} role="status">
            <strong>{state.ready ? 'Robot đã sẵn sàng nhận nhiệm vụ' : 'Đang kiểm tra lại trạng thái robot'}</strong>
            <p>{state.ready ? `Phiên đến ${expires(session?.expiresAt)}` : 'Xem các kiểm tra bên dưới để biết trạng thái kết nối.'}</p>
            <button className="rsu-text-button" onClick={() => setEditing(true)}>Xem thiết lập</button>
          </div>}
          <div className="rsu-feedback" aria-live="polite">
            {!state.connected && !setup.loading && robotId && <p className="rsu-message">
              {connection.detail}
            </p>}
            {setup.loading && <p className="rsu-message" role="status">Đang tải robot và bản đồ…</p>}
            {[setup.catalogError, setup.assetError, live.error, localError].filter(Boolean).map((message, index) => <p key={index} className="rsu-message rsu-error" role="alert">{message}</p>)}
            {!setup.loading && !catalog.robots.length && <p className="rsu-message">Chưa có robot trong hệ thống.</p>}
            {!setup.loading && !map && <p className="rsu-message">Chưa có bản đồ đang hoạt động. <Link to="/admin/map">Mở thư viện bản đồ để kích hoạt bản đồ.</Link></p>}
            {pending && <p className="rsu-message rsu-warning" role="status">Đang đối chiếu yêu cầu trước. Các thao tác thiết lập tạm khóa để tránh gửi lặp. <button className="rsu-text-button" onClick={check} disabled={!!busy}>Kiểm tra lại</button></p>}
            {state.open && !state.matches && currentAsset?.loaded && <div className="rsu-message rsu-warning" role="alert">Robot đang có phiên trên {catalog.maps.find(value => value.mapId === session.mapId)?.mapName || 'bản đồ khác'} hoặc phiên bản dữ liệu đã thay đổi. Đóng phiên hiện tại trước khi mở phiên mới trên bản đồ đang hoạt động.</div>}
          </div>
          <ol className="rsu-steps rsu-controls" aria-label="Tiến trình thiết lập">
            {expanded && <>
              <SetupStep index={0} state={state}>
                <div className="rsu-step-title">
                  <h4>{state.loaded ? 'Bản đồ đang hoạt động' : 'Bản đồ vận hành'}</h4>
                  <Link className="rsu-text-link" aria-label="Mở thư viện bản đồ" to={`/admin/map${mapId ? `?mapId=${encodeURIComponent(mapId)}` : ''}`}>
                    Thư viện<ArrowUpRight aria-hidden="true" />
                  </Link>
                </div>
                {currentAsset?.metadata.navigation_reload_safe === false && <p className="rsu-hint">Bản đồ cần có bản sao tương thích với hệ thống dẫn đường.</p>}
              </SetupStep>

              <SetupStep index={1} state={state}>
                <h4>Phiên dẫn đường</h4>
                {state.open ? <>
                  <p>Phiên mở đến <strong>{expires(session.expiresAt)}</strong>.</p>
                  <LocationStatus state={state} session={session} />
                </> : <>
                  <DurationField {...durationProps} label="Thời gian vận hành" />
                  <LocationStatus state={state} session={session} />
                  <button className="rsu-button rsu-primary" disabled={cannotOpen} onClick={() => act('open', { durationSec: duration })}>
                    <Play aria-hidden="true" />{busy === 'open' ? 'Đang mở phiên…' : 'Mở phiên vận hành'}
                  </button>
                </>}
                {command && <details className="rsu-details" open={session.state === 'WAITING_FOR_PI' || undefined}>
                  <summary>Khởi động dẫn đường trên Pi<ChevronDown aria-hidden="true" /></summary>
                  <p>Dừng <code>robot.zsh run</code> trong container Pi, sau đó chạy lệnh bên dưới.</p>
                  <pre>{command}</pre>
                  <button className="rsu-button" type="button" onClick={copy}><Copy aria-hidden="true" />Sao chép lệnh chạy Pi</button>
                  <p className="rsu-hint">Giữ robot đứng yên để Pi so khớp dữ liệu LiDAR với bản đồ.</p>
                </details>}
              </SetupStep>
            </>}
            <SetupStep index={2} state={state}>
              <ReadinessChecks state={state} profileError={live.profileError} expanded={expanded} />
              {state.ready && <Link className="rsu-button rsu-primary" to="/admin/live-operations">Theo dõi vận hành<ArrowUpRight aria-hidden="true" /></Link>}
            </SetupStep>
          </ol>
          {expanded && state.matches && <div className="rsu-support">
            <div className="rsu-support-actions">
              <button type="button" className="rsu-text-button" disabled={!canInitialize} onClick={() => act('global')}>
                <RefreshCw aria-hidden="true" />{busy === 'global' ? 'Đang gửi yêu cầu…' : 'Tự tìm vị trí'}
              </button>
              <button type="button" className="rsu-text-button" aria-expanded={manualVisible} onClick={toggleManual}>
                Định vị thủ công<ChevronDown aria-hidden="true" />
              </button>
            </div>
            {manualVisible && <div className="rsu-manual">
              <p>Chọn nơi robot đang đứng và hướng robot đang quay.</p>
              <label className="rsu-field">Điểm đỗ / vị trí đã lưu
                <span className="rsu-select">
                  <MapPin aria-hidden="true" />
                  <select aria-label="Điểm khởi tạo đã lưu" value={endpointId} disabled={!canInitialize} onChange={event => {
                    const point = points.find(value => value.endpointId === event.target.value);
                    if (point) choosePoint(point);
                    else { setSeed(null); setEndpointId(''); setConfirmed(false); }
                  }}>
                    <option value="">Chọn vị trí</option>
                    {points.map(point => <option key={point.endpointId} value={point.endpointId}>{point.endpointName}{point.endpointType === 'PARK' ? ' · Điểm đỗ' : ''}</option>)}
                  </select>
                  <ChevronDown aria-hidden="true" />
                </span>
              </label>
              <button className={`rsu-button ${choosing ? 'is-selected' : ''}`} disabled={!canInitialize}
                onClick={() => { setChoosing(value => !value); setConfirmed(false); setEditing(true); }}>
                <LocateFixed aria-hidden="true" />{choosing ? 'Đang chọn trên bản đồ' : 'Đặt vị trí và hướng trên bản đồ'}
              </button>
              {seed && <p className="rsu-seed-summary">X {number(seed.xM)} m · Y {number(seed.yM)} m · Hướng {number(seed.yawRad * 180 / Math.PI)}°</p>}
              <label className="rsu-confirm">
                <input type="checkbox" aria-label="Robot đang đúng vị trí và hướng đã chọn" checked={confirmed} disabled={!canInitialize || !seed} onChange={event => setConfirmed(event.target.checked)} />
                Robot đang đứng đúng vị trí và hướng đã chọn.
              </label>
              <button className="rsu-button rsu-primary" disabled={!canInitialize || !seed || !confirmed} onClick={() => act('seed', { seed, endpointId, confirmed })}>
                <Check aria-hidden="true" />{busy === 'seed' ? 'Đang gửi vị trí…' : 'Xác nhận vị trí robot'}
              </button>
            </div>}
          </div>}
          {block && <div className="rsu-block">
            <Info aria-hidden="true" />
            <div>
              <p>{block}</p>
              {snapshot?.activeJobId && <Link className="rsu-text-link" to="/admin/live-operations">Theo dõi nhiệm vụ đang chạy<ArrowUpRight aria-hidden="true" /></Link>}
            </div>
          </div>}
        </div>
      </aside>
    </div>

    {state.open && <>
      <section className="rsu-card rsu-restart" aria-label="Tạo lại phiên vận hành">
        <div>
          <h3>Khởi động lại phiên vận hành</h3>
          <p>Dừng dịch vụ dẫn đường trên Pi và đảm bảo robot đã dừng, không còn nhiệm vụ. Phiên mới sẽ bật tự định vị và cung cấp lệnh chạy Pi mới.</p>
        </div>
        <div className="rsu-restart-actions">
          <DurationField {...durationProps} label="Thời hạn phiên mới" />
          <button type="button" className="rsu-button" disabled={locked || !!block || !state.fresh || !state.matches} onClick={() => act('restart', { durationSec: duration, expectedSessionId: session.sessionId })}>
            <RotateCcw aria-hidden="true" />{busy === 'close' ? 'Đang đóng phiên cũ…' : busy === 'open' ? 'Đang tạo mã phiên mới…' : 'Dừng phiên và mở phiên mới'}
          </button>
        </div>
      </section>
      <details className="rsu-card rsu-technical">
        <summary>Thông tin phiên và kết thúc vận hành<ChevronDown aria-hidden="true" /></summary>
        <dl>
          <div><dt>Robot</dt><dd>{robotId}</dd></div>
          <div><dt>Phiên vận hành</dt><dd>{session.sessionId}</dd></div>
          <div><dt>Hết hạn</dt><dd>{expires(session.expiresAt)}</dd></div>
          <div><dt>Trạng thái định vị</dt><dd>{session.state}{session.localization?.reason ? ` · ${session.localization.reason}` : ''}</dd></div>
        </dl>
        <button className="rsu-button rsu-danger" disabled={locked || !!block || !state.fresh} onClick={() => act('close')}>{busy === 'close' ? 'Đang đóng phiên…' : 'Đóng phiên vận hành'}</button>
        <p className="rsu-hint">Đóng phiên khi kết thúc sử dụng hoặc trước khi đổi bản đồ. Robot phải hết nhiệm vụ và đã dừng di chuyển.</p>
      </details>
    </>}
  </section>;
}
