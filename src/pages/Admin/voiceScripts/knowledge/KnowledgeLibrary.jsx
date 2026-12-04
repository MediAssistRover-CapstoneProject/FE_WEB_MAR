import { useKnowledgeQuery } from '../../../../features/knowledge/useKnowledgeQuery.js';
import { useMemo, useState } from 'react';
import { documentPending, documentStatuses, knowledgeApi, loadKnowledgeDocuments } from '../../../../features/knowledge/knowledgeDocuments.js';
import { FileForm, Pagination, QueryFeedback } from './KnowledgeControls.jsx';

const initialFilter = { mode: 'filename', q: '', status: 'all' };
const pendingPage = page => page.pending ?? page.content.some(documentPending);

export default function KnowledgeLibrary({ visible, revision, busy, mutate, onOpen }) {
  const [form, setForm] = useState(initialFilter);
  const [filter, setFilter] = useState(initialFilter);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(20);
  const [adding, setAdding] = useState(false);
  const library = filter.mode === 'filename';
  // The list endpoint has no filename or status filter. Apply those across the catalog.
  const filterCatalog = library && (filter.q !== '' || filter.status !== 'all');
  const requestedPage = filterCatalog ? 0 : page;
  const requestedSize = filterCatalog ? 100 : size;
  const load = useMemo(() => {
    if (!visible) return null;
    if (filterCatalog) return async signal => {
      const docs = await loadKnowledgeDocuments(signal);
      const term = filter.q.toLocaleLowerCase('vi');
      const content = docs.filter(doc => (filter.status === 'all' || doc.status === filter.status)
        && doc.filename.toLocaleLowerCase('vi').includes(term));
      return { content, totalElements: content.length, pending: docs.some(documentPending) };
    };
    if (library) return signal => knowledgeApi.list(requestedPage, requestedSize, signal);
    const search = filter.mode === 'ocr' ? knowledgeApi.searchDocuments : knowledgeApi.searchChunks;
    return signal => search(filter.q, { page: requestedPage, size: requestedSize }, signal);
  }, [visible, filterCatalog, filter, library, requestedPage, requestedSize]);
  const query = useKnowledgeQuery(load, revision, library ? pendingPage : undefined);
  if (!visible) return null;

  const data = query.data;
  const rows = filterCatalog ? data?.content.slice(page * size, (page + 1) * size) : data?.content;
  function apply(next) {
    setForm(next);
    setFilter({ ...next, q: next.q.trim() });
    setPage(0);
  }
  function upload(file) {
    mutate(signal => knowledgeApi.upload(file, signal), 'Máy chủ đã nhận tài liệu.', doc => {
      setAdding(false);
      onOpen(doc);
    });
  }

  return <section className="be-card ai-library" aria-labelledby="ai-library-title">
    <header className="ai-heading"><h3 id="ai-library-title">Kho dữ liệu AI</h3><div className="be-actions">
      <button disabled={busy} onClick={query.reload}>Làm mới</button>
      {!adding && <button className="primary" disabled={busy} onClick={() => setAdding(true)}>+ Thêm dữ liệu cho AI</button>}
    </div></header>
    {adding && <FileForm busy={busy} onSubmit={upload} onCancel={() => setAdding(false)} />}
    <form className="ai-search-form" onSubmit={event => { event.preventDefault(); apply(form); }}>
      <label>Tìm theo<select value={form.mode} onChange={event => setForm({ ...form, mode: event.target.value })}>
        <option value="filename">Tên tệp</option><option value="ocr">Văn bản OCR</option><option value="chunks">Nội dung đoạn</option>
      </select></label>
      <label>{form.mode === 'filename' ? 'Tìm tài liệu' : 'Từ khóa (2–200 ký tự)'}
        <input type="search" value={form.q} required={form.mode !== 'filename'} maxLength={form.mode === 'filename' ? 255 : 200}
          placeholder={form.mode === 'filename' ? 'Tên tệp' : 'Nhập nội dung cần tìm'}
          onChange={event => setForm({ ...form, q: event.target.value })} />
      </label>
      {form.mode === 'filename' && <label>Trạng thái<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}>
        <option value="all">Tất cả</option>
        {Object.entries(documentStatuses).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </select></label>}
      <button type="submit" disabled={busy || (form.mode !== 'filename' && form.q.trim().length < 2)}>Tìm kiếm</button>
      {(filter.q || filter.status !== 'all' || filter.mode !== 'filename') &&
        <button type="button" disabled={busy} onClick={() => apply(initialFilter)}>Xóa bộ lọc</button>}
    </form>
    <QueryFeedback query={query}>{filter.mode === 'chunks' && <button disabled={busy}
      onClick={() => apply({ ...filter, mode: 'ocr' })}>Tìm trong văn bản OCR</button>}</QueryFeedback>
    {data && <>
      <p className="ai-count">{data.totalElements} {library ? 'tài liệu' : `kết quả cho “${filter.q}”`}</p>
      {rows.length === 0 ? <p>Không có {library ? 'tài liệu' : 'kết quả'} phù hợp.</p>
        : library ? <div className="ai-table"><table>
          <thead><tr><th>Tài liệu</th><th>Dung lượng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>{rows.map(doc => <tr key={doc.id}>
            <td><strong>{doc.filename}</strong>{doc.updatedAt && <small>{new Date(doc.updatedAt).toLocaleString('vi-VN')}</small>}</td>
            <td>{(doc.sizeBytes / 1024).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} KB</td>
            <td>{documentStatuses[doc.status] || doc.status}{doc.errorCode && <small>{doc.errorCode}</small>}</td>
            <td><button disabled={busy} onClick={() => onOpen(doc)}>Xem trạng thái</button></td>
          </tr>)}</tbody>
        </table></div>
        : <ul className="ai-hits">{rows.map(hit => <li key={hit.id}>
          <strong>{hit.filename}{filter.mode === 'chunks' && ` · Đoạn ${hit.ordinal + 1}`}</strong>
          <p className="ai-snippet">{filter.mode === 'ocr' ? hit.excerpt : hit.content}</p>
          {filter.mode === 'ocr' ? <button disabled={busy} onClick={() => onOpen(hit, 'ocr')}>Mở văn bản OCR</button>
            : <button disabled={busy} onClick={() => onOpen({ id: hit.documentId, filename: hit.filename }, 'chunks', hit.id)}>Mở đoạn</button>}
        </li>)}</ul>}
      <Pagination page={page} size={size} total={data.totalElements} onPage={setPage} onSize={value => { setSize(value); setPage(0); }} />
    </>}
  </section>;
}
