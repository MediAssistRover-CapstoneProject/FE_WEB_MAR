import FacilityIcon from './FacilityIcon.jsx';

export default function HospitalProfilePanel({ hospitals, floors, selectedHospital, onSelectHospital, onViewFloors, onCopyAddress }) {
  return (
    <div className="lo-layout">
      <aside className="lo-job-list" aria-label="Danh sách cơ sở">
        <header>
          <strong>Hồ sơ cơ sở y tế</strong>
          <span>{hospitals.length} cơ sở</span>
        </header>
        <div className="lo-job-items">
          {hospitals.map(item => (
            <button
              key={item.hospitalInformationId}
              type="button"
              className={`lo-job-item ${selectedHospital?.hospitalInformationId === item.hospitalInformationId ? 'is-selected' : ''}`}
              onClick={() => onSelectHospital(item)}
            >
              <div className="lo-job-item-top">
                <span className="lo-badge lo-success"><i />Đang hoạt động</span>
                <span>{item.hospitalInformationId}</span>
              </div>
              <strong>{item.hospitalName || item.title}</strong>
              <span className="lo-job-target"><FacilityIcon name="pin" />{item.address}</span>
              <div className="lo-job-item-bottom">
                <time>{floors.filter(floor => floor.hospitalInformationId === item.hospitalInformationId).length} tầng chức năng</time>
                <FacilityIcon name="arrow" />
              </div>
            </button>
          ))}
        </div>
      </aside>

      {selectedHospital && (
        <article className="lo-detail" aria-label="Chi tiết bệnh viện">
          <header className="lo-detail-header">
            <div>
              <div className="lo-detail-kicker">
                <span className="lo-badge lo-success"><i />Đang hoạt động</span>
                <span className="lo-badge lo-running"><i />Công khai</span>
                <span>Mã: {selectedHospital.hospitalInformationId}</span>
              </div>
              <h3>{selectedHospital.hospitalName || selectedHospital.title}</h3>
              <p><FacilityIcon name="pin" />{selectedHospital.address}</p>
            </div>
          </header>

          <dl className="lo-job-facts">
            <div>
              <dt>Số điện thoại khẩn cấp</dt>
              <dd>{selectedHospital.emergencyPhone}</dd>
            </div>
            <div>
              <dt>Email hỗ trợ</dt>
              <dd>{selectedHospital.contactEmail}</dd>
            </div>
            <div>
              <dt>Giờ tiếp đón & khám</dt>
              <dd>{selectedHospital.operatingHours}</dd>
            </div>
            <div>
              <dt>Quy mô giường bệnh</dt>
              <dd>{selectedHospital.bedCapacity} giường nội trú</dd>
            </div>
          </dl>

          <div className="lo-instruction" style={{ marginTop: '20px' }}>
            <strong>Giới thiệu cơ sở & Đội xe Robot</strong>
            <p>{selectedHospital.description}</p>
            <p style={{ marginTop: '8px' }}>{selectedHospital.overview}</p>
          </div>

          <div className="lo-detail-actions" style={{ marginTop: '20px' }}>
            <button className="lo-button lo-primary" onClick={onViewFloors}>
              <FacilityIcon name="layers" />Xem sơ đồ {floors.length} tầng
            </button>
            <button className="lo-button" onClick={onCopyAddress}>
              Sao chép địa chỉ
            </button>
          </div>

          <section style={{ marginTop: '24px', borderTop: '1px solid var(--lo-line)', paddingTop: '20px' }}>
            <h4 style={{ fontSize: '13px', fontWeight: 650, marginBottom: '12px' }}>Xem trước thông tin công khai (Public Preview)</h4>
            <p style={{ fontSize: '12px', color: 'var(--lo-muted)', marginBottom: '14px', lineHeight: 1.6 }}>
              Nội dung dưới đây được hiển thị đồng bộ cho người bệnh và khách thăm khi tra cứu thông tin trên kiosk hoặc ứng dụng di động:
            </p>
            <div style={{ background: '#f8fafc', border: '1px solid var(--lo-line)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <span className="lo-badge lo-success"><i />Bệnh viện đạt chuẩn y tế thông minh</span>
                <small style={{ color: 'var(--lo-muted)', fontSize: '11px' }}>Cập nhật lần cuối: Tháng 11/2026</small>
              </div>
              <strong style={{ fontSize: '15px', color: 'var(--lo-ink)' }}>{selectedHospital.hospitalName}</strong>
              <p style={{ fontSize: '12px', color: '#556982', marginTop: '6px' }}>📍 {selectedHospital.address}</p>
              <p style={{ fontSize: '12px', color: '#556982', marginTop: '4px' }}>📞 Hotline cấp cứu 24/7: <strong>{selectedHospital.emergencyPhone}</strong></p>
              <p style={{ fontSize: '12px', color: '#556982', marginTop: '4px' }}>⏰ Giờ mở cửa: {selectedHospital.operatingHours}</p>
            </div>
          </section>
        </article>
      )}
    </div>
  );
}
