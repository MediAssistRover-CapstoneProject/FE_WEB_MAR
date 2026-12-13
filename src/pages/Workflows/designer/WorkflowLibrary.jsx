import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import { toast } from '../../../shared/notifications/toast.js';

const symbols = {
  workflow: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/><path d="M6.5 10v5a2.5 2.5 0 0 0 2.5 2.5h5M17.5 14V9A2.5 2.5 0 0 0 15 6.5h-5"/></>,
  package: <path d="m12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5V13"/>,
  navigate: <path d="m21 3-7 18-3-8-8-3 18-7Z"/>,
  server: <><rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.1M7 17.5h.1"/></>,
  device: <path d="M5 17V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v12M2 17h20l-1 3H3l-1-3Z"/>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
  list: <path d="M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5"/>,
  more: <g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></g>,
  copy: <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 1"/></>,
  trash: <path d="M3 6h18M9 6V3h6v3m4 0-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6m5 4v7m4-7v7"/>,
};

function LibraryIcon({ name }) {
  if (!symbols[name]) return <Icon name={name} />;
  return <svg className="pt-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{symbols[name]}</svg>;
}

const serviceIcons = {
  PATROL: 'shield', DELIVERY: 'package', NAVIGATION: 'navigate', GUIDANCE: 'navigate',
  ESCORT: 'route', ROBOT_TEST: 'robot',
};

function WorkflowActions({ workflow, busy, onDelete }) {
  const panelId = useId();
  const trigger = useRef(null);
  const [placement, setPlacement] = useState(null);
  const local = workflow.localEntry?.document;
  const canDeleteServer = !workflow.localOnly && (!local || local.workflow.workflowId);

  useEffect(() => {
    if (!placement) return;
    const dismiss = event => {
      if (!trigger.current?.parentElement.contains(event.target)) setPlacement(null);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [placement]);

  function close() {
    setPlacement(null);
    trigger.current?.focus({ preventScroll: true });
  }

  async function copyCode() {
    close();
    try {
      await navigator.clipboard.writeText(workflow.workflowCode);
      toast.success('Đã sao chép mã quy trình');
    } catch {
      toast.error('Không thể sao chép mã', 'Hãy chọn và sao chép mã quy trình trực tiếp.');
    }
  }

  if (!workflow.workflowCode && !local && !canDeleteServer) return null;
  return (
    <div className="wfl-more"
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setPlacement(null); }}
      onKeyDown={event => { if (event.key === 'Escape' && placement) close(); }}>
      <button type="button" className="wfl-trigger" ref={trigger} disabled={busy}
        aria-label={`Thao tác khác cho ${workflow.workflowName || workflow.workflowCode}`}
        title="Thao tác khác" aria-expanded={!!placement} aria-controls={placement ? panelId : undefined}
        onClick={event => {
          const rect = event.currentTarget.getBoundingClientRect();
          setPlacement(placement ? null : (window.innerHeight - rect.bottom < 160 && rect.top > 260 ? 'above' : 'below'));
        }}>
        <LibraryIcon name="more" />
      </button>
      {placement && (
        <div id={panelId} role="group" aria-label="Thao tác quy trình" className={'wfl-options ' + placement}>
          {workflow.workflowCode && <button type="button" onClick={copyCode}><LibraryIcon name="copy" />Sao chép mã</button>}
          {local && (
            <button type="button" disabled={busy} onClick={() => { close(); onDelete(workflow, local.localId, true); }}>
              <LibraryIcon name="device" />Xóa bản thiết bị
            </button>
          )}
          {canDeleteServer && (
            <button type="button" className="wfl-delete" disabled={busy} onClick={() => { close(); onDelete(workflow, local?.localId); }}>
              <LibraryIcon name="trash" />Xóa quy trình
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function WorkflowRow({ workflow, statusLabels, busy, onOpen, onDelete }) {
  const status = workflow.status || 'DRAFT';
  const icon = serviceIcons[workflow.serviceType] ?? 'workflow';
  const deviceCopy = !!workflow.localEntry?.document.workflow.workflowId;
  const deviceOnly = workflow.localOnly || (workflow.localEntry && !deviceCopy);
  return (
    <article className="wfd-library-card">
      <div className="wfl-identity">
        <span className={'wfl-symbol wfl-' + icon}><LibraryIcon name={icon} /></span>
        <div>
          <h2>{workflow.workflowName || 'Quy trình chưa đặt tên'}</h2>
          {workflow.description && <p title={workflow.description}>{workflow.description}</p>}
        </div>
      </div>
      <div className="wfl-code">
        <code>{workflow.workflowCode}</code>
        {workflow.versionNo != null && <span>Phiên bản {workflow.versionNo}</span>}
      </div>
      <span className={'wfl-status ' + status.toLowerCase()}>{statusLabels[status] ?? status}</span>
      <div className="wfl-location">
        <span><LibraryIcon name={deviceOnly ? 'device' : 'server'} />{workflow.source}</span>
        {deviceCopy && <small><span>Có bản trên </span>thiết bị</small>}
      </div>
      <div className="wfl-actions">
        <button type="button" aria-label="Mở quy trình" disabled={busy} className="wfl-open" onClick={() => onOpen(workflow)}>
          <span>Mở<span className="wfl-open-detail"> quy trình</span></span><Icon name="arrow" />
        </button>
        <WorkflowActions workflow={workflow} busy={busy} onDelete={onDelete} />
      </div>
    </article>
  );
}

function normalize(value) {
  return value.trim().toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
}

export default function WorkflowLibrary({
  workflows, statusLabels, search, statusFilter, loading, busy, view,
  onSearch, onFilter, onOpen, onDelete, onCreate, onView,
}) {
  const library = useRef(null);
  const query = normalize(search);
  const matching = query
    ? workflows.filter(w => normalize(`${w.workflowName || ''} ${w.workflowCode || ''}`).includes(query))
    : workflows;
  const visible = statusFilter ? matching.filter(w => (w.status || 'DRAFT') === statusFilter) : matching;
  const statuses = [['', 'Tất cả'], ...Object.entries(statusLabels)].map(([value, label]) => ({
    value, label, count: value ? matching.filter(w => (w.status || 'DRAFT') === value).length : matching.length,
  }));
  const filtered = !!(search || statusFilter);

  function showFirstMatch() {
    if (library.current.getBoundingClientRect().top < 0) library.current.scrollIntoView({ block: 'start' });
  }

  return (
    <section ref={library} className={'wfl-library wfl-view-' + view} aria-label="Thư viện quy trình" aria-busy={loading}>
      <div className="wfl-toolbar">
        <div className="wfl-filters" role="group" aria-label="Lọc theo trạng thái">
          {statuses.map(({ value, label, count }) => (
            <button type="button" key={value} aria-pressed={value === statusFilter} onClick={() => { showFirstMatch(); onFilter(value); }}>
              {label} <span>{count}</span>
            </button>
          ))}
        </div>
        <label className="wfl-search">
          <Icon name="search" />
          <input type="search" aria-label="Tìm workflow" placeholder="Tìm tên hoặc mã quy trình" value={search}
            onChange={event => { showFirstMatch(); onSearch(event.target.value); }} />
        </label>
        <select aria-label="Lọc trạng thái" value={statusFilter} onChange={event => { showFirstMatch(); onFilter(event.target.value); }}>
          {statuses.map(({ value, label, count }) => <option value={value} key={value}>{label} ({count})</option>)}
        </select>
        <div className="wfl-switch" role="group" aria-label="Kiểu hiển thị">
          {['list', 'grid'].map(mode => {
            const label = mode === 'list' ? 'Dạng danh sách' : 'Dạng lưới';
            return <button key={mode} type="button" title={label} aria-label={label} aria-pressed={view === mode}
              onClick={() => { showFirstMatch(); onView(mode); }}><LibraryIcon name={mode} /></button>;
          })}
        </div>
      </div>
      {loading && <p role="status" className="wfl-loading">Đang tải quy trình…</p>}
      <span className="sr-only" role="status">{visible.length} quy trình</span>
      {visible.length > 0 && (
        <div className="wfl-rows">
          <div className="wfl-columns" aria-hidden="true">
            <span>Quy trình</span><span>Mã và phiên bản</span><span>Trạng thái</span><span>Nơi lưu</span><span>Thao tác</span>
          </div>
          {visible.map(workflow => (
            <WorkflowRow key={`${workflow.source}:${workflow.localEntry?.document.localId ?? workflow.workflowId}`} workflow={workflow}
              statusLabels={statusLabels} busy={busy} onOpen={onOpen} onDelete={onDelete} />
          ))}
        </div>
      )}
      {!loading && !visible.length && (
        <div className="wfl-empty">
          <LibraryIcon name={filtered ? 'search' : 'workflow'} />
          <h2>{filtered ? 'Không tìm thấy quy trình' : 'Chưa có quy trình'}</h2>
          <p>{filtered ? 'Thử tìm theo tên, mã khác hoặc chọn lại trạng thái.' : 'Tạo quy trình đầu tiên để sắp xếp các bước làm việc của robot.'}</p>
          {filtered
            ? <button type="button" onClick={() => { onSearch(''); onFilter(''); }}>Xóa bộ lọc</button>
            : <button type="button" className="primary" disabled={busy} onClick={onCreate}>＋ Tạo quy trình</button>}
        </div>
      )}
    </section>
  );
}
