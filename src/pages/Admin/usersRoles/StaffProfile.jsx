import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUp, Building2, CalendarDays, ContactRound, Ellipsis, IdCard, Info, KeyRound, LockKeyhole,
  LockKeyholeOpen, Mail, Pencil, Phone, UserRound, UserRoundMinus,
} from 'lucide-react';
import { staffActions, staffDisplayName, staffStatus } from '../../../features/admin/staff/staffManagement.js';
import { Dialog } from './StaffDialogs.jsx';
import { StaffFaceReview } from './StaffFaceReview.jsx';

export function StaffAvatar({ member, large = false }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const initials = staffDisplayName(member).trim().split(/\s+/).slice(-2).map(word => word[0]).join('').toLocaleUpperCase('vi');
  return <span className={`um-avatar${large ? ' um-avatar-large' : ''}`} aria-hidden="true">
    {member.url && failedUrl !== member.url
      ? <img src={member.url} alt="" onError={() => setFailedUrl(member.url)} referrerPolicy="no-referrer" />
      : initials}
  </span>;
}

export function StatusBadge({ member, compact = false }) {
  const { key, label, tone } = staffStatus(member);
  const short = { ACTIVE: 'Hoạt động', LOCKED: 'Đã khóa' };
  return <span className={`um-badge um-${tone}`}>{compact ? short[key] || label : label}</span>;
}

const accountActions = [
  ['lock', LockKeyhole, 'Khóa tài khoản'],
  ['unlock', LockKeyholeOpen, 'Mở khóa tài khoản'],
  ['reset', KeyRound, 'Đặt lại mật khẩu'],
  ['deactivate', UserRoundMinus, 'Ngừng hoạt động nhân viên'],
];

function AccountMenu({ allowed, disabled, onAction }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null), root = useRef(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const dismiss = event => { if (!root.current.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  const close = () => {
    setOpen(false);
    trigger.current.focus();
  };
  return <div className="um-account-menu" ref={root}
    onKeyDown={e => { if (open && e.key === 'Escape') close(); }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <button ref={trigger} aria-label="Thao tác tài khoản" title="Thao tác tài khoản" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(value => !value)}><Ellipsis /></button>
    {open && <div id={id} className="um-menu-list" role="group" aria-label="Tùy chọn nhân viên">
      <button onClick={() => { close(); onAction('info'); }}><Info />Thông tin tài khoản</button>
      <Link to="/admin/staff-shifts"><CalendarDays />Quản lý ca trực</Link>
      {accountActions.map(([kind, Icon, text]) => allowed[kind] && <button key={kind}
        className={kind === 'deactivate' ? 'um-danger-text' : undefined}
        disabled={disabled} onClick={() => { close(); onAction(kind); }}><Icon />{text}</button>)}
    </div>}
  </div>;
}

const formatTime = value => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
  : 'Chưa ghi nhận';

function AccountInfo({ member, onClose }) {
  const account = member.account || {};
  return <Dialog title="Thông tin tài khoản" description={staffDisplayName(member)} onClose={onClose}>
    <div className="um-account-info">
      <h3>Thông tin đăng nhập</h3>
      <dl>
        <div><dt>Đăng nhập gần nhất</dt><dd>{formatTime(account.lastLoginAt)}</dd></div>
        <div><dt>Ngày tạo tài khoản</dt><dd>{formatTime(account.createdAt)}</dd></div>
      </dl>
      {account.mustChangePassword && <p className="um-password-hint">Nhân viên cần đổi mật khẩu trong lần đăng nhập tiếp theo.</p>}
      <h3>Vai trò nhân viên</h3>
      <p>Nhân viên thực hiện công việc theo phòng và ca trực được phân công.</p>
      <details>
        <summary>Mã tra cứu</summary>
        <dl>
          <div><dt>Mã tài khoản</dt><dd>{account.accountCode || '—'}</dd></div>
          <div><dt>ID tài khoản</dt><dd>{account.accountId || '—'}</dd></div>
          <div><dt>ID hồ sơ</dt><dd>{member.staffProfileId}</dd></div>
        </dl>
      </details>
    </div>
  </Dialog>;
}

export default function StaffProfile({ member, actorId, loading, error, disabled, onEdit, onAction, onRetry, onBack }) {
  const [showInfo, setShowInfo] = useState(false);
  const account = member?.account || {};
  const allowed = staffActions(member, actorId);
  const ready = member && !loading && !error;
  return <>
    <header className="um-panel-head">
      <h3><ContactRound aria-hidden="true" />Hồ sơ nhân viên</h3>
      <button className="um-back" aria-label="Về danh sách nhân viên" onClick={onBack}><ArrowUp /></button>
      {ready && <AccountMenu allowed={allowed} disabled={disabled}
        onAction={kind => kind === 'info' ? setShowInfo(true) : onAction(kind)} />}
    </header>
    {loading ? <div className="um-empty" role="status">Đang tải hồ sơ…</div>
      : error ? <div className="um-detail-error"><p className="um-notice um-error" role="alert">{error}</p><button onClick={onRetry}>Tải lại hồ sơ</button></div>
      : !member ? <div className="um-empty"><UserRound /><p>Chọn nhân viên để xem hồ sơ.</p></div>
      : <>
        <div className="um-profile">
          <div className="um-profile-cover" />
          <StaffAvatar member={member} large />
          <h4>{staffDisplayName(member)}</h4>
          <div className="um-profile-meta"><span>@{account.username || '—'}</span><StatusBadge member={member} /></div>
        </div>
        <dl className="um-facts">
          {[
            [IdCard, 'Mã nhân viên', member.staffCode],
            [Building2, 'Khoa', member.departmentCode],
            [UserRound, 'Chức danh', member.jobTitle],
            [Mail, 'Email', account.email],
            [Phone, 'Điện thoại', account.phone],
          ].map(([Icon, label, value]) => <div key={label}><dt><Icon aria-hidden="true" />{label}</dt><dd>{value || '—'}</dd></div>)}
        </dl>
        {account.accountId && account.role === 'STAFF' &&
          <StaffFaceReview key={account.accountId} accountId={account.accountId} name={staffDisplayName(member)}
            staffCode={member.staffCode} disabled={disabled} />}
        <div className="um-profile-actions">
          {staffStatus(member).key === 'INACTIVE' ? <>
            <p>Nhân viên đã ngừng hoạt động. Hồ sơ và lịch sử vẫn được giữ lại.</p>
            {allowed.restore && <button disabled={disabled} className="um-primary" onClick={() => onAction('restore')}>Kích hoạt lại nhân viên</button>}
            {account.status === 'LOCKED' && <p>Tài khoản đang khóa. Cần mở khóa trước khi kích hoạt lại.</p>}
          </> : allowed.edit && <button disabled={disabled} className="um-edit" onClick={onEdit}><Pencil />Chỉnh sửa hồ sơ</button>}
        </div>
        {showInfo && <AccountInfo member={member} onClose={() => setShowInfo(false)} />}
      </>}
  </>;
}
