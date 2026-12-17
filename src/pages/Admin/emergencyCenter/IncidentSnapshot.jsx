import { useEffect, useRef, useState } from 'react';
import { Clock3, Image as Photo, ImageOff, Maximize, RefreshCw, X, ZoomIn } from 'lucide-react';
import { getIncidentSnapshot, hasIncidentSnapshot } from '../../../features/operations/emergencyApi.js';
import { getSession } from '../../../shared/session/session.js';
import './incidentSnapshot.css';

// One private frame per incident. The list and detail poll independently of the JPEG.
export function useIncidentSnapshot(incident, account) {
  const id = hasIncidentSnapshot(incident, account) ? incident.incidentId : null;
  const [frame, setFrame] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [visible, setVisible] = useState(() => !document.hidden);
  const dialog = useRef(null);
  useEffect(() => {
    if (!id) return;
    const sync = () => {
      const actor = getSession()?.account;
      setVisible(!document.hidden && actor?.role === 'ADMIN' && actor.accountId === account.accountId);
    };
    const hide = () => setVisible(false);
    sync();
    const controller = new AbortController();
    const options = { signal: controller.signal };
    document.addEventListener('visibilitychange', sync, options);
    window.addEventListener('pagehide', hide, options);
    window.addEventListener('pageshow', sync, options);
    window.addEventListener('storage', sync, options);
    window.addEventListener('mediassist-session-expired', hide, options);
    return () => controller.abort();
  }, [id, account.accountId]);

  useEffect(() => {
    setFrame(null);
    if (!id || !visible) return;
    const controller = new AbortController();
    let url;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    const update = value => {
      if (!controller.signal.aborted) setFrame({ ...value, accountId: account.accountId, id });
    };
    getIncidentSnapshot(incident, signal).then(async blob => {
      if (controller.signal.aborted) return;
      if (!blob) return update({ status: 'denied' });
      url = URL.createObjectURL(blob);
      const img = new Image();
      img.src = url;
      await img.decode();
      update({ url, status: 'ready' });
    }).catch(error => {
      const status = error.status === 404 ? 'missing' : [401, 403].includes(error.status) ? 'denied' : 'error';
      update({ status });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, account.accountId, visible, attempt]);

  const current = visible && id && frame?.id === id && frame.accountId === account.accountId ? frame : null;
  return {
    available: !!id, url: current?.url,
    status: !id ? 'missing' : current?.status || 'loading',
    retry: () => setAttempt(n => n + 1), dialog, open: () => dialog.current?.showModal(),
  };
}

const messages = {
  loading: 'Đang tải ảnh…',
  missing: 'Không có ảnh hoặc ảnh đã hết hạn.',
  denied: 'Bạn không có quyền xem ảnh này.',
  error: 'Chưa tải được ảnh lúc phát hiện.',
};

export default function IncidentSnapshot({ snapshot, robotName, occurredAt }) {
  const { url, status, dialog, open, retry } = snapshot;
  const date = new Date(occurredAt);
  const time = occurredAt && Number.isFinite(date.getTime()) && <time dateTime={occurredAt} title={date.toLocaleString('vi-VN')}>
    <Clock3 size={14}/>{date.toLocaleTimeString('vi-VN', { hour12: false })}
  </time>;
  const title = <h4><Photo size={18}/>Ảnh lúc phát hiện</h4>;
  const alt = `Ảnh do ${robotName} ghi nhận lúc phát hiện nghi té ngã`;
  return <section className="ec-snapshot" aria-label="Ảnh lúc phát hiện">
    <header>{title}{time}</header>
    {url ? <>
      <button type="button" className="ec-snapshot-preview" aria-label="Xem ảnh lúc phát hiện" aria-haspopup="dialog" onClick={open}>
        <img src={url} alt={alt}/>
        <span className="ec-camera-robot">{robotName}</span>
        <span className="ec-camera-expand"><Maximize size={19}/></span>
      </button>
      <footer><button type="button" className="ec-button" aria-haspopup="dialog" onClick={open}><ZoomIn size={17}/>Phóng to ảnh</button></footer>
      <dialog className="ec-snapshot-modal" ref={dialog} aria-label="Ảnh lúc phát hiện">
        <header>{title}{time}<button type="button" aria-label="Đóng ảnh phóng to" onClick={() => dialog.current.close()}><X size={20}/></button></header>
        <img src={url} alt={alt}/>
        <p>{robotName}{time && ` · ${date.toLocaleDateString('vi-VN')}`}</p>
      </dialog>
    </> : <>
      <div className="ec-snapshot-empty" role="status">
        {status === 'loading' ? <Photo size={28}/> : <ImageOff size={28}/>}
        <strong>{messages[status]}</strong>
        {status === 'missing' && <span>Máy chủ lưu ảnh tối đa 7 ngày.</span>}
      </div>
      {status === 'error' && <footer><button type="button" className="ec-button" onClick={retry}><RefreshCw size={16}/>Thử lại ảnh</button></footer>}
    </>}
  </section>;
}
