import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { getSession } from '../../../shared/session/session.js';
import { API_BASE_URL } from '../../../shared/api/client.js';
import { Button, Empty, Icon } from '../../../shared/ui/WorkspaceControls.jsx';
import { allFacilityPages, facilityApi } from '../../../features/facility/facilityApi.js';
import { allPatrolPages, loadPatrolWorkflows, patrolApi } from '../../../features/patrol/patrolApi.js';
import { patrolTemplateCount } from '../../../features/patrol/patrolModel.js';
import CreatePatrolRoute, { readPatrolRun } from './CreatePatrolRoute.jsx';
import PublishPatrolRoute from './PublishPatrolRoute.jsx';
import { RouteLibrary } from './PatrolPlanningPanels.jsx';
import PatrolOperations from './PatrolOperations.jsx';
import PatrolTemplateLauncher from './PatrolTemplateLauncher.jsx';
import SavedPatrolRouteDetail from './SavedPatrolRouteDetail.jsx';
import './patrolWorkspace.css';
import './patrolRedesign.css';

const blankCatalog = { savedRoutes: [], workflows: [], published: [], templates: [], robots: [], maps: [], endpoints: [], zones: [], groups: [], members: [], rooms: [] };
const views = [
  { id: 'routes', label: 'Tuyến tuần tra', icon: 'route', description: 'Lưu tuyến theo tên, chọn tuyến để chạy ngay hoặc đặt lịch cho robot.' },
  { id: 'schedules', label: 'Lịch tuần tra', icon: 'calendar', description: 'Theo dõi giờ chạy và quản lý các lịch tuần tra theo giờ Việt Nam.' },
  { id: 'queue', label: 'Hàng đợi', icon: 'robot', description: 'Theo dõi tiến độ robot và xử lý các lượt tuần tra.' },
];
export default function PatrolPage() {
  const session = getSession();
  if (session?.account?.role !== 'ADMIN') return <section className="pt-page"><Empty title="Quản lý tuần tra dành cho quản trị viên" action={<Link to="/admin/live-operations">Mở vận hành trực tiếp →</Link>}>Theo dõi các nhiệm vụ của bạn trong trang vận hành.</Empty></section>;
  return <PatrolWorkspace key={`${API_BASE_URL}:${session.account.accountId}`} session={session}/>;
}

function PatrolWorkspace({ session }) {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const [creating, setCreating] = useState(null), [revision, setRevision] = useState(0);
  const [catalog, setCatalog] = useState(blankCatalog), [loading, setLoading] = useState(true), [routeError, setRouteError] = useState('');
  const [loadingSaved, setLoadingSaved] = useState(true), [savedError, setSavedError] = useState('');
  const [loadingResources, setLoadingResources] = useState(true), [resourceError, setResourceError] = useState('');
  const [search, setSearch] = useState(''), [mapFilter, setMapFilter] = useState(''), [notice, setNotice] = useState('');
  const templateStorageKey = `mediassist.patrol.template-run.v1:${API_BASE_URL}:${session.account.accountId}`;
  const [pendingTemplate, setPendingTemplate] = useState(() => readPatrolRun(templateStorageKey));
  const [createdJobId, setCreatedJobId] = useState('');
  const requestedId = params.get('workflowId') || '';
  const requestedRouteId = params.get('routeId') || '';
  const requestedView = params.get('view');
  const activeView = views.find(item => item.id === (requestedView || (hash === '#patrol-queue' ? 'queue' : 'routes'))) || views[0];
  const view = activeView.id;
  const writable = session.mode !== 'demo';
  const refresh = () => setRevision(value => value + 1);

  function locationFor(nextView, id = requestedId, routeId = requestedRouteId) {
    const next = new URLSearchParams(params);
    if (nextView === 'routes') next.delete('view'); else next.set('view', nextView);
    if (routeId) next.set('routeId', routeId); else next.delete('routeId');
    if (!routeId && id) next.set('workflowId', id); else next.delete('workflowId');
    return next;
  }
  const selectRoute = entry => setParams(locationFor('routes', entry.workflow?.workflowId, entry.saved?.routeId || ''), { replace: true });
  useEffect(() => {
    if (requestedView && !views.some(item => item.id === requestedView)) {
      const next = new URLSearchParams(params);
      next.delete('view'); setParams(next, { replace: true });
    }
  }, [params, requestedView, setParams]);

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setLoading(true); setRouteError(''); setLoadingResources(true); setResourceError('');
    setLoadingSaved(writable); setSavedError('');
    if (writable) {
      allPatrolPages(patrolApi.listRoutes, options).then(savedRoutes => {
        if (!controller.signal.aborted) setCatalog(previous => ({ ...previous, savedRoutes }));
      }).catch(cause => {
        if (controller.signal.aborted) return;
        setSavedError([404, 405].includes(cause.status) ? 'Máy chủ chưa hỗ trợ thư viện tuyến đã lưu.' : 'Chưa tải được các tuyến đã lưu.');
        setCatalog(previous => ({ ...previous, savedRoutes: [] }));
      }).finally(() => { if (!controller.signal.aborted) setLoadingSaved(false); });
    }
    loadPatrolWorkflows(options, writable).then(routes => {
      if (controller.signal.aborted) return;
      if (routes.metadataMissing) setMapFilter('');
      setCatalog(previous => ({ ...previous, ...routes }));
      setRouteError(routes.publishedError || '');
    }).catch(error => { if (!controller.signal.aborted) setRouteError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });

    const resources = [
      ['robots', 'robot', allPatrolPages(patrolApi.listRobots, options)],
      ['maps', 'bản đồ', allFacilityPages(query => facilityApi.listMaps(query, options))],
      ['endpoints', 'điểm đến', allFacilityPages(query => facilityApi.listEndpoints(query, options))],
      ['zones', 'vùng kiểm tra', allFacilityPages(query => facilityApi.listZones(query, options))],
      ['groups', 'nhóm điểm', allFacilityPages(query => facilityApi.listEndpointGroups(query, options))],
      ['members', 'thành viên nhóm điểm', allFacilityPages(query => facilityApi.listEndpointGroupMembers(query, options))],
      ['rooms', 'phòng', allFacilityPages(query => facilityApi.listRooms({ ...query, includeDeleted: true }, options))],
    ];
    Promise.allSettled(resources.map(([, , request]) => request)).then(results => {
      if (controller.signal.aborted) return;
      const data = {}, missing = [];
      results.forEach((result, index) => {
        const [key, label] = resources[index];
        data[key] = result.status === 'fulfilled' ? result.value : [];
        if (result.status === 'rejected') missing.push(label);
      });
      setCatalog(previous => ({ ...previous, ...data }));
      if (missing.length) setResourceError(`Chưa tải được dữ liệu ${missing.join(', ')}.`);
      setLoadingResources(false);
    });
    return () => controller.abort();
  }, [revision, writable]);

  const query = search.trim().toLocaleLowerCase('vi');
  const entries = [
    ...catalog.savedRoutes.map(saved => ({ saved, name: saved.name, mapId: saved.inputs.map_id })),
    ...catalog.published.map(workflow => ({ workflow, name: workflow.workflowName, mapId: workflow.defaultInputsJson?.map_id })),
  ];
  const visibleRoutes = entries.filter(entry =>
    (!mapFilter || patrolTemplateCount(entry.workflow) || entry.mapId === mapFilter)
    && `${entry.name} ${entry.workflow?.workflowCode || ''}`.toLocaleLowerCase('vi').includes(query));
  const exact = visibleRoutes.find(entry => requestedRouteId
    ? entry.saved?.routeId === requestedRouteId : entry.workflow?.workflowId === requestedId);
  const linked = !!(requestedRouteId || requestedId);
  const selected = exact || ((!linked || query || mapFilter) && visibleRoutes[0]);
  const workflowId = selected?.workflow?.workflowId || '';
  const savedRoute = selected?.saved;
  const selectedRouteId = savedRoute?.routeId || '';
  const missingRoute = linked && !query && !mapFilter && !loading && !loadingSaved && !exact
    && !(requestedRouteId ? savedError : routeError);
  useEffect(() => {
    if (view !== 'routes' || loading || loadingSaved || (!workflowId && !selectedRouteId)
      || (requestedId === workflowId && requestedRouteId === selectedRouteId)) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (workflowId) next.set('workflowId', workflowId); else next.delete('workflowId');
      if (selectedRouteId) next.set('routeId', selectedRouteId); else next.delete('routeId');
      return next;
    }, { replace: true });
  }, [view, loading, loadingSaved, workflowId, selectedRouteId, requestedId, requestedRouteId, setParams]);
  const clearFilters = () => { setSearch(''); setMapFilter(''); };
  const defaultTemplate = catalog.templates.find(item => item.available && item.workflowId) || catalog.templates[0];
  const openTemplate = (template, timing) => {
    if (!template || !writable || pendingTemplate) return;
    setCreating({ kind: 'template', count: template.checkpointCount, templateId: template.workflowId, timing });
  };
  const closeForm = () => { setCreating(null); setPendingTemplate(readPatrolRun(templateStorageKey)); refresh(); };
  const onCreated = result => {
    setLoading(true); closeForm(); clearFilters();
    setParams(locationFor(result.jobId ? 'queue' : result.scheduleId ? 'schedules' : 'routes', result.workflowId, result.routeId || ''));
    if (result.jobId) setCreatedJobId(result.jobId);
    setNotice(result.message);
  };
  const library = <RouteLibrary catalog={catalog} loading={loading || loadingSaved} error={[routeError, savedError].filter(Boolean).join(' ')} entries={visibleRoutes} selected={selected}
    selectRoute={selectRoute} mapFilter={mapFilter} changeMap={setMapFilter} search={search} setSearch={setSearch}
    clearFilters={clearFilters} writable={writable} preparing={loading || loadingResources} onRefresh={refresh} onCreate={() => setCreating({ kind: 'publish' })}/>;

  return <section className="pt-page pt-command-center">
    <header className="pt-workspace-heading">
      <div><h2>Điều phối tuần tra</h2><p>{activeView.description}</p></div>
      <div className="pt-heading-actions">
        {writable && defaultTemplate && !catalog.templateError && <Button
          className={view === 'routes' ? 'pt-mobile-run' : ''}
          tone="primary" icon={view === 'schedules' ? 'calendar' : 'plus'}
          disabled={loading || loadingResources || !!pendingTemplate}
          onClick={() => openTemplate(defaultTemplate, view === 'schedules' ? 'ONCE' : 'NOW')}
        >{view === 'schedules' ? 'Đặt lịch tuần tra' : 'Tạo lượt tuần tra'}</Button>}
        <Button icon="refresh" aria-label="Làm mới" title="Làm mới" onClick={refresh} disabled={loading || loadingResources}>Làm mới</Button>
      </div>
    </header>
    <nav className="pt-workspace-nav" aria-label="Điều hướng tuần tra">{views.map(item =>
      <Link key={item.id} to={{ search: locationFor(item.id).toString() }} aria-current={view === item.id ? 'page' : undefined}>
        <Icon name={item.icon}/>{item.label}
      </Link>
    )}</nav>
    {!writable && <p className="pt-notice">Bạn đang ở chế độ xem thử. Đăng nhập tài khoản quản trị để tạo tuyến và điều khiển robot.</p>}
    {resourceError && <div className="pt-notice" role="status"><span>{resourceError}</span> <Button onClick={refresh}>Tải lại danh mục</Button></div>}
    {routeError && view !== 'routes' && <div className="pt-alert" role="alert">Chưa tải được danh sách tuyến tuần tra. <Button onClick={refresh}>Thử lại</Button></div>}
    {notice && <div className="pt-success" role="status"><Icon name="check"/><span>{notice}</span><Button className="pt-icon-btn" icon="close" aria-label="Ẩn thông báo" onClick={() => setNotice('')}/></div>}
    {pendingTemplate && <div className="pt-pending" role="status"><div><strong>Lượt tuần tra đang chờ xác nhận</strong><p>{pendingTemplate.workflowName}</p></div>
      <Button disabled={!writable} icon="refresh" onClick={() => setCreating({ kind: 'template', count: pendingTemplate.draft.checkpointCount, templateId: pendingTemplate.workflowId })}>Kiểm tra lượt đã gửi</Button>
    </div>}
    {view === 'routes' && <div className={writable ? 'pt-route-overview' : ''}>
      {library}
      {writable && <PatrolTemplateLauncher templates={catalog.templates} loading={loading || loadingResources}
        error={catalog.templateError} pending={!!pendingTemplate} onOpen={openTemplate} onRefresh={refresh} />}
    </div>}
    {view === 'routes' && savedRoute && <SavedPatrolRouteDetail route={savedRoute} catalog={catalog}
      disabled={!writable || loadingResources || loadingSaved || !!pendingTemplate}
      onOpen={timing => setCreating({ kind: 'template', savedRoute, timing })}/>}
    {view === 'routes' && missingRoute && <div className="pt-alert" role="alert">{requestedRouteId
      ? 'Không tìm thấy tuyến đã lưu từ liên kết này.' : 'Không tìm thấy tuyến đã phát hành từ liên kết này.'} Chọn một tuyến trong thư viện để tiếp tục.</div>}
    <PatrolOperations catalog={catalog} view={view} loading={loading || loadingResources}
      catalogError={routeError || resourceError} workflowId={workflowId} revision={revision} refresh={refresh} writable={writable} session={session}
      setNotice={setNotice} openQueue={() => setParams(locationFor('queue', workflowId || requestedId))}
      pendingTemplate={pendingTemplate} onConfigure={(count, templateId) => setCreating({ kind: 'template', count, templateId })}
      onSchedule={(route, robotId) => setCreating({ kind: 'schedule', route, robotId })} createdJobId={createdJobId}/>
    {creating?.kind === 'publish' && <PublishPatrolRoute catalog={catalog} onClose={closeForm} onCreated={onCreated}/>}
    {(creating?.kind === 'template' || creating?.kind === 'schedule') && <CreatePatrolRoute catalog={catalog} savedRoute={creating.savedRoute} fixedRoute={creating.route} templateId={creating.templateId} initialRobotId={creating.robotId} initialCount={creating.count} initialTiming={creating.timing} storageKey={creating.route ? `${templateStorageKey}:${creating.route.workflow.workflowId}` : templateStorageKey} onClose={closeForm} onCreated={onCreated}/>}
  </section>;
}
