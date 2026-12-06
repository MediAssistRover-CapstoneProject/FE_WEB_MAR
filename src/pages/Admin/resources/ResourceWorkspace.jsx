import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getSession } from '../../../shared/session/session.js';
import { callBackend } from '../../../features/facility/operationalCatalog.js';
import { watchJob } from '../../../features/operations/jobStream.js';
import { operations, canUse, prepareValue } from '../../../shared/api/contract.js';
import { resources, resourceOperations, actionLabel, recordTitle, recordTimestamp, recordStatus, settingDisplayValue, statusTone } from '../../../features/admin/workspace/workspaceCatalog.js';
import { screenTitles } from '../../../shared/i18n/screenTitles.js';
import { vi } from '../../../shared/i18n/vi.js';
import SchemaFields from './SchemaFields.jsx';
import RecordDetails, { displayValue } from './RecordDetails.jsx';
import ListFilters from './ListFilters.jsx';
import OperationsReport from '../monitoring/OperationsReport.jsx';
import RobotList from '../robotOperations/RobotList.jsx';
import { DataSource, EmptyRecords, JobSteps, RecordSummary, WorkspaceIntro, enhancedSection, resourceHints } from './WorkspaceOverview.jsx';
import { OperationDialog } from './OperationDialog.jsx';
import { unwrap, paths, paramsSchema, sensitiveAction, write } from './resourceFields.js';
import './resources.css';
import './presentation.css';
import './workspaceOverview.css';

const filters = op => op.parameters.filter(p => p.in === 'query' && !['page', 'size'].includes(p.name));
const keyFor = (r, row) => unwrap(row)?.[r.idField];
const robotDetailActions = new Set(['PUT /api/v1/robots/{id}', 'GET /api/v1/robots/{id}/status-history']);

export default function ResourceWorkspace({ section }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const role = getSession()?.account?.role;
  const available = resources.filter(item => item.section === section
    && (!item.adminOnly || role === 'ADMIN') && (!item.staffOnly || role === 'STAFF'));
  const selectedTab = searchParams.get('tab');
  const resource = available.find(item => item.id === selectedTab) || available[0];
  function selectTab(id) {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      next.set('tab', id);
      return next;
    }, { replace: true });
  }
  return <section className="be-workspace" aria-label={screenTitles[section] || vi(section)}>
    <WorkspaceIntro section={section} role={role} />
    {available.length > 1 && <nav className="be-tabs" aria-label="Danh mục chức năng">
      {available.map(item => <button type="button" key={item.id} className={item.id === resource.id ? 'selected' : ''}
        aria-pressed={item.id === resource.id} onClick={() => selectTab(item.id)}>{item.title}</button>)}
    </nav>}
    {resource ? <ResourcePanel key={resource.id} resource={resource} role={role} /> : <p role="status">Tài khoản này không có quyền sử dụng mục này.</p>}
  </section>;
}

function ResourcePanel({ resource, role }) {
  const enhanced = enhancedSection(resource.section);
  const [loadedAt, setLoadedAt] = useState(null);
  const ops = useMemo(() => resourceOperations(resource.id).filter(op => canUse(op, role)), [resource.id, role]);
  const listOp = operations[`GET ${resource.root}`];
  const detailOp = ops.find(op => op.method === 'GET' && op.path.startsWith(resource.root + '/') && /^\{[^}]+\}$/.test(op.path.slice(resource.root.length + 1)));
  const [parent, setParent] = useState({}), [query, setQuery] = useState({}), [applied, setApplied] = useState({}), [page, setPage] = useState(0);
  const [data, setData] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState(null), [detail, setDetail] = useState(null), [detailError, setDetailError] = useState(''), [detailLoading, setDetailLoading] = useState(false);
  const [action, setAction] = useState(null), [live, setLive] = useState(false), [liveStatus, setLiveStatus] = useState('');
  const parentSignature = JSON.stringify(parent), querySignature = JSON.stringify(applied);
  const listPaths = paths(listOp);
  const parentReady = listPaths.every(p => parent[p.name]);
  useEffect(() => {
    setData(null); setError(''); setSelected(null); setDetail(null); setLive(false); setLoadedAt(null); setLoading(false); setDetailLoading(false);
    if (!parentReady) return;
    const controller = new AbortController(); setLoading(true);
    callBackend(listOp.key, { path: parent, query: { ...applied, page, size: 20 } }, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) { setData(value); setLoadedAt(Date.now()); } }).catch(e => { if (e.name !== 'AbortError') setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [listOp.key, parentReady, parentSignature, querySignature, page, revision]);
  const selectedId = selected && keyFor(resource, selected);
  useEffect(() => {
    setDetail(null); setDetailError(''); setDetailLoading(false); setLive(false);
    if (!selected) return;
    if (!detailOp || selectedId == null) { setDetail(selected); return; }
    const controller = new AbortController(); setDetailLoading(true);
    const context = rowPaths(resource, selected, parent);
    callBackend(detailOp.key, { path: context }, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) setDetail(value); }).catch(e => { if (e.name !== 'AbortError') setDetailError(e.message); }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [selected, selectedId, detailOp?.key]);
  useEffect(() => {
    if (!live || resource.id !== 'jobs' || !selectedId) return;
    const controller = new AbortController(); setLiveStatus('Đang kết nối…');
    watchJob(selectedId, { signal: controller.signal, onEvent: event => { setLiveStatus('Đang cập nhật trực tiếp'); if (event.type === 'job-state') setDetail(event.data); } }).then(() => { if (!controller.signal.aborted) { setLiveStatus('Kết nối đã đóng. Bật theo dõi lại để kết nối.'); setLive(false); } }).catch(e => { if (e.name !== 'AbortError') { setLiveStatus(e.message); setLive(false); } });
    return () => controller.abort();
  }, [live, selectedId, resource.id]);
  const rows = Array.isArray(data) ? data : data?.content;
  const singleton = data && !Array.isArray(rows);
  const selectedData = detail || (singleton ? data : null);
  const row = unwrap(selectedData || selected);
  const parentNames = new Set(paths(listOp).map(p => p.name));
  const globalOps = ops.filter(op => op.key !== listOp.key && paths(op).every(p => parentNames.has(p.name)) && (write(op) || op.path !== resource.root));
  const itemOps = ops.filter(op => paths(op).some(p => !parentNames.has(p.name)) && op.key !== detailOp?.key && !op.path.endsWith('/stream'));
  const eligible = op => {
    if (op.path.includes('/confirm-pickup') || op.path.includes('/confirm-delivery')) return false; // Retired for schema 3; use Job step confirmation.
    if (resource.id === 'alerts' && row?.notificationType === 'WORKFLOW_FAILURE' && /\/(acknowledge|resolve|close)$/.test(op.path)) return false;
    if (resource.id === 'workflows' && row?.status !== 'DRAFT' && (['PUT', 'DELETE'].includes(op.method) || /\/(steps|tasks|transitions|publish|validate)$/.test(op.path))) return false;
    if (op.path.endsWith('/submit') && row?.status !== 'DRAFT') return false;
    const step = selectedData?.steps?.find(s => s.jobStepId === selectedData.job?.selectedJobStepId);
    if (op.path.endsWith('/responses')) return step?.status === 'RUNNING' && ['HANDLE_PAYLOAD', 'INTERACT'].includes(step.stepTypeSnapshot) && step.resolvedInputsJson?.action !== 'SPEAK';
    if (op.method === 'POST' && /\/(auth-verifications|qr-challenges|qr-verifications)$/.test(op.path)) return step?.status === 'RUNNING' && step.stepTypeSnapshot === 'AUTHENTICATE';
    return true;
  };
  const open = op => setAction({ op, row: selectedData || selected, bindings: rowPaths(resource, selectedData || selected, parent) });
  const resetFilters = () => { setQuery({}); setApplied({}); setPage(0); setError(''); };
  const hasFilters = Object.values(applied).some(value => value != null && value !== '');
  const dialog = action && <OperationDialog key={action.op.key} {...action} resource={resource} role={role} onClose={() => setAction(null)} onSaved={() => setRevision(v => v + 1)} />;
  if (resource.id === 'robots') {
    const create = globalOps.find(op => op.method === 'POST' && op.path === resource.root);
    const hasNext = data?.totalPages != null ? page + 1 < data.totalPages : rows?.length === 20;
    return <>
      <RobotList robots={rows} loading={loading} error={error} role={role}
        statuses={filters(listOp).find(param => param.name === 'status').schema.enum}
        status={applied.status || ''} onStatusChange={status => { setApplied(status ? { status } : {}); setPage(0); }}
        onReload={() => setRevision(v => v + 1)} onCreate={create && (() => setAction({ op: create, row: null, bindings: {} }))}
        selectedId={selectedId} onSelect={setSelected}
        page={page} totalPages={data?.totalPages} hasNext={hasNext} onPageChange={setPage}>
        {detailError ? <p role="alert" className="be-error">{detailError}</p>
          : detail && detail.robotId === selectedId ? <>
            <details className="robot-info"><summary>Thông tin thiết bị</summary><RecordDetails value={detail} /></details>
            <div className="be-actions" role="group" aria-label="Thao tác với robot">
              {itemOps.filter(op => robotDetailActions.has(op.key)).map(op =>
                <button key={op.key} type="button" onClick={() => open(op)}>{actionLabel(op)}</button>)}
            </div>
          </> : <p role="status">Đang tải chi tiết…</p>}
      </RobotList>
      {dialog}
    </>;
  }
  return <>
    <header className="be-heading"><div><h2>{resource.title}</h2><p>{resourceHints[resource.id] || resource.description || (resource.id === 'retention' ? 'Mỗi mục là một chính sách lưu trữ cho một nhóm dữ liệu, không phải số bản ghi đang lưu.' : `Quản lý dữ liệu và thao tác của ${resource.title.toLowerCase()}.`)}</p></div><div className="be-actions"><button type="button" disabled={loading || !parentReady} onClick={() => setRevision(v => v + 1)}>Tải lại</button>{globalOps.map(op => <button type="button" key={op.key} disabled={!parentReady} className={write(op) ? 'primary' : ''} onClick={() => open(op)}>{actionLabel(op)}</button>)}</div></header>
    {enhanced && <DataSource loading={loading} error={error} loadedAt={loadedAt} total={data?.totalElements ?? rows?.length} parentReady={parentReady} />}
    {listPaths.length > 0 && <div className="be-card"><SchemaFields schema={paramsSchema(listPaths)} value={parent} onChange={next => { setParent(next); setPage(0); }} context={{ role }} /></div>}
    {filters(listOp).length > 0 && <ListFilters resource={resource} schema={paramsSchema(filters(listOp))} value={query} applied={applied} onChange={setQuery} role={role} onApply={() => { try { setApplied(prepareValue(query, paramsSchema(filters(listOp)))); setPage(0); setError(''); } catch (e) { setError(e.message); } }} onReset={() => { setQuery({}); setApplied({}); setPage(0); setError(''); }} />}
    {error && <p className="be-error" role="alert">{error}</p>}
    {loading && <p role="status">Đang tải dữ liệu…</p>}
    {!parentReady && <p className="be-empty">Chọn thông tin ở trên để xem danh sách.</p>}
    {rows && <div className="be-split"><section className="be-card be-record-list"><div className="be-list-head"><strong>{data?.totalElements ?? rows.length} {resource.id === 'retention' ? 'chính sách lưu trữ' : 'kết quả'}</strong>{listOp.parameters.some(p => p.name === 'page') && <span>Trang {page + 1}{data?.totalPages > 0 ? ` / ${data.totalPages}` : ''}</span>}</div>
      {!rows.length && (enhanced ? <EmptyRecords resource={resource} filtered={hasFilters} reset={resetFilters} /> : <p className="be-empty">Chưa có dữ liệu phù hợp.</p>)}
      <div className="be-records">{rows.map((record, index) => { const item = unwrap(record), id = keyFor(resource, record), status = recordStatus(item), date = recordTimestamp(item), reference = item.jobCode || item.requestCode; return <button type="button" key={id == null ? index : `${id}-${index}`} className={selected === record ? 'selected' : ''} aria-pressed={selected === record} onClick={() => setSelected(record)}>
        <span className="be-record-copy"><strong>{recordTitle(item, resource)}</strong>{item.dataset && item.retentionDays != null ? <small>Thời hạn lưu: {item.retentionDays.toLocaleString('vi-VN')} ngày</small> : item.settingKey ? <small>{settingDisplayValue(item) || 'Chưa có giá trị'}</small> : <small>{[item.actorUsername, date && displayValue(date), reference && `Tham chiếu · ${reference.slice(-6)}`].filter(Boolean).join(' · ') || 'Chọn để xem chi tiết'}</small>}</span>
        <span className="be-record-badges">{status != null && status !== '' && <span className={`be-badge be-tone-${statusTone(status)}`}>{displayValue(status)}</span>}{enhanced && typeof item.publicVisible === 'boolean' && <small>{item.publicVisible ? 'Công khai' : 'Nội bộ'}</small>}</span>
      </button>; })}</div>
      {listOp.parameters.some(p => p.name === 'page') && <div className="be-pagination"><button disabled={!page || loading} onClick={() => setPage(p => p - 1)}>Trang trước</button><button disabled={loading || (data.totalPages != null ? page + 1 >= data.totalPages : rows.length < 20)} onClick={() => setPage(p => p + 1)}>Trang sau</button></div>}
    </section><section className="be-card be-record-detail"><h3>{selectedData ? recordTitle(row, resource) : 'Thông tin chi tiết'}</h3>{detailLoading ? <p role="status">Đang tải chi tiết…</p> : detailError ? <p role="alert" className="be-error">{detailError}</p> : selectedData ? <>
      <div className="be-actions">{itemOps.filter(eligible).map(op => <button key={op.key} type="button" className={sensitiveAction(op) ? 'danger' : ''} onClick={() => open(op)}>{actionLabel(op)}</button>)}</div>
      {resource.id === 'alerts' && row?.notificationType === 'WORKFLOW_FAILURE' && row.dataJson?.job_id && <div className="be-instruction"><p>Tiếp nhận cảnh báo không cho robot chạy lại. Xử lý lỗi và chuyển Admin tại công việc; cảnh báo được đóng sau khi đối soát kết thúc job.</p><a className="be-link-button" href={'/admin/live-operations?jobId=' + encodeURIComponent(row.dataJson.job_id)}>Mở công việc để tiếp nhận hoặc chuyển Admin →</a></div>}
      {resource.id === 'jobs' && <div className="be-live"><label className="be-check"><input type="checkbox" checked={live} onChange={e => setLive(e.target.checked)} />Theo dõi trực tiếp</label><small role="status">{liveStatus}</small><JobInstruction detail={selectedData} open={open} /></div>}
      {enhanced ? <><RecordSummary row={row} resource={resource} />{resource.id === 'jobs' && <JobSteps detail={selectedData} />}<details className="be-full-record"><summary>Toàn bộ thông tin bản ghi</summary><RecordDetails value={selectedData} /></details></> : <RecordDetails value={selectedData} />}
    </> : <div className="be-empty"><h3>Chọn một mục trong danh sách</h3><p>Thông tin và các thao tác phù hợp sẽ xuất hiện tại đây.</p></div>}</section></div>}
    {singleton && <section className={resource.id === 'reports' ? '' : 'be-card'}><div className="be-actions">{itemOps.filter(eligible).map(op => <button key={op.key} onClick={() => open(op)}>{actionLabel(op)}</button>)}</div>{resource.id === 'reports' ? <OperationsReport value={data} /> : <RecordDetails value={data} />}</section>}
    {dialog}
  </>;
}

function rowPaths(resource, raw, parent = {}) {
  const row = unwrap(raw);
  const id = row?.[resource.idField];
  const result = { ...parent, ...row, id, [resource.idField]: id };
  if (row?.endpointGroupId) result.groupId = row.endpointGroupId;
  if (row?.hospitalInformationId) result.hospitalId = row.hospitalInformationId;
  if (row?.account?.accountId) result.accountId = row.account.accountId;
  return result;
}
function JobInstruction({ detail, open }) {
  const step = detail.steps?.find(s => s.jobStepId === detail.job?.selectedJobStepId);
  if (!step || step.status !== 'RUNNING') return null;
  const input = step.resolvedInputsJson || {};
  const key = step.stepTypeSnapshot === 'AUTHENTICATE' ? 'POST /api/v1/jobs/{jobId}/auth-verifications' : 'POST /api/v1/job-steps/{id}/responses';
  if (!['AUTHENTICATE', 'HANDLE_PAYLOAD', 'INTERACT'].includes(step.stepTypeSnapshot) || input.action === 'SPEAK') return null;
  return <section className="be-instruction"><h4>Bước đang chờ xác nhận</h4><p>{input.message || input.text || input.prompt_key || step.stepCodeSnapshot}</p>{input.items && <RecordDetails value={input.items} />}<button type="button" onClick={() => open(operations[key])}>Xác nhận bước hiện tại</button></section>;
}
