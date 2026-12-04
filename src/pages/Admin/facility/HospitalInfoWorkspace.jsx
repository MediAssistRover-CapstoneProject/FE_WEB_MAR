import { confirmAction } from '../../../shared/ui/appDialog.js';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { callBackend } from '../../../shared/api/contractRequest.js';
import { allFacilityPages, facilityApi } from '../../../features/facility/facilityApi.js';
import { roomIsOperational } from '../../../features/facility/roomAvailability.js';
import { getSession } from '../../../shared/session/session.js';
import RoomsWorkspace from './RoomsWorkspace.jsx';
import FacilityIcon from './FacilityIcon.jsx';
import HospitalProfilePanel from './HospitalProfilePanel.jsx';
import FloorDirectoryPanel from './FloorDirectoryPanel.jsx';
import '../../../features/operations/operationsWorkspace.css';

const DEFAULT_HOSPITALS = [
  {
    hospitalInformationId: 'HOSP-01',
    title: 'Bệnh viện Đa khoa Quốc tế MediAssist',
    hospitalName: 'Bệnh viện Đa khoa Quốc tế MediAssist',
    address: '123 Đường Y Học, Phường 10, Quận 5, TP. Hồ Chí Minh',
    emergencyPhone: '1900 1234 · (028) 3855 0000',
    contactEmail: 'contact@mediassist-hospital.vn',
    operatingHours: 'Khám bệnh: 07:00 - 17:00 · Cấp cứu 24/7',
    bedCapacity: 500,
    status: 'ACTIVE',
    publicVisible: true,
    description: 'Bệnh viện đạt chuẩn quốc tế tích hợp hệ thống hỗ trợ vận chuyển y tế tự hành bằng robot MAR-01.',
    overview: 'Cơ sở được trang bị hạ tầng dẫn đường tự động, trung tâm cấp cứu phản ứng nhanh và kết nối robot chuyên dụng giao thuốc đến từng phòng bệnh.',
  },
];

export default function HospitalInfoWorkspace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryTab = searchParams.get('tab');
  const [tab, setTab] = useState(['floors', 'rooms'].includes(queryTab) ? queryTab : 'hospital');

  const [hospitals, setHospitals] = useState(DEFAULT_HOSPITALS);
  const [selectedHospital, setSelectedHospital] = useState(DEFAULT_HOSPITALS[0]);
  const [floors, setFloors] = useState([]);
  const [selectedFloor, setSelectedFloor] = useState(null);
  const [floorsLoading, setFloorsLoading] = useState(true);
  const [floorsError, setFloorsError] = useState('');
  const [roomSummary, setRoomSummary] = useState(null);
  const [roomSummaryError, setRoomSummaryError] = useState('');
  const pendingCount = roomSummaryError ? '—' : '…';
  const roomCount = roomSummary?.active ?? pendingCount;
  const canManageRooms = getSession()?.account?.role === 'ADMIN';
  const [roomDirty, setRoomDirty] = useState(false);
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomsRefresh, setRoomsRefresh] = useState(0);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    const nextTab = ['hospital', 'floors', 'rooms'].includes(queryTab) ? queryTab : 'hospital';
    setTab(nextTab);
    if (queryTab && queryTab !== nextTab) {
      setSearchParams(prev => {
        const params = new URLSearchParams(prev);
        params.set('tab', nextTab);
        return params;
      }, { replace: true });
    }
  }, [queryTab, setSearchParams]);

  const selectTab = async next => {
    if (next === tab || roomBusy) return;
    if (roomDirty && !await confirmAction('Bạn có thay đổi phòng hoặc điểm chưa lưu. Bỏ thay đổi và chuyển tab?')) return;
    setTab(next);
    setSearch('');
    setSearchParams(prev => {
      const p = new URLSearchParams(prev);
      p.set('tab', next);
      return p;
    }, { replace: true });
  };

  useEffect(() => {
    const controller = new AbortController();
    callBackend('GET /api/v1/hospital-information', { query: { page: 0, size: 20 } }, { signal: controller.signal })
      .then(res => {
        const rows = Array.isArray(res) ? res : res?.content;
        if (rows && rows.length > 0) {
          const mapped = rows.map(item => ({
            ...DEFAULT_HOSPITALS[0],
            ...item,
            hospitalName: item.hospitalName || item.title || DEFAULT_HOSPITALS[0].hospitalName,
          }));
          setHospitals(mapped);
          setSelectedHospital(mapped[0]);
        }
      })
      .catch(() => {});

    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setFloorsLoading(true);
    setFloorsError('');
    allFacilityPages(params => facilityApi.listFloors(params, { signal: controller.signal }))
      .then(rows => {
        if (controller.signal.aborted) return;
        setFloors(rows);
        setSelectedFloor(current => rows.find(floor => floor.floorId === current?.floorId) || rows[0] || null);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setFloors([]);
        setSelectedFloor(null);
        setFloorsError(error.message || 'Không tải được danh sách tầng.');
      })
      .finally(() => { if (!controller.signal.aborted) setFloorsLoading(false); });
    return () => controller.abort();
  }, [roomsRefresh]);

  // The badge always counts rooms on active maps. Older servers need the linked
  // map/endpoint catalog; a manual room flag alone is not an operational count.
  useEffect(() => {
    if (tab === 'rooms') return;
    const controller = new AbortController();
    setRoomSummaryError('');
    allFacilityPages(params => facilityApi.listRooms({ ...params, ...(canManageRooms ? { includeDeleted: true } : {}) }, { signal: controller.signal }))
      .then(async rooms => {
        let active;
        if (rooms.every(room => typeof room.operational === 'boolean')) active = rooms.filter(room => room.operational).length;
        else {
          const [maps, endpoints, floors] = await Promise.all(['listMaps', 'listEndpoints', 'listFloors'].map(resource =>
            allFacilityPages(params => facilityApi[resource]({ ...params, ...(canManageRooms ? { includeDeleted: true } : {}) }, { signal: controller.signal }))));
          active = rooms.filter(room => roomIsOperational(room, maps, endpoints, floors)).length;
        }
        if (!controller.signal.aborted) setRoomSummary({ total: rooms.length, active });
      })
      .catch(error => { if (!controller.signal.aborted) setRoomSummaryError(error.message || 'Không tải được số lượng phòng.'); });
    return () => controller.abort();
  }, [tab, roomsRefresh, canManageRooms]);

  function copyHospitalAddress() {
    navigator.clipboard?.writeText(selectedHospital.address);
    setToast('Đã sao chép địa chỉ bệnh viện.');
    setTimeout(() => setToast(''), 3000);
  }

  function toggleFloor() {
    const nextStatus = !selectedFloor.active;
    setFloors(prev => prev.map(f => f.floorId === selectedFloor.floorId ? { ...f, active: nextStatus } : f));
    setSelectedFloor(prev => ({ ...prev, active: nextStatus }));
    setToast(`Đã chuyển trạng thái tầng ${selectedFloor.floorCode} sang ${nextStatus ? 'Hoạt động' : 'Tạm dừng'}.`);
    setTimeout(() => setToast(''), 3000);
  }

  const metrics = [
    { label: 'Cơ sở bệnh viện', count: hospitals.length, tone: 'blue', icon: 'building' },
    { label: 'Số tầng hoạt động', count: floorsLoading ? '…' : floorsError ? '—' : floors.filter(f => f.active).length, tone: 'amber', icon: 'layers' },
    { label: 'Phòng đang hoạt động', count: roomCount, tone: 'green', icon: 'room' },
    { label: tab === 'rooms' ? 'Phòng hoạt động' : 'Trạng thái phát hành', count: tab === 'rooms' ? roomSummary?.active ?? pendingCount : 'Công khai', tone: 'green', icon: 'check' },
  ];

  return (
    <section className="lo-page" aria-label="Thông tin bệnh viện">
      {/* Page Header */}
      <header className="lo-header">
        <div className="lo-page-title">
          <span className="lo-title-icon"><FacilityIcon name="building" /></span>
          <div>
            <h2>Thông tin bệnh viện</h2>
            <p>Quản lý hồ sơ cơ sở y tế, tầng, thông tin phòng và điểm đến robot.</p>
          </div>
        </div>
        <div className="lo-header-actions">
          <button className="lo-button" disabled={roomBusy} onClick={async () => {
            if (tab === 'rooms') {
              if (!roomDirty || await confirmAction('Bỏ thay đổi chưa lưu và tải lại danh mục phòng?')) setRoomsRefresh(value => value + 1);
              return;
            }
            setRoomsRefresh(value => value + 1);
          }}>
            <FacilityIcon name="refresh" />Làm mới
          </button>
        </div>
      </header>

      {/* Sync Status */}
      <div className="lo-sync" role="status">
        <span className="lo-connection" />
        {tab === 'rooms' ? 'Danh sách phòng theo bản đồ đang hoạt động' : 'Thông tin cơ sở y tế'}
      </div>

      {toast && (
        <div className="lo-notice lo-notice-success" role="status">
          <FacilityIcon name="check" />
          <p>{toast}</p>
          <button className="lo-text-button" onClick={() => setToast('')}>Đóng</button>
        </div>
      )}

      {/* Metrics Bar */}
      <div className="lo-metrics">
        {metrics.map(m => (
          <div key={m.label} className={`lo-metric lo-metric-${m.tone}`}>
            <span>
              <span className="lo-metric-label">{m.label}</span>
              <strong>{m.count}</strong>
            </span>
            <span className="lo-metric-icon"><FacilityIcon name={m.icon} /></span>
          </div>
        ))}
      </div>

      {/* Main Board Container */}
      <div className="lo-board">
        <div className="lo-board-controls">
          {/* Tabs Toolbar */}
          <div className="lo-board-toolbar">
            <nav className="lo-groups" aria-label="Nhóm dữ liệu">
              <button
                type="button"
                disabled={roomBusy}
                aria-pressed={tab === 'hospital'}
                className={tab === 'hospital' ? 'is-active' : ''}
                onClick={() => selectTab('hospital')}
              >
                Hồ sơ bệnh viện
                <span>{hospitals.length}</span>
              </button>
              <button
                type="button"
                disabled={roomBusy}
                aria-pressed={tab === 'floors'}
                className={tab === 'floors' ? 'is-active' : ''}
                onClick={() => selectTab('floors')}
              >
                Danh sách tầng
                <span>{floors.length}</span>
              </button>
              <button
                type="button"
                disabled={roomBusy}
                aria-pressed={tab === 'rooms'}
                title={roomSummaryError || (!roomSummary ? 'Đang tải số lượng phòng…' : 'Số phòng trên bản đồ đang hoạt động')}
                className={tab === 'rooms' ? 'is-active' : ''}
                onClick={() => selectTab('rooms')}
              >
                Danh sách phòng
                <span>{roomCount}</span>
              </button>
            </nav>
            <span className="lo-total">
              {tab === 'hospital' ? `${hospitals.length} cơ sở` : tab === 'floors' ? `${floors.length} tầng` : `${roomCount} phòng đang hoạt động`}
            </span>
          </div>

          {/* Filters Bar */}
          {tab === 'floors' && (
            <div className="lo-filters">
              <label className="lo-search">
                <FacilityIcon name="search" />
                <input
                  aria-label="Tìm kiếm"
                  placeholder={tab === 'floors' ? 'Tìm tên tầng, mã tầng (VD: Tầng 1, T1)...' : 'Tìm tên phòng, mã phòng, loại phòng hoặc khoa...'}
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </label>
              {search && (
                <button className="lo-text-button" onClick={() => setSearch('')}>
                  Xóa tìm kiếm
                </button>
              )}
            </div>
          )}
        </div>

        {tab === 'hospital' && (
          <HospitalProfilePanel
            hospitals={hospitals}
            floors={floors}
            selectedHospital={selectedHospital}
            onSelectHospital={setSelectedHospital}
            onViewFloors={() => selectTab('floors')}
            onCopyAddress={copyHospitalAddress}
          />
        )}

        {tab === 'floors' && (
          <FloorDirectoryPanel
            floors={floors}
            search={search}
            selectedFloor={selectedFloor}
            hospitalName={selectedHospital?.hospitalName}
            floorsLoading={floorsLoading}
            floorsError={floorsError}
            onSelectFloor={setSelectedFloor}
            onRetry={() => setRoomsRefresh(value => value + 1)}
            onToggleFloor={toggleFloor}
          />
        )}

        {tab === 'rooms' && <RoomsWorkspace onCountChange={setRoomSummary} onDirtyChange={setRoomDirty} onBusyChange={setRoomBusy} refreshKey={roomsRefresh} />}
      </div>
    </section>
  );
}

