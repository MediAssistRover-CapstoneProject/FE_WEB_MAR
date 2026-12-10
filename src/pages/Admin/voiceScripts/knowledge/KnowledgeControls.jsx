import { useEffect, useState } from 'react';
import { documentFileError, documentFileTypes } from '../../../../features/knowledge/knowledgeDocuments.js';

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
  const [error, setError] = useState('');
  function submit(event) {
    event.preventDefault();
    const error = documentFileError(file);
    setError(error);
    if (!error) onSubmit(file);
  }
  return <form className="ai-file-form" onSubmit={submit}>
    <fieldset disabled={busy} className="ai-form">
      <label>{replace ? 'Tệp nguồn mới' : 'Tài liệu'}<input required type="file" accept={documentFileTypes}
        onChange={event => { setFile(event.target.files[0] || null); setError(''); }} /></label>
      <p className="ai-note">PDF, DOCX, DOC, TXT hoặc MD · tối đa 20 MB. Tệp TXT và MD dùng UTF-8.</p>
      {replace && <p className="ai-note">Robot tiếp tục dùng phiên bản hiện tại cho đến khi tệp mới được xử lý xong.</p>}
      {error && <p role="alert" className="be-error">{error}</p>}
      <div className="be-actions">
        <button className="primary" type="submit" disabled={!file}>{busy ? 'Đang gửi tệp…' : replace ? 'Thay tệp nguồn' : 'Tải tài liệu lên AI'}</button>
        <button type="button" onClick={onCancel}>Hủy</button>
      </div>
    </fieldset>
  </form>;
}
