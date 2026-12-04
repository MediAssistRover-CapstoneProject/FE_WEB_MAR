import { confirmAction } from '../../../shared/ui/appDialog.js';

export function WorkflowEditorToolbar({
  status, statusLabel, busy, synced, savedAt, immutable, validated, legacyLocal,
  onShowInfo, onPreview, onQrDraft, onSaveLocal, onRun, onConvert,
}) {
  let saveStatus = 'Chưa lưu';
  if (synced) saveStatus = 'Đã đồng bộ máy chủ';
  else if (savedAt) saveStatus = 'Đã lưu thiết bị · chưa đồng bộ';

  async function confirmArchive() {
    if (await confirmAction('Ngừng nhận nhiệm vụ mới cho workflow này? Lịch sử được giữ nguyên.')) {
      onRun('Ngừng sử dụng');
    }
  }

  return (
    <div className="wfd-topbar">
      <div className="wfd-save-status">
        <span className={'wfd-status ' + status.toLowerCase()}>{statusLabel}</span>
        <span>{busy || saveStatus}{savedAt && !busy ? ' · ' + new Date(savedAt).toLocaleTimeString('vi-VN') : ''}</span>
      </div>
      <div className="wfd-toolbar-actions">
        <button disabled={!!busy} onClick={onShowInfo}>Thông tin &amp; biến</button>
        <button disabled={!!busy} onClick={onPreview}>Xem trước đầu vào</button>
        {!immutable && (
          <>
            <button disabled={!!busy} onClick={onQrDraft}>Mẫu giao hàng QR</button>
            <button disabled={!!busy} onClick={onSaveLocal}>Lưu trên thiết bị</button>
            <button disabled={!!busy} onClick={() => onRun('Lưu lên máy chủ')}>Lưu lên máy chủ</button>
            <button disabled={!!busy} onClick={() => onRun('Kiểm tra')}>Kiểm tra</button>
            <button
              className="primary"
              disabled={!!busy || !validated}
              title={!validated ? 'Lưu và kiểm tra workflow trước khi publish' : undefined}
              onClick={() => onRun('Publish')}
            >
              Publish
            </button>
          </>
        )}
        {['PUBLISHED', 'ARCHIVED'].includes(status) && !legacyLocal && (
          <button disabled={!!busy} className="primary" onClick={() => onRun('Tạo phiên bản mới')}>Tạo phiên bản mới</button>
        )}
        {status === 'PUBLISHED' && <button disabled={!!busy} onClick={confirmArchive}>Ngừng sử dụng</button>}
        {legacyLocal && <button disabled={!!busy} onClick={onConvert}>Tạo bản chuyển đổi</button>}
      </div>
    </div>
  );
}

export function WorkflowValidation({ issues, onSelect }) {
  if (!issues.length) return null;
  return (
    <section className="wfd-validation" aria-label="Lỗi thiết kế">
      <strong>Cần sửa {issues.length} lỗi</strong>
      {issues.map((issue, index) => (
        <button key={index} onClick={() => onSelect(issue.nodeId ?? null, issue.edgeId ?? null)}>
          {issue.message}
        </button>
      ))}
    </section>
  );
}
