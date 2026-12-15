import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import AdminNotificationLink from '../../../app/layouts/AdminNotificationLink.jsx';
import { toast } from '../../../shared/notifications/toast.js';
import { getSession } from '../../../shared/session/session.js';
import { callBackend, readCatalog } from '../../../shared/api/contractRequest.js';
import { filterStaff, sortStaff, staffError } from '../../../features/admin/staff/staffManagement.js';
import { StaffActionDialog, StaffForm } from './StaffDialogs.jsx';
import StaffDirectory, { PAGE_SIZE, StaffSummary } from './StaffDirectory.jsx';
import StaffProfile from './StaffProfile.jsx';
import './usersRoles.css';

const EMPTY_FILTERS = { search: '', department: '', status: '' };

function goToPanel(ref) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  ref.current?.focus({ preventScroll: true });
  ref.current?.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'start' });
}

export default function UsersRolesPage() {
  const actor = getSession()?.account;
  if (actor?.role !== 'ADMIN') return <section className="um-page">
    <div className="um-empty">
      <ShieldCheck /><h2>Chỉ quản trị viên được quản lý nhân viên</h2>
      <p>Liên hệ quản trị viên nếu cần điều chỉnh hồ sơ hoặc tài khoản.</p>
    </div>
  </section>;
  return <StaffManagement actorId={actor.accountId} />;
}

function StaffManagement({ actorId }) {
  const [members, setMembers] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [loadedAt, setLoadedAt] = useState(null);
  const [revision, setRevision] = useState(0);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState(null);
  const [detail, setDetail] = useState(null);
  const [dialog, setDialog] = useState(null);
  const detailRef = useRef(null), directoryRef = useRef(null);

  const selectMember = id => {
    setSelection(id);
    if (window.matchMedia('(max-width: 950px)').matches) goToPanel(detailRef);
  };
  const refresh = () => setRevision(value => value + 1);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    readCatalog('GET /api/v1/admin/staff', { signal, pageSize: 20, query: { includeDeleted: true } }).then(rows => {
      if (signal.aborted) return;
      setMembers(sortStaff(rows));
      setLoadedAt(new Date().toLocaleString('vi-VN'));
      setError('');
    }).catch(cause => {
      if (!signal.aborted) setError(staffError(cause));
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);

  const filtered = useMemo(() => filterStaff(members || [], filters), [members, filters]);
  const safePage = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
  const visible = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const selectedId = visible.some(row => row.staffProfileId === selection) ? selection : visible[0]?.staffProfileId;
  const departments = useMemo(() => [...new Set((members || []).map(row => row.departmentCode).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'vi')), [members]);

  // Only expose actions and load photo review for the current, confirmed profile.
  const current = detail?.id === selectedId && detail?.revision === revision ? detail : null;
  const selected = current?.member;
  useEffect(() => {
    setDetail(null);
    if (!selectedId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const request = { path: { id: selectedId }, query: { includeDeleted: true } };
    callBackend('GET /api/v1/admin/staff/{id}', request, { signal }).then(member => {
      if (signal.aborted) return;
      setDetail({ id: selectedId, revision, member });
      setMembers(previous => sortStaff(previous.map(row => row.staffProfileId === member.staffProfileId ? member : row)));
    }).catch(cause => {
      if (!signal.aborted) setDetail({ id: selectedId, revision, error: staffError(cause) });
    });
    return () => controller.abort();
  }, [selectedId, revision]);

  const changePage = value => {
    if (value === safePage) return;
    setPage(value);
    setSelection(null);
  };
  const changeFilter = (key, value) => {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(0);
  };
  const saved = (member, message, created) => {
    setDialog(null);
    toast.success(message, created ? 'Nhân viên cần đổi mật khẩu trong lần đăng nhập đầu tiên.' : undefined);
    const next = sortStaff([...(members || []).filter(row => row.staffProfileId !== member.staffProfileId), member]);
    setMembers(next);
    setSelection(member.staffProfileId);
    // Keep the updated profile visible even if its new state no longer matches the filter.
    const remainingFilters = { ...filters, status: '' };
    const nextFilters = created || !filterStaff([member], remainingFilters).length ? EMPTY_FILTERS : remainingFilters;
    const nextFiltered = filterStaff(next, nextFilters);
    setFilters(nextFilters);
    setPage(Math.max(0, Math.floor(nextFiltered.findIndex(row => row.staffProfileId === member.staffProfileId) / PAGE_SIZE)));
    refresh();
  };
  const canManage = !loading && !error && !!selected;
  return <section className="um-page" aria-label="Quản lý nhân viên">
    <header className="um-hero">
      <div>
        <h1>Quản lý nhân viên</h1>
        <p>Quản lý hồ sơ và tài khoản của nhân viên bệnh viện.</p>
      </div>
      <div className="um-header-actions">
        <button disabled={loading} aria-label="Tải lại" onClick={refresh}
          title={loadedAt ? `Cập nhật lúc ${loadedAt}` : 'Tải lại'}>
          <RefreshCw className={loading ? 'is-loading' : ''} /><span>{loading ? 'Đang tải…' : 'Tải lại'}</span>
        </button>
        <button className="um-primary" disabled={loading || !!error || members === null}
          onClick={() => setDialog({ kind: 'create' })}><Plus />Thêm nhân viên</button>
        <AdminNotificationLink />
      </div>
    </header>
    {error && <div className="um-notice um-error" role="alert">
      <span>{error}{members !== null && ' Đang hiển thị dữ liệu lần tải trước. Hãy tải lại trước khi thao tác.'}</span>
      <button onClick={refresh}>Thử lại</button>
    </div>}
    <StaffSummary members={members} />
    <div className="um-layout">
      <StaffDirectory directoryRef={directoryRef} members={members} visible={visible} total={filtered.length}
        page={safePage} selectedId={selectedId} error={error} filters={filters} departments={departments}
        onFilter={changeFilter} onClear={() => { setFilters(EMPTY_FILTERS); setPage(0); }}
        onPage={changePage} onSelect={selectMember} />
      <aside ref={detailRef} tabIndex={-1} className="um-panel um-detail" aria-label="Hồ sơ nhân viên">
        <StaffProfile key={selectedId} member={selected} actorId={actorId}
          loading={!!selectedId && !current} error={current?.error} disabled={!canManage} onRetry={refresh}
          onBack={() => goToPanel(directoryRef)} onEdit={() => setDialog({ kind: 'edit', member: selected })}
          onAction={kind => setDialog({ kind, member: selected })} />
      </aside>
    </div>
    {dialog?.kind === 'create' || dialog?.kind === 'edit'
      ? <StaffForm member={dialog.member} actorId={actorId} onClose={() => setDialog(null)} onSaved={saved} onRefresh={refresh} />
      : dialog && <StaffActionDialog action={dialog} actorId={actorId} onClose={() => setDialog(null)} onSaved={saved} onRefresh={refresh} />}
  </section>;
}
