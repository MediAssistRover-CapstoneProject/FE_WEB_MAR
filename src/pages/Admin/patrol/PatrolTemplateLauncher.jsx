import { useState } from 'react';
import { Button, Icon } from '../../../shared/ui/WorkspaceControls.jsx';

export default function PatrolTemplateLauncher({ templates, loading, error, pending, onOpen, onRefresh, compact }) {
  const [count, setCount] = useState(null);
  const selected = templates.find(item => item.checkpointCount === count)
    || templates.find(item => item.available && item.workflowId)
    || templates[0];

  return (
    <section className="pt-launcher" aria-labelledby="pt-launcher-title" aria-busy={loading}>
      <div className="pt-launcher-heading">
        <span className="pt-launcher-icon"><Icon name="route" /></span>
        <h3 id="pt-launcher-title">Tuần tra theo mẫu</h3>
      </div>
      {!compact && <p>Chọn số điểm robot ghé trong mỗi vòng, rồi cấu hình bản đồ và lộ trình.</p>}
      {error ? (
        <div className="pt-launcher-message" role="status">
          <span>{error}</span>
          <button type="button" onClick={onRefresh}>Tải lại mẫu</button>
        </div>
      ) : selected ? (
        <label className="pt-launcher-size">
          <span>Số điểm mỗi vòng</span>
          <select value={selected.checkpointCount} onChange={event => setCount(Number(event.target.value))} disabled={loading || pending}>
            {templates.map(item => (
              <option key={item.checkpointCount} value={item.checkpointCount}>{item.checkpointCount} điểm</option>
            ))}
          </select>
        </label>
      ) : (
        <p className="pt-launcher-message" role="status">
          {loading ? 'Đang lấy mẫu tuần tra…' : 'Máy chủ chưa cung cấp mẫu tuần tra.'}
        </p>
      )}
      {selected && !error && (
        <div className="pt-launcher-actions">
          <Button icon="plus" tone="primary" disabled={loading || pending} onClick={() => onOpen(selected, 'NOW')}>Tạo lượt tuần tra</Button>
          <Button icon="calendar" disabled={loading || pending} onClick={() => onOpen(selected, 'ONCE')}>Đặt lịch từ mẫu</Button>
        </div>
      )}
    </section>
  );
}
