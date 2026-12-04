import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';

const robotStatus = { IDLE: 'Sẵn sàng', BUSY: 'Đang làm nhiệm vụ', OFFLINE: 'Mất kết nối', CHARGING: 'Đang sạc', ERROR: 'Cần kiểm tra', MAINTENANCE: 'Bảo trì' };

export default function PatrolRunFields({ draft, onChange, robots, disabled, fixedRoute, pending, snapshot, reasons, defaultName, timezone }) {
  const immediate = draft.timing === 'NOW';
  return <section className="pt-composer-section">
    <h4>Giao robot và thời điểm thực hiện</h4>
    <div className="pt-form-grid">
      <label className="pt-field">Thời điểm thực hiện
        <select value={draft.timing} disabled={disabled} onChange={event => onChange({ timing: event.target.value })}>
          {!fixedRoute && <option value="NOW">Chạy ngay</option>}
          <option value="ONCE">Lịch một lần</option><option value="INTERVAL">Lịch theo khoảng thời gian</option><option value="CRON">Lịch cron</option>
        </select>
      </label>
      <label className="pt-field">Robot tuần tra
        <select required value={draft.robotId} disabled={disabled} onChange={event => onChange({ robotId: event.target.value })}>
          <option value="">Chọn robot</option>
          {robots.map(robot => <option key={robot.robotId} value={robot.robotId}>{robot.robotName || robot.robotCode} · {robotStatus[robot.status] || robot.status}</option>)}
        </select>
      </label>
      <label className="pt-field">Mức ưu tiên (0–10)
        <input type="number" required min="0" max="10" step="1" disabled={disabled} value={draft.priority} onChange={event => onChange({ priority: event.target.value })}/>
      </label>
    </div>
    {immediate && draft.robotId && !pending && <div className={`pt-readiness ${reasons.length ? '' : 'is-ready'}`} role="status">
      <Icon name={reasons.length ? 'info' : 'check'}/>
      <div><strong>{reasons.length ? 'Điều kiện chạy ngay' : 'Robot sẵn sàng nhận lượt'}</strong>
        {reasons.length > 0 && <ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        {snapshot?.navigationSession?.sessionId && <p className="pt-session-id">Phiên điều hướng · {snapshot.navigationSession.sessionId}</p>}
      </div>
    </div>}
    {!immediate && <>
      <div className="pt-form-grid">
        <label className="pt-field pt-field-full">Tên lịch
          <input type="text" maxLength="160" disabled={disabled} placeholder={defaultName} value={draft.scheduleName}
            onChange={event => onChange({ scheduleName: event.target.value })}/>
        </label>
        <label className="pt-field">Bắt đầu (giờ Việt Nam)
          <input type="datetime-local" required disabled={disabled} value={draft.startsAt} onChange={event => onChange({ startsAt: event.target.value })}/>
        </label>
        <label className="pt-field">Kết thúc (không bắt buộc, giờ Việt Nam)
          <input type="datetime-local" disabled={disabled} value={draft.endsAt} onChange={event => onChange({ endsAt: event.target.value })}/>
        </label>
        {draft.timing === 'INTERVAL' && <label className="pt-field">Khoảng lặp (giây)
          <input type="number" min="60" step="1" required disabled={disabled} value={draft.intervalSec} onChange={event => onChange({ intervalSec: event.target.value })}/>
        </label>}
        {draft.timing === 'CRON' && <label className="pt-field">Cron (6 trường)
          <input required maxLength="120" disabled={disabled} value={draft.cronExpression} onChange={event => onChange({ cronExpression: event.target.value })}/>
          <small>Giây · phút · giờ · ngày · tháng · thứ</small>
        </label>}
        <label className="pt-field">Múi giờ của lịch
          <input readOnly value={timezone}/>
        </label>
        <label className="pt-field">Khi lỡ giờ chạy
          <select disabled={disabled} value={draft.misfirePolicy} onChange={event => onChange({ misfirePolicy: event.target.value })}>
            <option value="FIRE_ONCE">Chạy bù một lần</option><option value="SKIP">Bỏ qua lượt bị lỡ</option>
          </select>
        </label>
      </div>
      <label className="pt-activation-choice"><input type="checkbox" checked={draft.activateAfterSave} disabled={disabled} onChange={event => onChange({ activateAfterSave: event.target.checked })}/> Kích hoạt lịch ngay sau khi lưu</label>
      <p className="pt-muted">Máy chủ kiểm tra kết nối và định vị của robot khi đến lượt chạy. Bạn có thể lưu lịch khi robot đang ngoại tuyến.</p>
    </>}
  </section>;
}
