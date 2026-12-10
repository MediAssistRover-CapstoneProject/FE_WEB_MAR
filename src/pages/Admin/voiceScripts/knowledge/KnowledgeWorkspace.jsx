import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from '../../../../shared/notifications/toast.js';
import { documentPending } from '../../../../features/knowledge/knowledgeDocuments.js';
import { getSession } from '../../../../shared/session/session.js';
import { knowledgeError } from '../../../../features/knowledge/knowledgeErrors.js';
import KnowledgeLibrary from './KnowledgeLibrary.jsx';
import KnowledgeDocumentDetail from './KnowledgeDocumentDetail.jsx';
import './knowledgeWorkspace.css';

export default function KnowledgeWorkspace() {
  const session = getSession();
  if (session?.account?.role !== 'ADMIN' || session.mode === 'demo') {
    return <p role="alert" className="be-error">Chức năng này yêu cầu tài khoản ADMIN đang đăng nhập.</p>;
  }
  return <div className="ai-workspace">
    <header className="ai-heading"><h2>Nguồn trả lời của AI</h2>
      <Link to="/admin/voice-scripts?tab=robot-voice" className="ai-link">Nghe thử giọng robot →</Link></header>
    <KnowledgeEditor />
  </div>;
}

function KnowledgeEditor() {
  const [target, setTarget] = useState(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const active = useRef(null);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  function open(doc, view = 'status', chunkId = null) {
    setTarget({ id: doc.id, filename: doc.filename, view, chunkId });
  }
  function back() {
    setTarget(null);
  }
  async function mutate(request, successMessage, onSuccess) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    const timer = setTimeout(() => controller.abort(), 95000);
    try {
      const result = await request(controller.signal);
      controller.signal.throwIfAborted();
      onSuccess(result);
      setRevision(value => value + 1);
      if (documentPending(result)) toast.info(successMessage, 'Theo dõi trạng thái xử lý trong chi tiết tài liệu.');
      else toast.success(successMessage);
    } catch (cause) {
      if (active.current === controller) {
        if (controller.signal.aborted) toast.warning('Yêu cầu đã hết thời gian chờ.', 'Làm mới để kiểm tra kết quả.');
        else toast.error('Không cập nhật được dữ liệu AI.', knowledgeError(cause));
      }
    } finally {
      clearTimeout(timer);
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }
  return <>
    <KnowledgeLibrary visible={!target} revision={revision} busy={busy} mutate={mutate} onOpen={open} />
    {target && <KnowledgeDocumentDetail key={target.id} target={target} revision={revision} busy={busy}
      mutate={mutate} onOpen={open} onBack={back} />}
  </>;
}
