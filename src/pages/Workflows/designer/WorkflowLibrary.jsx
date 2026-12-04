export default function WorkflowLibrary({
  workflows, statusLabels, search, statusFilter, loading, busy,
  onSearch, onFilter, onOpen, onDelete, onCreate,
}) {
  return (
    <>
      <div className="wfd-library-filters">
        <input
          aria-label="Tìm workflow"
          placeholder="Tìm tên hoặc mã quy trình…"
          value={search}
          onChange={event => onSearch(event.target.value)}
        />
        <select aria-label="Lọc trạng thái" value={statusFilter} onChange={event => onFilter(event.target.value)}>
          <option value="">Tất cả trạng thái</option>
          {Object.entries(statusLabels).map(([value, label]) => (
            <option value={value} key={value}>{label}</option>
          ))}
        </select>
        <span>{workflows.length} quy trình</span>
      </div>

      {loading && <p role="status" className="wfd-muted">Đang tải quy trình…</p>}
      <div className="wfd-library">
        {workflows.map(workflow => {
          const status = workflow.status ?? 'DRAFT';
          const localDocument = workflow.localEntry?.document;
          return (
            <article key={`${workflow.source}:${localDocument?.localId ?? workflow.workflowId}`} className="wfd-library-card">
              <div className="wfd-card-icon">⌘</div>
              <div className="wfd-card-copy">
                <div>
                  <h2>{workflow.workflowName}</h2>
                  <span className={'wfd-status ' + status.toLowerCase()}>{statusLabels[status]}</span>
                </div>
                <p>{workflow.description || 'Quy trình chưa có mô tả.'}</p>
                <small>{workflow.workflowCode} · v{workflow.versionNo} · {workflow.source}</small>
              </div>
              <div className="wfd-card-actions">
                <button className="primary" disabled={busy} onClick={() => onOpen(workflow)}>Mở quy trình</button>
                {localDocument && (
                  <button disabled={busy} onClick={() => onDelete(workflow, localDocument.localId, true)}>Xóa bản thiết bị</button>
                )}
                {!workflow.localOnly && (!localDocument || localDocument.workflow.workflowId) && (
                  <button disabled={busy} onClick={() => onDelete(workflow, localDocument?.localId)}>Xóa quy trình</button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {!loading && workflows.length === 0 && (
        <section className="wfd-empty-library">
          <i>⌘</i>
          <h2>{search || statusFilter ? 'Không tìm thấy quy trình' : 'Tạo workflow đầu tiên'}</h2>
          <p>Kéo các step, kết nối luồng và khai báo những dữ liệu cần nhập khi sử dụng.</p>
          <button className="primary" disabled={busy} onClick={onCreate}>＋ Tạo quy trình</button>
        </section>
      )}
    </>
  );
}
