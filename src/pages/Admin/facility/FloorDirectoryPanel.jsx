import { Link } from 'react-router-dom';
import FacilityIcon from './FacilityIcon.jsx';

export default function FloorDirectoryPanel({
  floors, search, selectedFloor, hospitalName, floorsLoading, floorsError,
  onSelectFloor, onRetry, onToggleFloor,
}) {
  const filteredFloors = floors.filter(f =>
    !search ||
    (f.floorName && f.floorName.toLowerCase().includes(search.toLowerCase())) ||
    (f.floorCode && f.floorCode.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="lo-layout">
      <aside className="lo-job-list" aria-label="Danh sách tầng">
        <header>
          <strong>{filteredFloors.length} tầng trong cơ sở</strong>
          <span>Cập nhật mới</span>
        </header>
        <div className="lo-job-items">
          {floorsLoading ? <p className="lo-list-empty" role="status">Đang tải danh sách tầng…</p>
            : floorsError ? <div className="lo-notice lo-notice-error" role="alert"><p>Không tải được danh sách tầng: {floorsError}</p><button type="button" className="lo-text-button" onClick={onRetry}>Thử lại</button></div>
            : !floors.length ? <p className="lo-list-empty" role="status">Chưa có tầng nào trong cơ sở.</p>
            : !filteredFloors.length ? <p className="lo-list-empty">Không tìm thấy tầng phù hợp.</p>
            : filteredFloors.map(floor => (
            <button
              key={floor.floorId}
              type="button"
              className={`lo-job-item ${selectedFloor?.floorId === floor.floorId ? 'is-selected' : ''}`}
              onClick={() => onSelectFloor(floor)}
            >
              <div className="lo-job-item-top">
                <span className={`lo-badge ${floor.active ? 'lo-success' : 'lo-failed'}`}>
                  <i />{floor.active ? 'Hoạt động' : 'Tạm dừng'}
                </span>
                <span>Mã: {floor.floorCode}</span>
              </div>
              <strong>{floor.floorName}</strong>
              <span className="lo-job-target">
                <FacilityIcon name="layers" />Tầng số: {floor.levelNo != null ? floor.levelNo : '—'}
              </span>
              <div className="lo-job-item-bottom">
                <time>{floor.active ? 'Đã kích hoạt' : 'Bảo trì'}</time>
                <FacilityIcon name="arrow" />
              </div>
            </button>
          ))}
        </div>
      </aside>

      {!floorsLoading && !floorsError && selectedFloor && (
        <article className="lo-detail" aria-label="Chi tiết tầng">
          <header className="lo-detail-header">
            <div>
              <div className="lo-detail-kicker">
                <span className={`lo-badge ${selectedFloor.active ? 'lo-success' : 'lo-failed'}`}>
                  <i />{selectedFloor.active ? 'Đang hoạt động' : 'Tạm dừng phục vụ'}
                </span>
                <span>Mã tầng: {selectedFloor.floorCode}</span>
              </div>
              <h3>{selectedFloor.floorName}</h3>
              <p><FacilityIcon name="layers" />Tầng thứ {selectedFloor.levelNo} trong cấu trúc tòa nhà</p>
            </div>
          </header>

          <dl className="lo-job-facts">
            <div>
              <dt>Mã định danh tầng</dt>
              <dd>{selectedFloor.floorId}</dd>
            </div>
            <div>
              <dt>Thứ tự hiển thị</dt>
              <dd>Tầng số {selectedFloor.levelNo}</dd>
            </div>
            <div>
              <dt>Trạng thái vận hành</dt>
              <dd>{selectedFloor.active ? 'Đang hoạt động bình thường' : 'Tạm dừng / Đang bảo trì'}</dd>
            </div>
            <div>
              <dt>Cơ sở trực thuộc</dt>
              <dd>{hospitalName || 'Cơ sở MediAssist'}</dd>
            </div>
          </dl>

          <div className="lo-instruction" style={{ marginTop: '20px' }}>
            <strong>Chức năng & Khoa phòng tại tầng</strong>
            <p>{selectedFloor.description || 'Chưa có mô tả chi tiết cho tầng này.'}</p>
            {selectedFloor.departments && (
              <p style={{ marginTop: '8px', color: '#306ac3' }}>
                <strong>Các khoa chuyên môn: </strong>{selectedFloor.departments}
              </p>
            )}
          </div>

          <div className="lo-detail-actions" style={{ marginTop: '20px' }}>
            <Link to="/admin/map" className="lo-button lo-primary">
              <FacilityIcon name="building" />Mở Map Studio để xem bản đồ tầng
            </Link>
            <button className="lo-button" onClick={onToggleFloor}>
              {selectedFloor.active ? 'Tạm dừng tầng' : 'Kích hoạt hoạt động'}
            </button>
          </div>
        </article>
      )}
    </div>
  );
}
