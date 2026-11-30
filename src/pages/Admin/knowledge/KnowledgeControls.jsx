import { useEffect, useState } from 'react';
import { documentFileTypes } from '../../../features/api/knowledgeDocuments.js';

const errorMessages = {
  'Knowledge document not found': 'Tài liệu này không còn trong kho dữ liệu AI.',
  'Knowledge chunk not found': 'Đoạn này không còn trong tài liệu.',
  KNOWLEDGE_EXTRACTION_NOT_READY: 'Văn bản trích xuất chưa sẵn sàng.',
  KNOWLEDGE_REPLACEMENT_PENDING: 'Một phiên bản mới của tài liệu đang được xử lý.',
  KNOWLEDGE_ORIGINAL_FILE_MISSING: 'Máy chủ không còn tệp nguồn để tạo phiên bản mới.',
  KNOWLEDGE_TEXT_UPDATE_REQUIRES_READY_INDEXED_DOCUMENT: 'Chỉ có thể sửa văn bản của tài liệu đã lập chỉ mục và đang hoạt động.',
  KNOWLEDGE_CHUNK_UPDATE_REQUIRES_READY_V3_DOCUMENT: 'Phiên bản tài liệu này chưa hỗ trợ sửa riêng từng đoạn.',
  KNOWLEDGE_DELETE_IN_PROGRESS: 'Tài liệu đang được xử lý. Hãy thử xóa lại sau.',
  KNOWLEDGE_UPLOAD_OUTCOME_UNKNOWN: 'Cần kiểm tra kết quả tải tệp trên máy chủ trước khi xóa.',
};

export function knowledgeError(error) {
  const missingEndpoint = error.status === 405 || (error.status === 404 && error.message === 'API endpoint not found');
  if (missingEndpoint && /\/chunks(?:\/|$)/.test(error.body?.path || '')) {
    return 'Máy chủ này chưa hỗ trợ thao tác trên từng đoạn. Bạn có thể dùng văn bản OCR của tài liệu.';
  }
  return errorMessages[error.message] || error.message || 'Không thực hiện được yêu cầu.';
}

// A change of document, search or page invalidates both the read and its polling timer.
export function useKnowledgeQuery(load, revision, pollWhile) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    let timer;
    let lastData = null;
    async function read() {
      try {
        const data = await load(controller.signal);
        if (controller.signal.aborted) return;
        lastData = data;
        setResult({ load, revision, attempt, data, error: '' });
      } catch (error) {
        if (controller.signal.aborted) return;
        setResult({ load, revision, attempt, data: lastData, error: knowledgeError(error) });
      }
      if (lastData && pollWhile?.(lastData)) timer = setTimeout(read, 3000);
    }
    read();
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load, revision, attempt, pollWhile]);

  const current = result?.load === load && result.revision === revision && result.attempt === attempt ? result : null;
  return { data: current?.data, error: current?.error, loading: !!load && !current, reload: () => setAttempt(n => n + 1) };
}

export function QueryFeedback({ query, children }) {
  if (query.loading) return <p role="status">Đang tải…</p>;
  if (query.error) return <div className="be-error" role="alert">{query.error} {children} <button onClick={query.reload}>Tải lại</button></div>;
  return null;
}

export function Pagination({ page, size, total, onPage, onSize }) {
  const pages = Math.max(1, Math.ceil(total / size));
  useEffect(() => {
    if (page >= pages) onPage(pages - 1);
  }, [page, pages, onPage]);
  return <nav className="ai-pagination" aria-label="Phân trang">
    <label>Số dòng mỗi trang <select value={size} onChange={event => onSize(Number(event.target.value))}>
      {[10, 20, 50].map(value => <option key={value}>{value}</option>)}
    </select></label>
    <button disabled={page === 0} onClick={() => onPage(page - 1)}>Trang trước</button>
    <span>Trang {Math.min(page + 1, pages)} / {pages}</span>
    <button disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>Trang sau</button>
  </nav>;
}

export function FileForm({ replace = false, busy, onSubmit, onCancel }) {
  const [file, setFile] = useState(null);
  return <form className="ai-file-form" onSubmit={event => { event.preventDefault(); onSubmit(file); }}>
    <fieldset disabled={busy} className="ai-form">
      <label>{replace ? 'Tệp nguồn mới' : 'Tài liệu'}<input required type="file" accept={documentFileTypes}
        onChange={event => setFile(event.target.files[0] || null)} /></label>
      <p className="ai-note">PDF, DOCX, DOC, TXT hoặc MD · tối đa 20 MB. Tệp TXT và MD dùng UTF-8.</p>
      {replace && <p className="ai-note">Robot tiếp tục dùng phiên bản hiện tại cho đến khi tệp mới được xử lý xong.</p>}
      <div className="be-actions">
        <button className="primary" type="submit" disabled={!file}>{busy ? 'Đang gửi tệp…' : replace ? 'Thay tệp nguồn' : 'Tải tài liệu lên AI'}</button>
        <button type="button" onClick={onCancel}>Hủy</button>
      </div>
    </fieldset>
  </form>;
}
