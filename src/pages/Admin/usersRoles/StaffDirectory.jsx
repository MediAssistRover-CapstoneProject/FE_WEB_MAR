import { ChevronDown, ChevronLeft, ChevronRight, LockKeyhole, Search, UserRoundCheck, UserRoundMinus, UsersRound } from 'lucide-react';
import { staffDisplayName, staffStatus } from '../../../features/admin/staff/staffManagement.js';
import { StaffAvatar, StatusBadge } from './StaffProfile.jsx';

export const PAGE_SIZE = 6;

const metrics = [
  ['TOTAL', 'Tổng nhân viên', UsersRound, 'blue'],
  ['ACTIVE', 'Đang hoạt động', UserRoundCheck, 'green'],
  ['LOCKED', 'Đã khóa', LockKeyhole, 'amber'],
  ['INACTIVE', 'Ngừng hoạt động', UserRoundMinus, 'muted'],
];

export function StaffSummary({ members }) {
  const counts = { TOTAL: members?.length, ACTIVE: 0, LOCKED: 0, INACTIVE: 0 };
  members?.forEach(member => {
    const { key } = staffStatus(member);
    if (key in counts) counts[key]++;
  });
  return <section className="um-metrics" aria-label="Tổng quan toàn bộ nhân viên">
    {metrics.map(([key, label, Icon, tone]) => <div key={key} className={`um-metric um-metric-${tone}`}>
      <span><Icon aria-hidden="true" /></span>
      <div><p>{label}</p><strong>{members ? counts[key] : '—'}</strong></div>
    </div>)}
  </section>;
}

function Pagination({ page, total, onChange }) {
  const count = Math.ceil(total / PAGE_SIZE);
  const start = Math.max(1, Math.min(page - 1, count - 4));
  const numbers = count <= 5 ? Array.from({ length: count }, (_, i) => i)
    : [0, start, start + 1, start + 2, count - 1];
  const first = page * PAGE_SIZE;
  return <footer className="um-pagination">
    <span aria-live="polite">{first + 1}–{Math.min(first + PAGE_SIZE, total)} / {total} nhân viên</span>
    <div role="group" aria-label="Phân trang nhân viên">
      <button aria-label="Trang trước" disabled={page === 0} onClick={() => onChange(page - 1)}><ChevronLeft /></button>
      {numbers.map((index, i) => <span className="um-page-number" key={index}>
        {numbers[i - 1] < index - 1 && <span aria-hidden="true">…</span>}
        <button aria-label={`Trang ${index + 1}`} aria-current={index === page ? 'page' : undefined}
          onClick={() => onChange(index)}>{index + 1}</button>
      </span>)}
      <button aria-label="Trang sau" disabled={page === count - 1} onClick={() => onChange(page + 1)}><ChevronRight /></button>
    </div>
  </footer>;
}

function StaffRow({ member, current, onSelect }) {
  const name = staffDisplayName(member);
  const select = () => onSelect(member.staffProfileId);
  const account = member.account;
  return <tr data-staff-id={member.staffProfileId} className={current ? 'is-selected' : ''}
    onClick={event => { if (!event.target.closest('button')) select(); }}>
    <td>
      <button className="um-person-button" aria-pressed={current} onClick={select}>
        <StaffAvatar member={member} />
        <span><strong>{name}</strong><small>{member.staffCode}</small></span>
      </button>
    </td>
    <td className="um-username">
      <code>{account?.username || '—'}</code>
      {account?.mustChangePassword && <small className="um-password-hint">Cần đổi mật khẩu</small>}
    </td>
    <td className="um-job">
      <strong>{member.departmentCode || 'Chưa phân khoa'}</strong>
      <small>{member.jobTitle || 'Chưa có chức danh'}</small>
    </td>
    <td className="um-status"><StatusBadge member={member} compact /></td>
    <td className="um-open"><button className="um-row-open" aria-label={`Xem hồ sơ ${name}`} onClick={select}><ChevronRight /></button></td>
  </tr>;
}

export default function StaffDirectory({
  members, visible, total, page, selectedId, error, filters, departments,
  onFilter, onClear, onPage, onSelect, directoryRef,
}) {
  const hasFilters = Object.values(filters).some(Boolean);
  return <section ref={directoryRef} tabIndex={-1} className="um-panel um-directory" aria-label="Danh sách nhân viên">
    <header className="um-panel-head">
      <h3><UsersRound aria-hidden="true" />Danh sách nhân viên</h3>
      {hasFilters && <button className="um-text-button" onClick={onClear}>Xóa bộ lọc</button>}
    </header>
    <div className="um-filters">
      <label className="um-search">
        <Search aria-hidden="true" />
        <input type="search" aria-label="Tìm kiếm" placeholder="Tìm tên, mã hoặc email"
          value={filters.search} onChange={e => onFilter('search', e.target.value)} />
      </label>
      <label>
        <select aria-label="Khoa" value={filters.department} onChange={e => onFilter('department', e.target.value)}>
          <option value="">Tất cả khoa</option>
          {departments.map(code => <option key={code} value={code}>{code}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </label>
      <label>
        <select aria-label="Trạng thái" value={filters.status} onChange={e => onFilter('status', e.target.value)}>
          <option value="">Chưa khóa</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="LOCKED">Đã khóa tài khoản</option>
          <option value="INACTIVE">Ngừng hoạt động</option>
        </select>
        <ChevronDown aria-hidden="true" />
      </label>
    </div>
    {members === null ? <div className="um-empty" role="status">
      <UsersRound /><h4>{error ? 'Chưa tải được danh sách' : 'Đang tải nhân viên…'}</h4>
    </div> : !total ? <div className="um-empty" role="status">
      <Search />
      <h4>{members.length ? 'Không có nhân viên phù hợp' : 'Chưa có nhân viên'}</h4>
      <p>{!members.length ? 'Thêm nhân viên đầu tiên để bắt đầu phân ca.'
        : hasFilters ? 'Thử thay đổi từ khóa, khoa hoặc trạng thái.'
        : 'Chọn “Đã khóa tài khoản” trong bộ lọc trạng thái để xem và mở khóa.'}</p>
    </div> : <>
      <table className="um-table">
        <thead><tr>
          <th>Nhân viên</th><th>Tên đăng nhập</th><th>Khoa / Chức danh</th><th>Trạng thái</th>
          <th><span className="um-sr-only">Chi tiết</span></th>
        </tr></thead>
        <tbody>{visible.map(member => <StaffRow key={member.staffProfileId} member={member}
          current={member.staffProfileId === selectedId} onSelect={onSelect} />)}</tbody>
      </table>
      <Pagination page={page} total={total} onChange={onPage} />
    </>}
  </section>;
}
