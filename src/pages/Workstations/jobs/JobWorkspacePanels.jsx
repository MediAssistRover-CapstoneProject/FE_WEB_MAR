import { MarButton } from '../WorkstationButton.jsx';
import routeMap from '../assets/workstation-route.png';

const jobStatuses = [
  ['Đang chạy', 'RUNNING'],
  ['Đang chờ thông tin', 'WAITING'],
  ['Tạm dừng', 'PAUSED'],
  ['Thất bại', 'FAILED'],
  ['Đã hủy', 'CANCELLED'],
  ['Đưa vào hàng đợi', 'QUEUED'],
  ['Phân công robot', 'ASSIGNED'],
];

function ActionButton({ children, onClick }) {
  return <MarButton className="ws-action" variant="subtle" onClick={onClick}>{children}</MarButton>;
}

export function JobActions({ jobView, onChangeStatus, onOpenEscort, onNewJob, onMissingInput }) {
  return (
    <aside className="ws-panel ws-details">
      <h2>{'DETAILS & ACTIONS'}</h2>
      <strong>MediAssistRover</strong>
      <p>MAR-01 · Bệnh viện · tầng 1</p>
      {jobView ? (
        <>
          {jobStatuses.map(([label, status]) => (
            <ActionButton key={status} onClick={() => onChangeStatus(status)}>{label}</ActionButton>
          ))}
          <ActionButton onClick={onOpenEscort}>{'Đang hướng dẫn bệnh nhân'}</ActionButton>
          <p>Trạng thái công việc minh họa. Bản mẫu không gửi lệnh đến robot thật.</p>
        </>
      ) : (
        <>
          <ActionButton onClick={() => onNewJob('delivery')}>{'Giao vật tư y tế'}</ActionButton>
          <ActionButton onClick={() => onNewJob('escort')}>{'Hướng dẫn bệnh nhân'}</ActionButton>
          <ActionButton onClick={onMissingInput}>{'Lỗi thông số đầu vào'}</ActionButton>
          <p>Chọn quy trình, nhập thông số bắt buộc rồi kiểm tra yêu cầu điều phối.</p>
        </>
      )}
      <small className="ws-blue">Điều phối</small>
      <p>Cấu hình theo định nghĩa quy trình và danh mục cơ sở của máy chủ.</p>
    </aside>
  );
}

export default function JobWorkspacePanels({ children, footer, detailsPanel, onBack }) {
  return (
    <>
      <div className={detailsPanel ? 'ws-details-grid' : 'ws-dispatch-grid'}>
        <section className="ws-panel ws-controls">
          <div className="ws-scroll">{children}</div>
          {!detailsPanel && <footer>{footer}</footer>}
        </section>
        {detailsPanel || (
          <section className="ws-panel ws-map">
            <h2>HOSPITAL FLOOR 1 / MAR-01</h2>
            <div className="ws-map-image">
              <img src={routeMap} alt={'Bệnh viện tầng 1: tuyến MAR-01 từ Khoa Dược đến Phòng 305'} />
            </div>
            <small>Xem trước tuyến · Khoa Dược → Phòng 305</small>
          </section>
        )}
      </div>
      {detailsPanel && (
        <footer className="ws-footer">
          {footer}
          <ActionButton onClick={onBack}>{'Quay lại Quy trình'}</ActionButton>
        </footer>
      )}
    </>
  );
}
