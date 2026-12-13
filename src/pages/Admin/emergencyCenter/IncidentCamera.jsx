import { Maximize, Minimize, Video, VideoOff, Mic, MicOff, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../../../shared/api/client.js';
import { getSession } from '../../../shared/session/session.js';
import { IncidentCameraConnection, activeFallReview } from '../../../features/media/incidentCamera.js';
import { canReviewIncident, isFallIncident } from '../../../features/operations/emergencyCenter.js';

function RemoteTrack({ track, audio = false, onFresh }) {
  const ref = useRef(null);
  useEffect(() => {
    const element = ref.current;
    let alive = true, frameHandle, lastFrame = 0, previousTime = -1, fresh = false;
    const updateFresh = value => { if (fresh !== value) { fresh = value; onFresh?.(value); } };
    track.attach(element);
    element.play().catch(() => {});
    const frame = () => {
      if (!alive) return;
      lastFrame = performance.now(); updateFresh(true);
      frameHandle = element.requestVideoFrameCallback(frame);
    };
    if (!audio && element.requestVideoFrameCallback) frameHandle = element.requestVideoFrameCallback(frame);
    const timer = !audio && setInterval(() => {
      if (!element.requestVideoFrameCallback && element.currentTime !== previousTime && element.readyState >= 2) {
        previousTime = element.currentTime; lastFrame = performance.now(); updateFresh(true);
      }
      if (lastFrame && performance.now() - lastFrame > 5000) updateFresh(false);
    }, 1000);
    return () => {
      alive = false; clearInterval(timer);
      if (frameHandle !== undefined) element.cancelVideoFrameCallback?.(frameHandle);
      track.detach(element); element.srcObject = null;
    };
  }, [track, audio, onFresh]);
  return audio ? <audio ref={ref} autoPlay controls aria-label="Âm thanh từ robot" />
    : <video ref={ref} autoPlay playsInline muted aria-label="Camera trực tiếp của sự cố" />;
}

export default function IncidentCamera({ incident, account, robotName, onChange }) {
  const [enabled, setEnabled] = useState(false), [attempt, setAttempt] = useState(0), [media, setMedia] = useState(null);
  const connection = useRef(null), change = useRef(onChange); change.current = onChange;
  const videoFresh = useCallback(value => connection.current?.emit({ videoFresh: value }), []);
  const fall = isFallIncident(incident), allowed = canReviewIncident(incident, account);
  const active = ['OPEN', 'ACKNOWLEDGED', 'IN_PROGRESS'].includes(incident.status);
  useEffect(() => {
    if (!enabled || !allowed || !active) { setMedia(null); change.current(null); return; }
    const request = (path, options = {}) => {
      if (getSession()?.account?.accountId !== account.accountId) return Promise.reject(Error('Tài khoản đăng nhập đã thay đổi.'));
      const timeout = AbortSignal.timeout(15000);
      return apiRequest(path, { ...options, signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout });
    };
    const camera = new IncidentCameraConnection({ incident, account, request, loadSdk: () => import('livekit-client'),
      onChange: value => { setMedia(value); change.current(value); } });
    connection.current = camera; camera.start();
    const stop = () => camera.stop();
    window.addEventListener('pagehide', stop); window.addEventListener('mediassist-session-expired', stop);
    return () => { window.removeEventListener('pagehide', stop); window.removeEventListener('mediassist-session-expired', stop); connection.current = null; change.current(null); camera.stop(); };
  }, [enabled, attempt, incident.incidentId, incident.robotId, account.accountId, allowed, active]);
  const ready = activeFallReview(media, incident, account);
  const live = ready || (!fall && media?.phase === 'live' && media.videoFresh);
  const view = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [expandError, setExpandError] = useState('');
  useEffect(() => {
    const sync = () => setExpanded(!!view.current && document.fullscreenElement === view.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  async function toggleView() {
    setExpandError('');
    try {
      if (document.fullscreenElement === view.current) await document.exitFullscreen();
      else await view.current.requestFullscreen();
    } catch { setExpandError('Không thể đổi chế độ toàn màn hình.'); }
  }
  const canOpen = active && allowed;
  const title = fall ? 'Camera xác minh' : 'Cuộc gọi hỗ trợ SOS';
  return <section className="ec-camera" aria-label={fall ? 'Camera xác minh té ngã' : title}>
    <header>
      <h4><Video size={19}/>{title}</h4>
      <span className={`ec-camera-state ${live ? 'is-live' : ''}`}><i />{live ? 'Trực tiếp' : 'Chưa có hình trực tiếp'}</span>
    </header>
    <div className="ec-camera-view" ref={view}>
      {media?.track ? <>
        <RemoteTrack track={media.track} onFresh={videoFresh} />
        <span className="ec-camera-robot">{robotName}</span>
        {(!media.videoFresh || media.phase !== 'live') && <div className="ec-camera-overlay" role="status">Chưa có khung hình mới.{fall && ' Tạm khóa xác nhận.'}</div>}
      </> : <div className="ec-camera-placeholder">
        <VideoOff size={29} strokeWidth={1.55} aria-hidden="true"/>
        <strong>{!active ? 'Sự cố đã kết thúc' : !allowed ? 'Phiên camera dành cho người có quyền xử lý' : enabled ? media?.message || 'Đang kết nối camera…' : fall ? 'Chưa mở camera xác minh' : 'Kết nối với robot để hỗ trợ người gọi'}</strong>
        <p>{fall ? 'Ảnh và video lúc phát hiện nằm trong phần bằng chứng.' : 'Camera và âm thanh sẽ được kết nối khi bạn mở phiên hỗ trợ.'}</p>
      </div>}
      {(expanded || media?.track && document.fullscreenEnabled) && <button className="ec-camera-expand" onClick={toggleView} aria-label={expanded ? 'Thu nhỏ camera' : 'Phóng to camera'}>
        {expanded ? <Minimize size={19}/> : <Maximize size={19}/>}
      </button>}
    </div>
    {canOpen && <div className="ec-camera-controls">
      {!enabled
        ? <button className="ec-button ec-primary" onClick={() => setEnabled(true)}><Video size={16}/>{fall ? 'Mở camera xác minh' : 'Kết nối hỗ trợ SOS'}</button>
        : <>
          <button className="ec-button" onClick={() => setEnabled(false)}><VideoOff size={16}/>Ngắt camera</button>
          {['error', 'ended'].includes(media?.phase) && <button className="ec-button ec-primary" onClick={() => setAttempt(value => value + 1)}><RefreshCw size={16}/>Kết nối lại</button>}
          {!fall && media?.track && <button className="ec-button" aria-pressed={media?.micEnabled || false} onClick={() => connection.current?.toggleMicrophone()}>
            {media?.micEnabled ? <><MicOff size={16}/>Tắt micro</> : <><Mic size={16}/>Bật micro trao đổi</>}
          </button>}
          {media?.track && (!live || !fall) && <p role="status">{media.message}</p>}
        </>}
    </div>}
    {expandError && <p role="status" className="ec-inline-warning">{expandError}</p>}
    {media?.audioTracks?.map(track => <RemoteTrack key={track.sid} track={track} audio />)}
  </section>;
}
