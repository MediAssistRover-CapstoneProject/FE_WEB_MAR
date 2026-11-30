import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSession } from '../../features/auth/session.js';
import RobotSpeechPanel from '../../features/voice/RobotSpeechPanel.jsx';
import { knowledgeError } from './knowledge/KnowledgeControls.jsx';
import KnowledgeLibrary from './knowledge/KnowledgeLibrary.jsx';
import KnowledgeDocumentDetail from './knowledge/KnowledgeDocumentDetail.jsx';
import './aiWorkspace.css';

export function AiAdminPanel({ section }) {
  const session = getSession();
  if (session?.account?.role !== 'ADMIN' || session.mode === 'demo') {
    return <p role="alert" className="be-error">Chức năng này yêu cầu tài khoản ADMIN đang đăng nhập.</p>;
  }
  const voice = section === 'ai-voice';
  return <div className="ai-workspace">
    <header className="ai-heading"><h2>{voice ? 'Cấu hình giọng AI' : 'Nguồn trả lời của AI'}</h2>
      <Link to="/admin/voice-scripts?tab=robot-voice" className="ai-link">Nghe thử giọng robot →</Link></header>
    {voice ? <RobotSpeechPanel /> : <KnowledgeEditor />}
  </div>;
}

function KnowledgeEditor() {
  const [target, setTarget] = useState(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const active = useRef(null);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  function clearFeedback() { setError(''); setMessage(''); }
  function open(doc, view = 'status', chunkId = null) {
    clearFeedback();
    setTarget({ id: doc.id, filename: doc.filename, view, chunkId });
  }
  function back() {
    clearFeedback();
    setTarget(null);
  }
  async function mutate(request, successMessage, onSuccess) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    clearFeedback();
    const timer = setTimeout(() => controller.abort(), 95000);
    try {
      const result = await request(controller.signal);
      controller.signal.throwIfAborted();
      onSuccess(result);
      setRevision(value => value + 1);
      setMessage(successMessage);
    } catch (cause) {
      if (active.current === controller) setError(controller.signal.aborted
        ? 'Yêu cầu đã hết thời gian chờ. Hãy làm mới để kiểm tra kết quả.' : knowledgeError(cause));
    } finally {
      clearTimeout(timer);
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }
  return <>
    {message && <p role="status" className="be-success">{message}</p>}
    {error && <p role="alert" className="be-error">{error}</p>}
    <KnowledgeLibrary visible={!target} revision={revision} busy={busy} mutate={mutate} onOpen={open} />
    {target && <KnowledgeDocumentDetail key={target.id} target={target} revision={revision} busy={busy}
      error={error} clearFeedback={clearFeedback} mutate={mutate} onOpen={open} onBack={back} />}
  </>;
}
