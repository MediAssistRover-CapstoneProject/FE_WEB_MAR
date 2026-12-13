import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import AdminNotificationLink from '../../app/layouts/AdminNotificationLink.jsx';
import { Icon } from '../../shared/ui/WorkspaceControls.jsx';
import { workflowApi } from '../../features/workflows/workflowApi.js';
import { facilityApi, allFacilityPages } from '../../features/facility/facilityApi.js';
import { API_BASE_URL } from '../../shared/api/client.js';
import { toast } from '../../shared/notifications/toast.js';
import { getSession } from '../../shared/session/session.js';
import { loadAllPages } from '../../features/workflows/patrolWorkflowModel.js';
import { readLocalDesigns } from '../../features/workflows/localPatrolDesign.js';
import { copy, newDocument, fromDetail, fingerprint, validateDocument, convertLocal } from '../../features/workflows/designer/designerModel.js';
import { designerStorageKey, readDrafts, writeDraft, deleteDraft, deleteWorkflowDrafts } from '../../features/workflows/designer/designerStorage.js';
import { saveDesign, publishDesign } from '../../features/workflows/designer/designerService.js';
import { rebuildQrDeliveryDraft, QR_DELIVERY_DRAFT_NOTICE } from '../../features/workflows/designer/qrDeliveryDraft.js';
import { ensureServoDemoDraft } from '../../features/workflows/designer/servoDemoDraft.js';
import DesignerInspector from './designer/DesignerInspector.jsx';
import WorkflowCanvas from './designer/WorkflowCanvas.jsx';
import WorkflowLibrary from './designer/WorkflowLibrary.jsx';
import { WorkflowEditorToolbar, WorkflowValidation } from './designer/WorkflowEditorControls.jsx';
import InputPreview from './designer/InputPreview.jsx';
import DeleteStepDialog from './designer/DeleteStepDialog.jsx';
import DeleteWorkflowDialog from './designer/DeleteWorkflowDialog.jsx';
import ApplyQrDeliveryDialog from './designer/ApplyQrDeliveryDialog.jsx';
import './designer/workflowDesigner.css';
import './designer/workflowLibrary.css';

const statuses = { PUBLISHED: 'Đã xuất bản', DRAFT: 'Bản nháp', VALIDATED: 'Đã kiểm tra', ARCHIVED: 'Đã ngừng' };
const actionFailureTitles = {
  'Lưu lên máy chủ': 'Không thể lưu quy trình',
  'Kiểm tra': 'Không thể kiểm tra quy trình',
  'Publish': 'Không thể phát hành quy trình',
  'Tạo phiên bản mới': 'Không thể tạo phiên bản',
  'Ngừng sử dụng': 'Không thể ngừng quy trình',
};
export default function WorkflowDesignerPage({ sidebar }) {
  const [params, setParams] = useSearchParams();
  const storageKey = designerStorageKey(API_BASE_URL, getSession()?.account);
  const [entry, setEntry] = useState(null), current = useRef(null);
  const [remote, setRemote] = useState([]), [drafts, setDrafts] = useState([]), [legacy, setLegacy] = useState([]);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(''), busyRef = useRef(false);
  const [error, setError] = useState(''), [storageError, setStorageError] = useState('');
  const [search, setSearch] = useState(''), [statusFilter, setStatusFilter] = useState('');
  const [libraryView, setLibraryView] = useState('list');
  const [selectedNode, setSelectedNode] = useState(null), [selectedEdge, setSelectedEdge] = useState(null);
  const [errors, setErrors] = useState([]), [preview, setPreview] = useState(false), [savedAt, setSavedAt] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [qrDraftConfirmOpen, setQrDraftConfirmOpen] = useState(false);
  const [workflowDeleteTarget, setWorkflowDeleteTarget] = useState(null);
  const [catalog, setCatalog] = useState({ maps: [], endpoints: [], rooms: [] }), [catalogError, setCatalogError] = useState(''), [catalogLoading, setCatalogLoading] = useState(true), [catalogRevision, setCatalogRevision] = useState(0);
  const past = useRef([]), future = useRef([]), openToken = useRef(0), lastRequested = useRef(null), [historyTick, setHistoryTick] = useState(0);
  const document = entry?.document;
  const serverStatus = document?.workflow.status ?? 'DRAFT';
  const immutable = ['PUBLISHED', 'ARCHIVED'].includes(serverStatus) || !!document?.legacyLocal || !!document?.readOnlyReasons?.length;
  const readOnly = immutable || !!busy;
  const synced = !!entry?.syncFingerprint && document && entry.syncFingerprint === fingerprint(document);
  const runtimeNotice = document?.workflow.inputUiJson?.deliveryDraft?.runtimeReady === false ? QR_DELIVERY_DRAFT_NOTICE : '';
  const validated = synced && serverStatus === 'VALIDATED' && !runtimeNotice;
  function assign(value) { current.current = value; setEntry(value); }
  function select(nodeId, edgeId) { setSelectedNode(nodeId); setSelectedEdge(edgeId); }
  function resetHistory() { past.current = []; future.current = []; setHistoryTick(t => t + 1); select(null, null); setErrors([]); setDeleteTarget(null); }
  function recordHistory() { if (!current.current || readOnly) return; past.current = [...past.current.slice(-79), copy(current.current.document)]; future.current = []; setHistoryTick(t => t + 1); }
  function change(update, record = true) {
    if (!current.current || readOnly) return;
    const previous = current.current.document, next = typeof update === 'function' ? update(previous) : update;
    if (next === previous) return;
    if (record) recordHistory();
    assign({ ...current.current, document: next, syncFingerprint: null }); setErrors([]);
  }
  function undo() {
    if (!past.current.length || readOnly) return;
    future.current.push(copy(current.current.document)); const next = past.current.pop();
    assign({ ...current.current, document: next, syncFingerprint: null }); select(null, null); setErrors([]); setHistoryTick(t => t + 1);
  }
  function redo() {
    if (!future.current.length || readOnly) return;
    past.current.push(copy(current.current.document)); const next = future.current.pop();
    assign({ ...current.current, document: next, syncFingerprint: null }); select(null, null); setErrors([]); setHistoryTick(t => t + 1);
  }
  function persist(value, explicit = false) {
    try {
      const saved = writeDraft(localStorage, storageKey, value);
      setDrafts(readDrafts(localStorage, storageKey)); setSavedAt(saved.savedAt); setStorageError('');
      if (explicit) toast.success('Đã lưu bản thiết kế trên thiết bị này.');
      return true;
    } catch (e) {
      if (explicit) toast.error('Không lưu được trên thiết bị', e.message);
      else setStorageError('Không lưu được trên thiết bị: ' + e.message);
      return false;
    }
  }
  async function reload() {
    setLoading(true);
    try { ensureServoDemoDraft(localStorage, storageKey); setDrafts(readDrafts(localStorage, storageKey)); } catch (e) { setStorageError(e.message); }
    try { setLegacy(readLocalDesigns()); } catch (e) { setError(e.message); }
    try { setRemote(await loadAllPages(workflowApi.list)); } catch (e) { setError('Không tải được danh sách máy chủ: ' + e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { reload(); }, [storageKey]);
  useEffect(() => {
    let active = true; setCatalogLoading(true); setCatalogError('');
    Promise.all([allFacilityPages(facilityApi.listMaps), allFacilityPages(facilityApi.listEndpoints), allFacilityPages(facilityApi.listRooms)]).then(([maps, endpoints, rooms]) => { if (active) setCatalog({ maps, endpoints, rooms }); }).catch(e => { if (active) setCatalogError(e.message); }).finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, [catalogRevision]);
  useEffect(() => {
    if (!entry || immutable || busy) return;
    const timer = setTimeout(() => persist(entry), 650);
    return () => clearTimeout(timer);
  }, [entry, immutable, busy, storageKey]);
  useEffect(() => {
    const guard = event => {
      if (!current.current || immutable) return;
      try { writeDraft(localStorage, storageKey, current.current); }
      catch { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', guard); return () => window.removeEventListener('beforeunload', guard);
  }, [storageKey, immutable]);
  useEffect(() => () => {
    // Flush the latest edit when a sidebar route unmounts the editor before its debounce.
    const value = current.current;
    if (value && !value.document.legacyLocal) try { writeDraft(localStorage, storageKey, value); } catch { /* Existing storage errors remain visible while mounted. */ }
  }, [storageKey]);
  useEffect(() => {
    const keydown = event => {
      if (!current.current || busyRef.current || ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.target.isContentEditable || preview || deleteTarget || workflowDeleteTarget || qrDraftConfirmOpen) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
      if (event.key === 'Delete' || event.key === 'Backspace') { if (selectedEdge) remove('edge', selectedEdge); else if (selectedNode && selectedNode !== 'start') remove('node', selectedNode); }
    };
    window.addEventListener('keydown', keydown); return () => window.removeEventListener('keydown', keydown);
  }, [selectedNode, selectedEdge, readOnly, preview, deleteTarget, workflowDeleteTarget, qrDraftConfirmOpen, historyTick]);
  async function openDefinition(definition, preferLocal = true) {
    const token = ++openToken.current; setError(''); setBusy('Đang mở…'); busyRef.current = true;
    try {
      let saved;
      try { saved = preferLocal && readDrafts(localStorage, storageKey).find(d => d.document.localId === definition.workflowId || d.document.workflow.workflowId === definition.workflowId); }
      catch (e) { setStorageError(e.message); }
      const local = legacy.find(d => d.workflow.workflowId === definition.workflowId);
      const detail = saved ? null : local ?? await workflowApi.get(definition.workflowId);
      if (token !== openToken.current) return;
      if (saved) { setSavedAt(saved.savedAt); toast.info('Đã khôi phục bản trên thiết bị', 'Lưu và kiểm tra lại trước khi phát hành.'); assign({ ...copy(saved), syncFingerprint: null }); }
      else { const next = fromDetail(detail); assign({ document: next, syncFingerprint: detail.workflow.localOnly ? null : fingerprint(next) }); setSavedAt(''); }
      resetHistory();
    } catch (e) { setError(e.message); }
    finally { if (token === openToken.current) { setBusy(''); busyRef.current = false; } }
  }
  const requestedId = params.get('workflowId');
  useEffect(() => { if (!requestedId) lastRequested.current = null; else if (!loading && lastRequested.current !== requestedId) { lastRequested.current = requestedId; openDefinition({ workflowId: requestedId }); } }, [requestedId, loading]);
  function createNew() { if (busyRef.current) return; ++openToken.current; assign({ document: newDocument(), syncFingerprint: null }); resetHistory(); setError(''); setSavedAt(''); if (requestedId) setParams({}); toast.success('Đã tạo bản nháp'); }
  function applyQrDeliveryDraft() {
    if (readOnly) return;
    change(rebuildQrDeliveryDraft(current.current.document));
    setQrDraftConfirmOpen(false);
    select(null, null); setError('');
    if (persist(current.current)) toast.success('Đã dựng lại quy trình giao hàng QR', 'Đã lưu 10 bước nhận và giao hàng.');
  }
  function remove(kind, id) {
    if (readOnly || !current.current || kind === 'node' && id === 'start') return;
    if (kind === 'node') {
      const node = current.current.document.nodes.find(n => n.id === id);
      if (node) setDeleteTarget({ node, localId: current.current.document.localId, connectionCount: current.current.document.edges.filter(e => e.source === id || e.target === id).length });
      return;
    }
    deleteElement(kind, id);
  }
  function deleteElement(kind, id) {
    if (readOnly || !current.current || kind === 'node' && id === 'start') return;
    change(d => { const next = copy(d); next.edges = next.edges.filter(e => kind === 'edge' ? e.id !== id : e.source !== id && e.target !== id); if (kind === 'node') { next.nodes = next.nodes.filter(n => n.id !== id); for (const key of Object.keys(next.invalidJson ?? {})) if (key.startsWith(id + ':')) delete next.invalidJson[key]; } return next; }); select(null, null);
  }
  function confirmDelete() {
    if (deleteTarget && current.current?.document.localId === deleteTarget.localId) deleteElement('node', deleteTarget.node.id);
    setDeleteTarget(null);
  }
  function requestWorkflowDelete(workflow, localId, deviceOnly = false) {
    if (busyRef.current || workflow.localOnly) return;
    setWorkflowDeleteTarget({ ...workflow, localId, serverId: deviceOnly ? null : workflow.workflowId });
  }
  async function confirmWorkflowDelete() {
    if (!workflowDeleteTarget || busyRef.current) return;
    const target = workflowDeleteTarget;
    busyRef.current = true; setBusy('Đang xóa…'); setError('');
    try {
      if (target.serverId) await workflowApi.forceDelete(target.serverId);
      if (target.serverId) setRemote(items => items.filter(w => w.workflowId !== target.serverId));
      try {
        if (target.serverId) setDrafts(deleteWorkflowDrafts(localStorage, storageKey, target.serverId));
        else { deleteDraft(localStorage, storageKey, target.localId); setDrafts(readDrafts(localStorage, storageKey)); }
        setStorageError('');
      } catch (e) {
        if (!target.serverId) throw e;
        setDrafts(items => items.filter(d => d.document.workflow.workflowId !== target.serverId));
        setStorageError('Đã xóa trên máy chủ nhưng chưa dọn được bản thiết bị: ' + e.message);
      }
      // Clear the editor before releasing busy so autosave/unmount cannot restore a deleted workflow.
      if (current.current && (target.serverId ? current.current.document.workflow.workflowId === target.serverId : current.current.document.localId === target.localId)) {
        ++openToken.current; assign(null); resetHistory(); setPreview(false); setSavedAt(''); setParams({});
      }
      setWorkflowDeleteTarget(null);
      toast.success(target.serverId ? 'Đã xóa quy trình' : 'Đã xóa bản thiết bị', target.workflowName);
    } catch (e) { toast.error('Không thể xóa quy trình', e.message); }
    finally { busyRef.current = false; setBusy(''); }
  }
  async function run(action) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(action); setError('');
    try { await actionHandlers[action](); }
    catch (e) { toast.error(actionFailureTitles[action], e.message); }
    finally { busyRef.current = false; setBusy(''); }
  }
  async function saveRemote() {
    const value = current.current;
    if (!value || immutable) throw new Error('Bản này chỉ được xem. Tạo phiên bản hoặc bản chuyển đổi trước.');
    const issues = validateDocument(value.document, catalogError || catalogLoading ? null : catalog);
    setErrors(issues);
    if (issues.length) { select(issues[0].nodeId ?? null, issues[0].edgeId ?? null); throw new Error('Cần sửa các lỗi trong bản thiết kế trước khi lưu máy chủ.'); }
    // Invalidate before either transaction, including network/partial failures.
    const pending = { ...value, syncFingerprint: null }; assign(pending); persist(pending);
    try {
      const saved = await saveDesign(value.document, workflowApi);
      assign(saved); persist(saved); return saved;
    } catch (e) { assign(pending); persist(pending); throw new Error('Chưa đồng bộ đầy đủ lên máy chủ. Bản thiết kế được giữ trên thiết bị; cần lưu lại trước khi publish. ' + e.message); }
  }
  const actionHandlers = {
    'Lưu lên máy chủ': async () => { await saveRemote(); toast.success('Đã lưu quy trình lên máy chủ'); },
    'Kiểm tra': async () => {
      const saved = await saveRemote();
      const result = await workflowApi.validate(saved.document.workflow.workflowId);
      const next = { ...saved, document: { ...saved.document, workflow: { ...saved.document.workflow, status: result.status, definitionHash: result.definitionHash } } };
      next.syncFingerprint = fingerprint(next.document); assign(next); persist(next);
      if (saved.document.workflow.inputUiJson?.deliveryDraft?.runtimeReady === false) toast.warning('Đã kiểm tra cấu trúc', 'Bản giao hàng QR còn cần cấu hình.');
      else if (result.warnings?.length) toast.warning('Đã kiểm tra quy trình', result.warnings.join(' · '));
      else toast.success('Đã kiểm tra quy trình', 'Có thể phát hành.');
    },
    'Publish': async () => { if (current.current.document.workflow.inputUiJson?.deliveryDraft?.runtimeReady === false) throw new Error(QR_DELIVERY_DRAFT_NOTICE); const workflow = await publishDesign(current.current, workflowApi); const next = { ...current.current, document: { ...current.current.document, workflow: { ...current.current.document.workflow, ...workflow } } }; next.syncFingerprint = fingerprint(next.document); assign(next); persist(next); toast.success('Đã phát hành quy trình'); await reload(); },
    'Tạo phiên bản mới': async () => { const detail = await workflowApi.clone(current.current.document.workflow.workflowId, {}); const next = fromDetail(detail); assign({ document: next, syncFingerprint: fingerprint(next) }); resetHistory(); toast.success('Đã tạo phiên bản mới'); },
    'Ngừng sử dụng': async () => { const workflow = await workflowApi.archive(current.current.document.workflow.workflowId); const next = { ...current.current, document: { ...current.current.document, workflow: { ...current.current.document.workflow, ...workflow } } }; assign(next); persist(next); toast.success('Đã ngừng nhận nhiệm vụ mới'); await reload(); },
  };
  function backToLibrary() { if (entry && !immutable && !persist(current.current)) return; ++openToken.current; assign(null); resetHistory(); setParams({}); reload(); }
  function convert() { const next = convertLocal(current.current.document); assign({ document: next, syncFingerprint: null }); resetHistory(); if (persist(current.current)) toast.success('Đã tạo bản sao dùng biến điểm đến'); }
  const library = [
    ...drafts.map(d => ({ ...d.document.workflow, workflowId: d.document.workflow.workflowId ?? d.document.localId, localEntry: d, source: d.document.workflow.workflowId ? 'Máy chủ' : 'Thiết bị', savedAt: d.savedAt })),
    ...remote.filter(w => !drafts.some(d => d.document.workflow.workflowId === w.workflowId)).map(w => ({ ...w, source: 'Máy chủ' })),
    ...legacy.map(d => ({ ...d.workflow, source: 'Tuần tra cục bộ' })),
  ];
  function openLibraryWorkflow(workflow) {
    if (workflow.localEntry && !workflow.localEntry.document.workflow.workflowId) {
      assign(copy(workflow.localEntry));
      resetHistory();
      setSavedAt(workflow.localEntry.savedAt);
      setError('');
    } else {
      openDefinition(workflow);
    }
  }

  return (
    <div className="wfd-page">
      {sidebar}
      <main className={document ? 'wfd-main' : 'wfd-main wfd-library-page'}>
        <header className="wfd-page-header">
          <div>
            {document ? <small>AUTOMATION STUDIO</small> : (
              <div className="wfl-path">Tự động hóa <Icon name="chevron" /> Thư viện</div>
            )}
            <h1>{document ? document.workflow.workflowName : 'Thiết kế quy trình'}</h1>
            {document && <p>{document.workflow.workflowCode} · Phiên bản {document.workflow.versionNo}</p>}
          </div>
          <div className="wfd-header-actions">
            {document ? (
              <>
                <button disabled={!!busy} onClick={backToLibrary}>← Thư viện</button>
                {!document.legacyLocal && (
                  <button disabled={!!busy} onClick={() => requestWorkflowDelete(document.workflow, document.localId)}>
                    {document.workflow.workflowId ? 'Xóa quy trình' : 'Xóa bản thiết bị'}
                  </button>
                )}
              </>
            ) : (
              <>
                <button type="button" className="wfl-refresh" aria-label="Tải lại" title="Tải lại" disabled={loading || !!busy}
                  onClick={() => { setError(''); reload(); }}>
                  <Icon name="refresh" /><span>Tải lại</span>
                </button>
                <button type="button" className="primary" aria-label="＋ Tạo quy trình" disabled={!!busy} onClick={createNew}>
                  <Icon name="plus" /> Tạo quy trình
                </button>
              </>
            )}
            <AdminNotificationLink />
          </div>
        </header>

        {error && (
          <div role="alert" className="wfd-banner error">
            {error}<button aria-label="Đóng thông báo lỗi" onClick={() => setError('')}>×</button>
          </div>
        )}
        {storageError && <div role="alert" className="wfd-banner error">{storageError}</div>}

        {document ? (
          <>
            <WorkflowEditorToolbar
              status={serverStatus}
              statusLabel={statuses[serverStatus] ?? serverStatus}
              busy={busy}
              synced={synced}
              savedAt={savedAt}
              immutable={immutable}
              validated={validated}
              legacyLocal={document.legacyLocal}
              onShowInfo={() => select(null, null)}
              onPreview={() => setPreview(true)}
              onQrDraft={() => setQrDraftConfirmOpen(true)}
              onSaveLocal={() => persist(current.current, true)}
              onRun={run}
              onConvert={convert}
            />
            {document.legacyLocal && (
              <div className="wfd-banner warning">Bản tuần tra cục bộ được giữ nguyên để xem và mô phỏng. Tạo bản chuyển đổi để khai báo điểm đến dùng trên máy chủ.</div>
            )}
            {runtimeNotice && <div role="status" className="wfd-banner warning">{runtimeNotice}</div>}

            <div className="wfd-studio" aria-busy={!!busy}>
              <WorkflowCanvas
                key={document.localId}
                document={document}
                change={change}
                recordHistory={recordHistory}
                readOnly={readOnly}
                errors={errors}
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                onSelect={select}
                onDelete={remove}
                undo={undo}
                redo={redo}
                canUndo={!!past.current.length}
                canRedo={!!future.current.length}
              />
              <DesignerInspector
                key={selectedNode ?? selectedEdge ?? 'workflow'}
                document={document}
                selectedNode={selectedNode}
                selectedEdge={selectedEdge}
                change={change}
                readOnly={readOnly}
                onDelete={remove}
                onError={setError}
                catalog={catalog}
              />
            </div>
            <WorkflowValidation issues={errors} onSelect={select} />
            {preview && (
              <InputPreview
                document={document}
                catalog={catalog}
                catalogError={catalogError}
                loading={catalogLoading}
                onRetry={() => setCatalogRevision(value => value + 1)}
                onClose={() => setPreview(false)}
              />
            )}
          </>
        ) : (
          <WorkflowLibrary
            workflows={library}
            view={libraryView}
            onView={setLibraryView}
            statusLabels={statuses}
            search={search}
            statusFilter={statusFilter}
            loading={loading}
            busy={!!busy}
            onSearch={setSearch}
            onFilter={setStatusFilter}
            onOpen={openLibraryWorkflow}
            onDelete={requestWorkflowDelete}
            onCreate={createNew}
          />
        )}

        {qrDraftConfirmOpen && (
          <ApplyQrDeliveryDialog onCancel={() => setQrDraftConfirmOpen(false)} onConfirm={applyQrDeliveryDraft} />
        )}
        {workflowDeleteTarget && (
          <DeleteWorkflowDialog
            target={workflowDeleteTarget}
            busy={!!busy}
            onCancel={() => setWorkflowDeleteTarget(null)}
            onConfirm={confirmWorkflowDelete}
          />
        )}
        {deleteTarget && (
          <DeleteStepDialog
            node={deleteTarget.node}
            connectionCount={deleteTarget.connectionCount}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={confirmDelete}
          />
        )}
      </main>
    </div>
  );
}
