import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { getSession } from '../../../shared/session/session.js';
import { acquireRobotCamera } from '../../../features/media/robotCameraClient.js';
import { drawRobotAiOverlay } from '../../../features/media/robotAiOverlay.js';
import CameraZones from './CameraZones.jsx';
import './robotCamera.css';

export default function RobotCamera({ robotId, variant = 'monitor', fallback = null, placeholderIcon = null, zoneSource = null, children }) {
  const container = useRef(null), video = useRef(null), canvas = useRef(null), lease = useRef(null);
  const [zoneLayer, setZoneLayer] = useState(null);
  const [paused, setPaused] = useState(false), [playing, setPlaying] = useState(false), [stale, setStale] = useState(false), [playBlocked, setPlayBlocked] = useState(false);
  const [overlayEnabled, setOverlayEnabled] = useState(true);
  const [jointsEnabled, setJointsEnabled] = useState(variant !== 'inline');
  const [overlayStatus, setOverlayStatus] = useState('Chờ camera và kết quả nhận diện mới.');
  const [state, setState] = useState({ robotId, phase: 'connecting', track: null, message: 'Đang kết nối camera robot…' });
  const session = getSession(), account = session?.account;
  const authorized = session?.mode !== 'demo' && !!session?.tokens?.accessToken && !!account?.accountId && ['ADMIN', 'STAFF'].includes(account.role);
  const current = state.robotId === robotId ? state : { phase: 'connecting', track: null, message: 'Đang kết nối camera robot…' };
  useEffect(() => {
    setState({ robotId, phase: 'connecting', track: null, message: 'Đang kết nối camera robot…' });
    if (!robotId || paused || !authorized) return;
    const active = acquireRobotCamera(robotId, { accountId: account.accountId, role: account.role }, value => setState({ ...value, robotId }));
    lease.current = active;
    return () => { active.release(); if (lease.current === active) lease.current = null; };
  }, [robotId, paused, authorized, account?.accountId, account?.role]);
  useEffect(() => {
    const track = current.track, element = video.current;
    setPlaying(false); setStale(false); setPlayBlocked(false);
    if (!track || !element || paused) return;
    let alive = true, frameHandle, lastFrame = 0, previousTime = -1;
    track.attach(element);
    element.play().catch(() => { if (alive) setPlayBlocked(true); });
    const frame = () => {
      if (!alive) return;
      lastFrame = performance.now(); setPlaying(true); setPlayBlocked(false);
      frameHandle = element.requestVideoFrameCallback(frame);
    };
    if (element.requestVideoFrameCallback) frameHandle = element.requestVideoFrameCallback(frame);
    const timer = setInterval(() => {
      if (!element.requestVideoFrameCallback && element.currentTime !== previousTime && element.readyState >= 2) {
        previousTime = element.currentTime; lastFrame = performance.now(); setPlaying(true);
      }
      setStale(lastFrame > 0 && performance.now() - lastFrame > 5000);
    }, 1000);
    return () => {
      alive = false; clearInterval(timer);
      if (frameHandle !== undefined) element.cancelVideoFrameCallback?.(frameHandle);
      track.detach(element); element.srcObject = null;
    };
  }, [current.track, paused]);
  const showFallback = authorized && !paused && !!robotId && !!fallback && ['unavailable', 'error'].includes(current.phase);
  const live = authorized && !paused && playing && !stale && current.phase === 'live';
  const drawOverlay = useEffectEvent(() => {
    if (!canvas.current || !video.current) return;
    setOverlayStatus(drawRobotAiOverlay(canvas.current, video.current, current.overlay, {
      live, enabled: overlayEnabled, jointsEnabled, pixelRatio: window.devicePixelRatio,
    }));
  });
  useEffect(() => {
    drawOverlay();
  }, [current.overlay, live, overlayEnabled, jointsEnabled]);
  useEffect(() => {
    if (!live || !overlayEnabled) return;
    const element = video.current;
    const resize = new ResizeObserver(drawOverlay);
    resize.observe(element);
    element.addEventListener('resize', drawOverlay);
    // Expire the last pose even when the robot stops transmitting metadata.
    const timer = setInterval(drawOverlay, 150);
    return () => {
      clearInterval(timer);
      resize.disconnect();
      element.removeEventListener('resize', drawOverlay);
    };
  }, [live, overlayEnabled]);
  const message = !robotId ? 'Chọn robot để xem camera.' : paused ? 'Đã ngừng xem camera.'
    : !authorized ? 'Đăng nhập tài khoản có quyền để xem camera robot.'
    : stale ? 'Camera chưa có khung hình mới. Đang chờ robot gửi lại.'
    : current.phase === 'live' && !playing ? 'Đang chờ khung hình đầu tiên từ camera…' : current.message;
  const viewport = <div className="rc-video">
    <video ref={video} autoPlay muted playsInline aria-label="Camera trực tiếp của robot" hidden={!current.track || paused || showFallback} />
    {zoneSource && <div ref={setZoneLayer} className="rc-zone-layer" aria-hidden="true" />}
    <canvas ref={canvas} className="rc-ai-overlay" aria-hidden="true" hidden={!live || !overlayEnabled} />
    {showFallback ? <div className="rc-fallback">{fallback}</div> : !live && <div className="rc-placeholder" role="status">
      <span aria-hidden="true">{placeholderIcon || '▣'}</span><p>{message}</p>
      {playBlocked && <button onClick={() => video.current?.play().then(() => setPlayBlocked(false)).catch(() => setPlayBlocked(true))}>Phát camera</button>}
    </div>}
    {live && children}
  </div>;
  if (variant === 'inline') return viewport;
  return <section className={`rc-camera-card ${variant === 'mapping' ? 'ro-card' : 'rm-card'}`} ref={container} aria-label="Camera robot">
    <header className="rc-heading"><h3>Camera robot</h3><span className={live ? 'rc-live' : 'rc-waiting'}>{paused ? 'Đã ngừng xem' : live ? 'Trực tiếp' : showFallback ? 'Ảnh dự phòng' : 'Đang chờ'}</span><button type="button" aria-label="Phóng lớn camera" onClick={() => container.current?.requestFullscreen?.().catch(() => {})}>⛶</button></header>
    {viewport}
    {robotId && authorized && !paused && <div className="rc-ai-controls">
      <div>
        <label><input type="checkbox" checked={overlayEnabled} onChange={event => setOverlayEnabled(event.target.checked)} />Khung nhận diện người</label>
        <label><input type="checkbox" disabled={!overlayEnabled} checked={jointsEnabled}
          onChange={event => setJointsEnabled(event.target.checked)} />Khớp và đường nối</label>
      </div>
      <small>{overlayStatus}</small>
    </div>}
    {robotId && authorized && !paused && zoneSource && zoneLayer &&
      <CameraZones key={robotId} robotId={robotId} source={zoneSource} live={live} video={video} layer={zoneLayer} />}
    <footer><small>{live ? 'Camera từ robot đang chọn' : message}</small><div>{robotId && authorized && <><button type="button" disabled={current.phase === 'connecting' && !paused} onClick={() => { if (paused) setPaused(false); else lease.current?.retry(); }}>{paused ? 'Mở camera' : 'Kết nối lại'}</button>{!paused && <button type="button" onClick={() => setPaused(true)}>Ngừng xem</button>}</>}</div></footer>
  </section>;
}
