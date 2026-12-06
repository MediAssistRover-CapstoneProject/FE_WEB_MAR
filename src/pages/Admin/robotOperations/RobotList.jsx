import { Link } from 'react-router-dom';
import { statusTone } from '../../../features/admin/workspace/workspaceCatalog.js';
import { displayValue } from '../resources/RecordDetails.jsx';
import './robotList.css';

const robotTones = { IDLE: 'success', BUSY: 'primary', STARTING: 'warning', EMERGENCY_STOP: 'danger', MAINTENANCE: 'warning' };

export default function RobotList({ robots, loading, error, role, statuses, status, onStatusChange, onReload,
  onCreate, selectedId, onSelect, page, totalPages, hasNext, onPageChange, children }) {
  return <div className="robot-list">
    <div className="robot-list-toolbar">
      <select aria-label="Lọc theo trạng thái robot" value={status} onChange={event => onStatusChange(event.target.value)}>
        <option value="">Tất cả trạng thái</option>
        {statuses.map(value => <option key={value} value={value}>{displayValue(value)}</option>)}
      </select>
      <div className="robot-list-buttons">
        <button type="button" disabled={loading} onClick={onReload}>Tải lại</button>
        {onCreate && <button type="button" className="primary" onClick={onCreate}>Thêm robot</button>}
      </div>
    </div>
    {error && <p className="be-error" role="alert">{error}</p>}
    {loading && <p role="status">Đang tải danh sách robot…</p>}
    {robots?.length === 0 && <p className="robot-list-empty" role="status">{status ? 'Không có robot ở trạng thái này.' : 'Chưa có robot.'}</p>}
    {robots?.length > 0 && <ul className="robot-list-rows" aria-label="Danh sách robot">
      {robots.map(robot => {
        const name = robot.robotName || robot.robotCode || 'Robot';
        const expanded = selectedId === robot.robotId;
        const battery = robot.batteryPercent;
        return <li key={robot.robotId} className="robot-list-item">
          <div className="robot-list-row">
            <div className="robot-list-identity">
              <h2>{name}</h2>
              {robot.robotCode && robot.robotCode !== name && <small>{robot.robotCode}</small>}
              <span className={`be-badge be-tone-${robotTones[robot.status] || statusTone(robot.status)}`}>{robot.status ? displayValue(robot.status) : 'Chưa rõ trạng thái'}</span>
            </div>
            <dl className="robot-list-readings">
              <div><dt>Pin ghi nhận gần nhất</dt>
                <dd>{Number.isFinite(battery) && battery >= 0 && battery <= 100 ? `${battery.toLocaleString('vi-VN')}%` : 'Chưa có dữ liệu'}</dd></div>
              <div><dt>Liên lạc lần cuối</dt>
                <dd>{robot.lastHeartbeatAt ? <time dateTime={robot.lastHeartbeatAt}>{displayValue(robot.lastHeartbeatAt)}</time> : 'Chưa ghi nhận'}</dd></div>
            </dl>
            <div className="robot-list-buttons">
              {role === 'ADMIN' && <Link className="robot-setup-link" to={`/admin/robot-setup?robotId=${encodeURIComponent(robot.robotId)}`}>Thiết lập vận hành ↗</Link>}
              <button type="button" aria-label={`Chi tiết ${name}`} aria-expanded={expanded}
                onClick={() => onSelect(expanded ? null : robot)}>Chi tiết <span className="robot-list-chevron" aria-hidden="true" /></button>
            </div>
          </div>
          {expanded && <div className="robot-list-detail">{children}</div>}
        </li>;
      })}
    </ul>}
    {(page > 0 || hasNext) && <nav className="robot-list-pagination" aria-label="Phân trang robot">
      <button type="button" disabled={loading || !page} onClick={() => onPageChange(page - 1)}>Trang trước</button>
      <span>Trang {page + 1}{totalPages > 0 && ` / ${totalPages}`}</span>
      <button type="button" disabled={loading || !hasNext} onClick={() => onPageChange(page + 1)}>Trang sau</button>
    </nav>}
  </div>;
}
