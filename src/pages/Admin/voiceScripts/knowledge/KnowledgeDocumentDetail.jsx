import { useKnowledgeQuery } from '../../../../features/knowledge/useKnowledgeQuery.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { confirmAction } from '../../../../shared/ui/appDialog.js';
import { documentPending, documentStatuses, knowledgeApi } from '../../../../features/knowledge/knowledgeDocuments.js';
import { FileForm, Pagination, QueryFeedback } from './KnowledgeControls.jsx';

function ContentEditor({ edit, busy, error, onSave, onClose }) {
  const dialog = useRef(null);
  const [content, setContent] = useState(edit.content);
  const dirty = content !== edit.content;
  const isChunk = !!edit.chunkId;
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (!dirty && !busy) return;
    const guard = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [dirty, busy]);
  return <dialog ref={dialog} className="be-dialog ai-editor" aria-labelledby="ai-edit-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={event => { event.preventDefault(); onSave(content); }}>
      <h3 id="ai-edit-title">{isChunk ? `Sửa đoạn ${edit.ordinal + 1}` : 'Sửa văn bản OCR'}</h3>
      <p>{isChunk ? 'Thay đổi này tạo một phiên bản mới của tài liệu.' : 'Khi lưu, hệ thống sẽ lập chỉ mục lại toàn bộ văn bản để robot dùng phiên bản mới.'}</p>
      <label>{isChunk ? 'Nội dung đoạn' : 'Nội dung OCR'}<textarea autoFocus rows={14} disabled={busy}
        maxLength={isChunk ? 20000 : 3000000} value={content} onChange={event => setContent(event.target.value)} /></label>
      {error && <p role="alert" className="be-error">{error}</p>}
      <footer className="be-actions">
        <button type="button" disabled={busy} onClick={onClose}>Hủy chỉnh sửa</button>
        <button className="primary" type="submit" disabled={busy || !dirty || !content.trim()}>
          {busy ? 'Đang lưu…' : isChunk ? 'Lưu đoạn' : 'Lưu văn bản OCR'}
        </button>
      </footer>
    </form>
  </dialog>;
}

function ExtractedText({ doc, revision, onEdit, busy }) {
  const load = useCallback(signal => knowledgeApi.extractedText(doc.id, signal), [doc.id, doc.status]);
  const query = useKnowledgeQuery(load, revision);
  return <section aria-label="Văn bản OCR">
    <QueryFeedback query={query} />
    {query.data != null && <>
      <pre className="ai-document-text">{query.data}</pre>
      {doc.status === 'COMPLETED' && <button disabled={busy} onClick={() => onEdit({ content: query.data })}>Sửa văn bản OCR</button>}
    </>}
  </section>;
}

function DocumentChunks({ doc, revision, initialChunkId, busy, mutate, onEdit }) {
  const [term, setTerm] = useState('');
  const [input, setInput] = useState('');
  const [focusId, setFocusId] = useState(initialChunkId);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const requestedPage = term ? page : 0;
  const requestedSize = term ? size : 0;
  const load = useMemo(() => {
    if (term) return signal => knowledgeApi.searchChunks(term, { page: requestedPage, size: requestedSize, documentId: doc.id }, signal);
    return async signal => {
      const content = await knowledgeApi.chunks(doc.id, signal);
      if (!Array.isArray(content)) throw new Error('Không đọc được các đoạn của tài liệu.');
      return { content, totalElements: content.length };
    };
  }, [doc.id, doc.status, term, requestedPage, requestedSize]);
  const query = useKnowledgeQuery(load, revision);
  const data = query.data;
  const rows = focusId ? data?.content.filter(chunk => chunk.id === focusId)
    : term ? data?.content : data?.content.slice(page * size, (page + 1) * size);
  function search(value) {
    setPage(0); setFocusId(null); setTerm(value.trim()); setInput(value);
  }
  async function remove(chunk) {
    if (await confirmAction(`Xóa đoạn ${chunk.ordinal + 1} khỏi “${doc.filename}”?`)) {
      mutate(signal => knowledgeApi.deleteChunk(doc.id, chunk.id, signal), 'Đã xóa đoạn.', () => setFocusId(null));
    }
  }
  return <section aria-label="Các đoạn của tài liệu">
    <form className="ai-search-form" onSubmit={event => { event.preventDefault(); search(input); }}>
      <label>Tìm đoạn trong tài liệu này<input type="search" maxLength={200} value={input}
        placeholder="Nhập từ 2 ký tự" onChange={event => setInput(event.target.value)} /></label>
      <button type="submit" disabled={busy || input.trim().length < 2}>Tìm đoạn</button>
      {(term || focusId) && <button type="button" disabled={busy} onClick={() => search('')}>Xem tất cả các đoạn</button>}
    </form>
    <QueryFeedback query={query} />
    {data && <>
      {!focusId && <p>{data.totalElements} đoạn{term && ` khớp với “${term}”`}</p>}
      {!rows.length && <p>{focusId ? 'Đoạn này không còn trong tài liệu.' : term ? 'Không tìm thấy đoạn phù hợp.' : 'Tài liệu chưa có đoạn nào.'}</p>}
      <ul className="ai-hits">{rows.map(chunk => <li key={chunk.id}>
        <div className="ai-heading"><strong>Đoạn {chunk.ordinal + 1}</strong>
          <span>{chunk.active === false ? 'Đã ngừng sử dụng' : documentStatuses[chunk.status] || chunk.status}</span></div>
        <pre className="ai-document-text">{chunk.content}</pre>
        {chunk.errorCode && <p className="be-error">{chunk.errorCode}</p>}
        {doc.status === 'COMPLETED' && <div className="be-actions">
          {chunk.status === 'COMPLETED' && chunk.active && <button disabled={busy}
            onClick={() => onEdit({ chunkId: chunk.id, ordinal: chunk.ordinal, content: chunk.content })}>Sửa đoạn</button>}
          <button className="danger" disabled={busy} onClick={() => remove(chunk)}>Xóa đoạn</button>
        </div>}
      </li>)}</ul>
      {!focusId && <Pagination page={page} size={size} total={data.totalElements} onPage={setPage} onSize={value => { setSize(value); setPage(0); }} />}
    </>}
  </section>;
}

const views = { status: 'Trạng thái', ocr: 'Văn bản OCR', chunks: 'Các đoạn (chunk)' };

export default function KnowledgeDocumentDetail({ target, revision, busy, error, clearFeedback, mutate, onOpen, onBack }) {
  const [view, setView] = useState(target.view);
  const [edit, setEdit] = useState(null);
  const [replacing, setReplacing] = useState(false);
  const load = useCallback(signal => knowledgeApi.get(target.id, signal), [target.id]);
  const query = useKnowledgeQuery(load, 0, documentPending);
  const doc = query.data;
  function followRevision(next) {
    setEdit(null); setReplacing(false); setView('status');
    if (next.id === target.id) query.reload();
    onOpen(next);
  }
  function save(content) {
    if (edit.chunkId) {
      mutate(signal => knowledgeApi.updateChunk(doc.id, edit.chunkId, content, signal), 'Đã gửi phiên bản có đoạn chỉnh sửa.', followRevision);
    } else {
      mutate(signal => knowledgeApi.updateText(doc.id, content, signal), 'Đã gửi văn bản OCR để lập chỉ mục lại.', followRevision);
    }
  }
  async function remove() {
    if (await confirmAction(`Xóa tài liệu “${doc.filename}” và toàn bộ các đoạn của tài liệu này?`)) {
      mutate(signal => knowledgeApi.deleteDocument(doc.id, signal), 'Đã xóa tài liệu và các đoạn.', onBack);
    }
  }
  function openEditor(value) {
    clearFeedback();
    setEdit(value);
  }
  return <section className="be-card ai-detail" aria-labelledby="ai-document-title">
    <header className="ai-heading"><h3 id="ai-document-title">{doc?.filename || target.filename}</h3>
      <button disabled={busy} onClick={onBack}>Về kho dữ liệu AI</button></header>
    <QueryFeedback query={query} />
    {doc && <>
      <p>Trạng thái xử lý · <strong>{documentStatuses[doc.status] || doc.status}</strong></p>
      {doc.errorCode && <p className="be-error">{doc.errorCode}</p>}
      <nav className="be-actions" aria-label="Chi tiết tài liệu">{Object.entries(views).map(([id, label]) =>
        <button key={id} disabled={busy} aria-pressed={view === id} onClick={() => setView(id)}>{label}</button>)}</nav>
      {view === 'status' && <>
        <dl className="be-details">
          <div><dt>Mã tài liệu</dt><dd>{doc.id}</dd></div>
          <div><dt>Dung lượng</dt><dd>{(doc.sizeBytes / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} KB</dd></div>
          {doc.updatedAt && <div><dt>Cập nhật</dt><dd>{new Date(doc.updatedAt).toLocaleString('vi-VN')}</dd></div>}
        </dl>
        <div className="be-actions">
          <button disabled={busy} onClick={query.reload}>Làm mới trạng thái</button>
          {doc.status === 'FAILED' && <button disabled={busy}
            onClick={() => mutate(signal => knowledgeApi.retry(doc.id, signal), 'Đã yêu cầu xử lý lại tài liệu.', followRevision)}>Chạy lại xử lý</button>}
          {doc.status === 'COMPLETED' && !replacing && <button disabled={busy} onClick={() => setReplacing(true)}>Thay tệp nguồn</button>}
          <button className="danger" disabled={busy} onClick={remove}>Xóa tài liệu</button>
        </div>
        {replacing && doc.status === 'COMPLETED' && <FileForm replace busy={busy} onCancel={() => setReplacing(false)}
          onSubmit={file => mutate(signal => knowledgeApi.replace(doc.id, file, signal), 'Đã nhận tệp nguồn thay thế.', followRevision)} />}
      </>}
      {view === 'ocr' && <ExtractedText doc={doc} revision={revision} busy={busy} onEdit={openEditor} />}
      {view === 'chunks' && <DocumentChunks doc={doc} revision={revision} initialChunkId={target.chunkId} busy={busy} mutate={mutate} onEdit={openEditor} />}
      {edit && <ContentEditor edit={edit} busy={busy} error={error} onSave={save} onClose={() => { setEdit(null); clearFeedback(); }} />}
    </>}
  </section>;
}
