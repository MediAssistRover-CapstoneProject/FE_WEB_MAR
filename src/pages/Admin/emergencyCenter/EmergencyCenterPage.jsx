import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, Bot, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck,
  Clock3, FileText, History, Image as Photo, Info, Layers, ListChecks, MapPin, RefreshCw, Settings, ShieldAlert, Siren,
  SlidersHorizontal, UserRoundMinus, UsersRound, Volume2, VolumeX, X,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { callBackend, readCatalog } from '../../../shared/api/contractRequest.js';
import { getSession } from '../../../shared/session/session.js';
import { toast } from '../../../shared/notifications/toast.js';
import { useMarkAdminNotificationRead } from '../../../features/monitoring/AdminNotifications.jsx';
import { useMonitoringData } from '../../../features/monitoring/useMonitoringData.js';
import { restrictedAlertType } from '../../../features/monitoring/monitoringModel.js';
import { loadCombinedHistory, loadRestrictedActive } from '../../../features/operations/restrictedIncidents.js';
import { collectMediaReferences, mediaKind, resolveMediaReference } from '../../../features/media/mediaApi.js';
import { INCIDENT_ACTIONS, INCIDENT_STATUSES, assertIncidentAction, incidentActions, incidentPresentation, incidentTimeline, newerIncident } from '../../../features/operations/emergencyCenter.js';
import { ACTIVE_INCIDENT_STATUSES, HISTORY_INCIDENT_STATUSES, WAIT_WARNING_MINUTES, SOS_ROUTING_LABELS, filterActiveIncidents, hasIncidentResponder, incidentOverdue } from '../../../features/operations/emergencyCenter.js';
import { activeFallReview } from '../../../features/media/incidentCamera.js';
import { FALL_INCIDENT_TYPE, canRetryIncidentRouting, canReviewIncident, incidentSource, isFallIncident } from '../../../features/operations/emergencyCenter.js';
import { getIncident, actOnIncident, getIncidentMediaSession, emergencyError, hasIncidentSnapshot } from '../../../features/operations/emergencyApi.js';
import IncidentCamera from './IncidentCamera.jsx';
import IncidentSnapshot, { useIncidentSnapshot } from './IncidentSnapshot.jsx';
import IncidentOutcome from './IncidentOutcome.jsx';
import IncidentRouting from './IncidentRouting.jsx';
import { IncidentMap, IncidentRobot } from './IncidentContext.jsx';
import { Badge, Severity, IncidentSection } from './IncidentParts.jsx';
import RestrictedIncidentDetail from './RestrictedIncidentDetail.jsx';
import './emergencyCenter.css';

const ROOT = '/api/v1/emergency-incidents';
const PAGE_SIZE = 10;
const emptyFilters = { status: '', severity: '', type: '', mapId: '', from: '', to: '' };
const stamp = value => value != null && Number.isFinite(new Date(value).getTime()) ? new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value)) : 'Chưa ghi nhận';

function SourceIcon({ fall, zone }) {
  if (zone) return <span className="ec-source-icon is-zone" aria-hidden="true"><ShieldAlert size={21}/></span>;
  return <span className={`ec-source-icon ${fall ? 'is-fall' : ''}`} aria-hidden="true">
    {fall ? <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="6" r="2"/><path d="m3 10 5 1 3 4 5-5-5-2-3-5m3 12-6 3M16 10l1 5 4 1M2 21h19"/>
    </svg> : <Siren size={23}/>}
  </span>;
}

function Freshness({ at, failed, onlyWarning = false }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(timer); }, []);
  const stale = failed || !at || now - at >= 45000;
  if (onlyWarning && !stale) return null;
  return <span className={`ec-freshness ${stale ? 'is-stale' : ''}`} title={at ? stamp(at) : undefined}>
    <i />{!at ? 'Chưa có dữ liệu' : stale ? `Dữ liệu có thể đã cũ · nhận lúc ${stamp(at)}` : `Cập nhật ${clockTime(at)}`}
  </span>;
}

const clockTime = value => new Date(value).toLocaleTimeString('vi-VN', { hour12: false });
const historyDate = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const historyTime = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function historyStamp(value, detail = false) {
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return 'Chưa ghi nhận';
  const day = historyDate.format(date);
  if (detail) return `${day} · ${clockTime(date)}`;
  return day === historyDate.format(Date.now()) ? historyTime.format(date) : `${day.slice(0, 5)} · ${historyTime.format(date)}`;
}

function HistoryDay({ filters, onChange }) {
  const { from, to } = filters;
  const day = from === to ? from : '';
  return <div className="ec-history-day">
    <label>
      <CalendarDays size={16}/>
      {day ? day.split('-').reverse().join('/') : from || to ? 'Khoảng ngày' : 'Chọn ngày'}
      <ChevronDown size={15}/>
      <input type="date" aria-label="Lọc lịch sử theo ngày" value={day} onChange={event => onChange(event.target.value)}/>
    </label>
    {(from || to) && <button type="button" aria-label="Bỏ lọc ngày" onClick={() => onChange('')}><X size={16}/></button>}
  </div>;
}

const incidentSources = [
  { value: '', label: 'Tất cả' },
  { value: 'SOS', label: 'SOS', full: 'SOS bấm nút' },
  { value: FALL_INCIDENT_TYPE, label: 'Té ngã', full: 'AI nghi té ngã' },
];
const adminSources = [...incidentSources, { value: restrictedAlertType, label: 'Vùng cấm' }];

function IncidentFilters({ tab, filters, maps, updateFilter, resetFilters }) {
  return <section className="ec-filters" id="ec-filters" aria-label="Bộ lọc sự cố">
    <label>Trạng thái
      <select aria-label="Trạng thái sự cố" value={filters.status} onChange={event => updateFilter('status', event.target.value)}>
        <option value="">Tất cả trạng thái</option>
        {(tab === 'active' ? ACTIVE_INCIDENT_STATUSES : HISTORY_INCIDENT_STATUSES).map(key =>
          <option key={key} value={key}>{INCIDENT_STATUSES[key].label}</option>)}
      </select>
    </label>
    <label>Mức độ
      <select aria-label="Mức độ sự cố" value={filters.severity} onChange={event => updateFilter('severity', event.target.value)}>
        <option value="">Tất cả mức độ</option>
        <option value="CRITICAL">Khẩn cấp</option>
        <option value="WARNING">Cảnh báo</option>
      </select>
    </label>
    <label>Bản đồ
      <select aria-label="Bản đồ sự cố" value={filters.mapId} onChange={event => updateFilter('mapId', event.target.value)}>
        <option value="">Tất cả bản đồ</option>
        {maps.map(map => <option key={map.mapId} value={map.mapId}>{map.mapName || map.mapCode}</option>)}
      </select>
    </label>
    <label>Từ ngày<input type="date" aria-label="Từ ngày" value={filters.from} max={filters.to || undefined} onChange={event => updateFilter('from', event.target.value)} /></label>
    <label>Đến ngày<input type="date" aria-label="Đến ngày" value={filters.to} min={filters.from || undefined} onChange={event => updateFilter('to', event.target.value)} /></label>
    <button className="ec-text-button" onClick={resetFilters}>Xóa bộ lọc</button>
  </section>;
}

function IncidentRow({ incident, catalogs, account, selected, onSelect }) {
  const info = incidentPresentation(incident, catalogs, account);
  const fall = isFallIncident(incident);
  const history = HISTORY_INCIDENT_STATUSES.includes(incident.status);
  const zone = incident.incidentType === restrictedAlertType;
  const place = zone ? incident.zoneName : incident.endpointId ? info.endpoint : info.map;
  const owner = incident.acknowledgedByAccountId ? info.owner : info.responder || 'Chưa có người phụ trách';
  const severity = incident.severity === 'CRITICAL' ? 'Khẩn cấp' : incident.severity === 'WARNING' ? 'Cảnh báo' : 'Chưa rõ mức độ';
  const description = [zone ? place : info.endpoint, info.map, owner, severity, stamp(incident.occurredAt), '#' + incident.incidentId.slice(-8).toUpperCase()].join(' · ');
  return <button data-incident-id={incident.incidentId} className={`ec-incident ${selected ? 'is-selected' : ''}`}
    aria-pressed={selected} title={description} aria-description={description} onClick={() => onSelect(incident.incidentId)}>
    <SourceIcon fall={fall} zone={zone} />
    <span className="ec-incident-copy">
      <span className="ec-incident-top">
        <strong>{incidentSource(incident)}
          {hasIncidentSnapshot(incident, account) && <Photo className="ec-incident-photo" size={16} role="img" aria-label="Có ảnh lúc phát hiện"/>}
        </strong>
        <span className={`ec-wait ${incidentOverdue(incident) ? 'is-overdue' : ''}`}>
          <Clock3 size={14}/>{history ? historyStamp(incident.occurredAt) : elapsed(incident.occurredAt)}
        </span>
      </span>
      <span className="ec-incident-bottom">
        <span className="ec-location"><MapPin size={14}/><span>{place} · {info.robot}</span></span>
        <Badge status={incident.status} fall={fall} zone={zone} resolved={!!incident.resolvedAt && account.role === 'ADMIN'} />
      </span>
    </span>
  </button>;
}

function useTick(auto, revision) {
  const [tick, setTick] = useState(0);
  useEffect(() => { if (!auto) return; const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick(value => value + 1); }, 5000); return () => clearInterval(timer); }, [auto]);
  return `${revision}:${tick}`;
}
function MediaCard({ item, compact = false }) {
  const [failed, setFailed] = useState(false);
  const kind = item.mediaType || mediaKind(item.url || item.objectKey);
  return <article className={`ec-media-card ${compact ? 'is-compact' : ''}`}>
    <div className="ec-media-preview">{failed ? <span>Không tải được media</span> : kind === 'VIDEO'
      ? <video src={item.url} controls playsInline preload="metadata" onError={() => setFailed(true)}>Trình duyệt không hỗ trợ video.</video>
      : <img src={item.url} alt="Bằng chứng hình ảnh từ máy chủ" loading="lazy" onError={() => setFailed(true)} />}</div>
    <footer><span>{kind === 'VIDEO' ? 'Video' : 'Hình ảnh'}</span><a href={item.url} target="_blank" rel="noreferrer">Mở bản gốc</a></footer>
  </article>;
}

function IncidentEvidence({ incident, snapshot }) {
  const references = collectMediaReferences([incident.sourceEvidenceRef, incident.resolutionEvidence]);
  const signature = references.join('|');
  const [items, setItems] = useState([]), [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController(); setItems([]); setError('');
    if (!references.length) return () => controller.abort();
    Promise.allSettled(references.map(reference => resolveMediaReference(reference, { signal: controller.signal }))).then(results => {
      if (controller.signal.aborted) return;
      setItems(results.filter(result => result.status === 'fulfilled').map(result => result.value));
      if (results.some(result => result.status === 'rejected')) setError('Một số bằng chứng media không còn truy cập được.');
    });
    return () => controller.abort();
  }, [signature]);

  return <section className="ec-evidence"><header><div><h4>Bằng chứng sự cố</h4><p>Ảnh và video được đính kèm riêng cho sự cố này.</p></div></header>
    {snapshot.url && <button type="button" className="ec-text-button ec-evidence-photo" aria-haspopup="dialog" onClick={snapshot.open}>
      <Photo size={17}/>Xem ảnh lúc phát hiện
    </button>}
    {!references.length && !snapshot.url && <div className="ec-evidence-empty"><ShieldAlert size={17} />
      <span>{snapshot.available ? 'Ảnh lúc phát hiện chưa hiển thị được.' : 'Chưa có ảnh hoặc video đính kèm sự cố.'}</span>
    </div>}
    {incident.resolutionNote && <p className="ec-resolution-note"><strong>Kết quả xử lý:</strong> {incident.resolutionNote}</p>}
    {error && <p className="ec-inline-warning">{error}</p>}
    {references.length > 0 && !items.length && !error && <div className="ec-media-empty">Đang tải bằng chứng…</div>}
    {items.length > 0 && <div className="ec-evidence-grid">{items.map((item, index) => <MediaCard compact key={`${item.objectKey || item.url}-${index}`} item={item} />)}</div>}
  </section>;
}

function elapsed(value, now = Date.now()) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return 'Chưa rõ thời điểm';
  const minutes = Math.max(0, Math.floor((now - time) / 60000));
  return minutes < 1 ? 'Vừa ghi nhận' : minutes < 60 ? `${minutes} phút` : minutes < 1440 ? `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút` : `${Math.floor(minutes / 1440)} ngày`;
}

function scrollToStackedDetail() {
  const queue = document.querySelector('.ec-list-panel');
  const detail = document.querySelector('.ec-detail');
  if (!queue || !detail || detail.getBoundingClientRect().top < queue.getBoundingClientRect().bottom) return;
  detail.scrollIntoView({
    block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
}

async function readActiveIncidents(key, input, { signal }) {
  const groups = await Promise.all(ACTIVE_INCIDENT_STATUSES.map(status => readCatalog(key, { query: { status }, signal })));
  const unique = new Map();
  groups.flat().forEach(row => unique.set(row.incidentId, newerIncident(unique.get(row.incidentId), row)));
  return [...unique.values()];
}

const readActiveZones = (key, input, options) => loadRestrictedActive(query => callBackend(key, { query }, options));

export default function EmergencyCenterPage() {
  const account = getSession()?.account || {};
  const admin = account.role === 'ADMIN';
  const [searchParams] = useSearchParams();
  const zoneLink = admin && searchParams.get('type') === restrictedAlertType;
  const linkedAlert = zoneLink && searchParams.get('alertId');
  const linkedIncident = linkedAlert ? `zone:${linkedAlert}` : searchParams.get('incidentId');
  const requestedStatus = zoneLink && searchParams.get('status');
  const [auto, setAuto] = useState(true), [revision, setRevision] = useState(0);
  const [catalogs, setCatalogs] = useState({ robots: [], maps: [], floors: [], endpoints: [], staff: [] }), [catalogWarning, setCatalogWarning] = useState('');
  const [tab, setTab] = useState('active'), [quick, setQuick] = useState(''), [filters, setFilters] = useState(emptyFilters), [page, setPage] = useState(0);
  const [history, setHistory] = useState(null), [historyError, setHistoryError] = useState(''), [historyLoading, setHistoryLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(linkedIncident), [arrivalNotice, setArrivalNotice] = useState(''), [sound, setSound] = useState(false);
  const [openedId, setOpenedId] = useState(linkedIncident);
  useEffect(() => {
    if (!linkedIncident && !zoneLink) return;
    const past = ['RESOLVED', 'CLOSED', 'FALSE_ALARM'].includes(requestedStatus);
    const status = linkedAlert ? '' : ({ OPEN: 'OPEN', ACKNOWLEDGED: 'IN_PROGRESS', FALSE_ALARM: 'FALSE_ALARM' })[requestedStatus] || '';
    setTab(past ? 'history' : 'active');
    setFilters({ ...emptyFilters, type: zoneLink ? restrictedAlertType : '', status });
    setPage(0);
    setQuick('');
    setSelectedId(linkedIncident);
    setOpenedId(linkedIncident);
  }, [linkedIncident, zoneLink, requestedStatus, searchParams]);
  const audio = useRef(null), knownIds = useRef({}), soundEnabled = useRef(false);
  const tick = useTick(auto, revision), signature = JSON.stringify(filters), historyIdentity = `${signature}:${page}`;
  // Keep SOS and fall alerts available even if the separate patrol feed is down.
  const incidents = useMonitoringData(`GET ${ROOT}`, {}, { loader: readActiveIncidents, refreshKey: tick });
  const zones = useMonitoringData('GET /api/v1/alerts', {}, { enabled: admin, loader: readActiveZones, refreshKey: tick });
  const zoneOnly = filters.type === restrictedAlertType;
  const ready = incidents.value || (admin && zones.value && (incidents.error || zoneOnly));
  const active = ready ? [...(incidents.value || []), ...(admin ? zones.value || [] : [])] : null;
  const activeError = incidents.error || (admin && zones.error);
  const activeLoading = incidents.loading || (admin && zones.loading);
  const activeAt = admin && zones.receivedAt && incidents.receivedAt
    ? Math.min(incidents.receivedAt, zones.receivedAt) : incidents.receivedAt || zones.receivedAt;
  useEffect(() => () => { audio.current?.close().catch(() => {}); }, []);
  const toggleSound = async () => {
    if (sound) { soundEnabled.current = false; setSound(false); return; }
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw Error('Trình duyệt không hỗ trợ âm báo.');
      audio.current ||= new Audio(); await audio.current.resume(); soundEnabled.current = true; setSound(true);
    } catch { toast.error('Không bật được âm báo', 'Hãy cho phép âm thanh trên trình duyệt.'); }
  };
  useEffect(() => {
    const controller = new AbortController();
    const sources = { robots: 'GET /api/v1/robots', maps: 'GET /api/v1/maps', endpoints: 'GET /api/v1/endpoints', ...(account.role === 'ADMIN' ? { staff: 'GET /api/v1/admin/staff', floors: 'GET /api/v1/floors' } : {}) };
    Promise.allSettled(Object.values(sources).map(key => readCatalog(key, { signal: controller.signal }))).then(results => {
      if (controller.signal.aborted) return;
      setCatalogs(previous => ({ ...previous, ...Object.fromEntries(Object.keys(sources).map((key, index) => [key, results[index].status === 'fulfilled' ? results[index].value : previous[key]])) }));
      setCatalogWarning(results.some((row, index) => row.status === 'rejected' && Object.keys(sources)[index] !== 'floors') ? 'Một số tên vị trí hoặc người phụ trách chưa tải được. Tạm hiển thị mã tra cứu.' : '');
    });
    return () => controller.abort();
  }, [account.role]);
  useEffect(() => {
    const arrivals = [];
    for (const [source, rows] of Object.entries({ incidents: incidents.value, zones: zones.value })) {
      if (!rows) continue;
      const previous = knownIds.current[source];
      if (previous) arrivals.push(...rows.filter(row => row.status === 'OPEN' && !previous.has(row.incidentId)));
      knownIds.current[source] = new Set(rows.map(row => row.incidentId));
    }
    if (arrivals.length) setArrivalNotice(`Có ${arrivals.length} cảnh báo mới: ${arrivals.map(incidentSource).filter((value, index, values) => values.indexOf(value) === index).join(', ')}. Chọn sự cố để kiểm tra.`);
    if (arrivals.length && soundEnabled.current && audio.current?.state === 'running') {
      const oscillator = audio.current.createOscillator(), gain = audio.current.createGain(), start = audio.current.currentTime;
      oscillator.connect(gain); gain.connect(audio.current.destination); oscillator.frequency.value = 740;
      gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(.12, start + .03); gain.gain.exponentialRampToValueAtTime(.001, start + .65);
      oscillator.start(); oscillator.stop(start + .7); oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    }
  }, [incidents.value, zones.value]);
  useEffect(() => {
    if (tab !== 'history') return;
    const controller = new AbortController(); setHistoryLoading(true); setHistoryError('');
    const fetchPage = key => query => callBackend(key, { query }, { signal: controller.signal });
    loadCombinedHistory(fetchPage(`GET ${ROOT}`), admin ? fetchPage('GET /api/v1/alerts') : null, filters, page, PAGE_SIZE).then(value => {
      if (controller.signal.aborted) return;
      if (page > 0 && page >= value.totalPages) { setPage(Math.max(0, value.totalPages - 1)); return; }
      setHistory({ ...value, identity: historyIdentity, at: Date.now() });
    }).catch(cause => { if (!controller.signal.aborted) setHistoryError(cause.message || 'Không tải được lịch sử sự cố.'); }).finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [tick, tab, historyIdentity, admin]);
  let filtered = [], filterError = '';
  try { filtered = filterActiveIncidents(active || [], filters, quick); } catch (cause) { filterError = cause.message; }
  const result = tab === 'active' ? active && { content: filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), totalElements: filtered.length, totalPages: Math.ceil(filtered.length / PAGE_SIZE), at: activeAt } : history?.identity === historyIdentity ? history : null;
  const rows = result?.content || [], loading = tab === 'active' ? activeLoading : historyLoading;
  const listError = zoneOnly ? zones.error : incidents.error;
  const error = filterError || (tab === 'active' ? listError : historyError);
  const zoneSelected = admin && selectedId?.startsWith('zone:');
  const rowIds = rows.map(row => row.incidentId).join(',');
  useEffect(() => { if (result) setSelectedId(current => current || rows[0]?.incidentId || null); }, [rowIds, !!result, tab, signature, quick, page, selectedId]);
  useEffect(() => { if (tab === 'active' && active && page > 0 && page >= Math.ceil(filtered.length / PAGE_SIZE)) setPage(Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1)); }, [tab, active, page, filtered.length]);
  const selectIncident = id => {
    if (id === selectedId && id === openedId) return scrollToStackedDetail();
    setSelectedId(id);
    setOpenedId(id);
  };
  const changeScope = update => { update(); setPage(0); setSelectedId(null); setOpenedId(null); };
  const updateFilter = (key, value) => changeScope(() => setFilters(previous => ({ ...previous, [key]: value })));
  const resetFilters = () => changeScope(() => { setFilters(emptyFilters); setQuick(''); });
  const changeTab = value => changeScope(() => { setTab(value); setFilters(emptyFilters); setQuick(''); });
  const selectQuick = key => changeScope(() => { setTab('active'); setQuick(quick === key && tab === 'active' ? '' : key); setFilters(emptyFilters); });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const metrics = [
    { key: 'open', label: 'Chưa tiếp nhận', value: active?.filter(row => row.status === 'OPEN').length, Icon: Siren, tone: 'danger' },
    { key: 'handling', label: 'Đang xử lý', value: active?.filter(row => ['ACKNOWLEDGED', 'IN_PROGRESS'].includes(row.status)).length, Icon: UsersRound, tone: 'blue' },
    { key: 'unassigned', label: 'Chưa có người phụ trách', value: active?.filter(row => !hasIncidentResponder(row) && row.status !== 'RESOLVED').length, Icon: UserRoundMinus, tone: 'amber' },
    { key: 'overdue', label: `Chờ trên ${WAIT_WARNING_MINUTES} phút`, value: active?.filter(row => incidentOverdue(row)).length, Icon: Clock3, tone: 'danger' },
  ];
  const filterCount = Object.entries(filters).filter(([key, value]) =>
    key !== 'type' && value && !(tab === 'history' && ['from', 'to'].includes(key))).length;
  const hasFilters = quick || Object.values(filters).some(Boolean);
  const refresh = () => setRevision(value => value + 1);
  const changePage = next => { setPage(next); setSelectedId(null); setOpenedId(null); };
  return <section className="ec-page" aria-label="Xử lý sự cố khẩn cấp">
    <header className="ec-header">
      <h2>{admin ? 'SOS, té ngã và vùng cấm' : 'SOS & cảnh báo té ngã'}</h2>
      <div className="ec-header-actions">
        <Freshness at={result?.at} failed={!!error} />
        <label className="ec-auto">
          <input type="checkbox" checked={auto} onChange={event => setAuto(event.target.checked)} />
          Tự cập nhật 5 giây
        </label>
        <button className="ec-button" aria-pressed={sound} onClick={toggleSound} title={sound ? 'Tắt âm báo' : 'Bật âm báo'}>
          {sound ? <Volume2 size={18}/> : <VolumeX size={18}/>}Âm báo
        </button>
        <button className="ec-button ec-refresh" onClick={refresh} disabled={loading} title="Tải lại" aria-label="Tải lại">
          <RefreshCw size={18} />
        </button>
      </div>
    </header>
    <div className="ec-metrics" role="group" aria-label="Tổng quan sự cố đang diễn ra">
      {metrics.map(({ key, label, value, Icon, tone }) => <button key={key} className={`ec-metric ec-${tone}`}
        aria-pressed={tab === 'active' && quick === key} onClick={() => selectQuick(key)}>
        <span className="ec-metric-icon"><Icon size={26} strokeWidth={1.7} /></span>
        <span className="ec-metric-copy"><strong>{value ?? '—'}</strong>{label}</span>
      </button>)}
    </div>
    {activeError && <p className="ec-inline-warning" role="status">
      {incidents.error && 'Chưa cập nhật được SOS và té ngã. '}{admin && zones.error && 'Chưa cập nhật được cảnh báo vùng cấm. '}
      Số liệu tổng quan có thể thiếu hoặc đã cũ.
    </p>}
    {tab === 'history' && result?.zoneError && <p className="ec-inline-warning" role="status">Chưa tải được lịch sử vùng cấm. Đang hiển thị SOS và té ngã.</p>}
    {catalogWarning && <p className="ec-inline-warning">{catalogWarning}</p>}
    {arrivalNotice && <div className="ec-notice ec-success" role="status"><span>{arrivalNotice}</span><button className="ec-text-button" onClick={() => setArrivalNotice('')}>Đóng thông báo</button></div>}
    <div className="ec-tab-row">
      <nav className="ec-tabs" aria-label="Nhóm sự cố">
        <button aria-current={tab === 'active' ? 'page' : undefined} onClick={() => changeTab('active')}>
          <CalendarDays size={18}/>Đang diễn ra {active && <span>{active.length}</span>}
        </button>
        <button aria-current={tab === 'history' ? 'page' : undefined} onClick={() => changeTab('history')}><History size={18}/>Lịch sử</button>
      </nav>
      <div className="ec-filter-actions">
        {tab === 'history' && <HistoryDay filters={filters} onChange={day =>
          changeScope(() => setFilters(previous => ({ ...previous, from: day, to: day })))}/>}
        <button className="ec-button ec-filter-toggle" aria-label="Bộ lọc" aria-expanded={filtersOpen} aria-controls={filtersOpen ? 'ec-filters' : undefined}
          onClick={() => setFiltersOpen(value => !value)}>
          <SlidersHorizontal size={17}/>Bộ lọc{filterCount > 0 && <span>{filterCount}</span>}
        </button>
      </div>
    </div>
    {filtersOpen && <IncidentFilters tab={tab} filters={filters} maps={catalogs.maps} updateFilter={updateFilter} resetFilters={resetFilters} />}
    {quick && <div className="ec-quick-filter"><strong>{metrics.find(row => row.key === quick)?.label}</strong>
      <button onClick={() => changeScope(() => setQuick(''))} aria-label="Bỏ lọc nhanh"><X size={16}/></button>
    </div>}
    {error && <div className="ec-notice ec-error" role="alert"><span>{error}{result && ' Đang giữ danh sách đã tải.'}</span><button className="ec-text-button" onClick={refresh}>Thử lại</button></div>}
    <div className={`ec-layout ${zoneSelected && openedId === selectedId ? 'ec-zone-open' : ''}`}>
      <aside className="ec-list-panel" aria-label="Danh sách sự cố">
        <header>
          <h3>{tab === 'active' ? 'Danh sách sự cố' : 'Lịch sử sự cố'}</h3>
          {result && <small>{result.totalElements} sự cố</small>}
        </header>
        <nav className={`ec-source-tabs ${admin ? 'ec-admin-sources' : ''}`} aria-label="Nguồn sự cố">
          {(admin ? adminSources : incidentSources).map(source => {
            const count = tab === 'active' && active
              ? active.filter(row => !source.value || (source.value === FALL_INCIDENT_TYPE ? isFallIncident(row) : row.incidentType === source.value)).length
              : null;
            return <button key={source.value} aria-pressed={filters.type === source.value} aria-label={source.full}
              title={count == null ? source.label : `${source.label} · ${count} sự cố đang diễn ra`}
              onClick={() => updateFilter('type', source.value)}>{admin ? source.label : source.full || source.label}</button>;
          })}
        </nav>
        <div className="ec-list">
          {loading && (!result || !rows.length && !error && admin && !zones.value) ? <div className="ec-empty" role="status">Đang tải sự cố…</div>
            : !rows.length ? <div className="ec-empty">
              {error ? <ShieldAlert size={28}/> : <CircleCheck size={28}/>}
              <strong>{error ? 'Chưa tải được danh sách' : hasFilters ? 'Không có sự cố phù hợp' : tab === 'active' ? 'Không có sự cố đang diễn ra' : 'Chưa có hồ sơ trong lịch sử'}</strong>
              <p>{error ? 'Kiểm tra kết nối và thử lại.' : hasFilters ? 'Thử thay đổi điều kiện lọc.' : 'Sự cố sẽ xuất hiện khi máy chủ ghi nhận.'}</p>
              {hasFilters && <button className="ec-button" onClick={resetFilters}>Xóa bộ lọc</button>}
            </div>
            : rows.map(incident => <IncidentRow key={incident.incidentId} incident={incident} catalogs={catalogs}
                account={account} selected={incident.incidentId === selectedId} onSelect={selectIncident} />)}
        </div>
        <footer className="ec-pagination">
          <button className="ec-button" aria-label="Trang sự cố trước" disabled={!page || loading} onClick={() => changePage(page - 1)}><ChevronLeft size={16}/></button>
          <span>Trang {page + 1}/{Math.max(1, result?.totalPages || 0)}</span>
          <button className="ec-button" aria-label="Trang sự cố sau" disabled={loading || !result || page + 1 >= result.totalPages} onClick={() => changePage(page + 1)}><ChevronRight size={16}/></button>
        </footer>
      </aside>
      {zoneSelected ? <RestrictedIncidentDetail key={selectedId} id={selectedId.slice(5)} opened={openedId === selectedId}
        account={account} catalogs={catalogs} tick={tick} history={tab === 'history'} onRefresh={refresh}
        onBack={() => setOpenedId(null)} onHistory={() => {
          setTab('history'); setFilters({ ...emptyFilters, type: restrictedAlertType }); setQuick(''); setPage(0);
        }}/>
        : selectedId ? <IncidentDetail key={selectedId} id={selectedId} opened={openedId === selectedId} account={account} history={tab === 'history'}
        catalogs={catalogs} tick={tick} retained={!!result && !rows.some(row => row.incidentId === selectedId)} onSaved={refresh}/>
        : <section className="ec-detail ec-detail-empty"><ShieldAlert size={32}/>
          <h3>{!loading && !rows.length && !error ? 'Không có sự cố cần hiển thị' : 'Chi tiết sự cố'}</h3>
          <p>Chọn một sự cố để xem vị trí, người phụ trách và tiến trình hỗ trợ.</p>
        </section>}
    </div>
    <p className="ec-page-footnote">Tổng quan tính các sự cố đang diễn ra. Mốc 5 phút dùng để nhắc theo dõi. Khi bật âm báo, bạn sẽ nghe tín hiệu nếu có sự cố mới.</p>
  </section>;
}

function IncidentProgress({ incident }) {
  const rows = incidentTimeline(incident);
  const waiting = incident.status === 'OPEN';
  if (waiting) rows.push({ label: 'Đang xử lý', upcoming: true });
  return <section className="ec-timeline" aria-label="Tiến trình xử lý">
    <ol>{rows.map((item, index) => {
      const current = item.current || waiting && !item.done && !item.upcoming;
      const title = item.label === 'Chờ nhân viên tiếp nhận' ? 'Chờ tiếp nhận' : item.label;
      return <li key={item.label} className={item.done ? 'is-done' : current ? 'is-current' : ''} aria-current={current ? 'step' : undefined}>
        <span className="ec-timeline-dot">{item.done ? <Check size={16}/> : current ? <Clock3 size={19}/> : null}</span>
        <strong>{title}</strong>
        {item.at && <time dateTime={item.at}>{stamp(item.at)}</time>}
      </li>;
    })}</ol>
  </section>;
}

function ResponderInfo({ incident, info }) {
  return <section className="ec-info-card">
    <dl>
      <div><dt>Nhân viên được điều phối</dt><dd>{info.responder || 'Chưa ghi nhận phân công'}</dd></div>
      <div><dt>Đã tiếp nhận</dt><dd>{info.owner}</dd></div>
      {info.resolver && <div><dt>Xác nhận kết quả</dt><dd>{info.resolver}</dd></div>}
    </dl>
    {incident.sosRoutingStatus && <p className={`ec-routing ${incident.sosRoutingStatus === 'ASSIGNED' ? '' : 'is-warning'}`}>
      {SOS_ROUTING_LABELS[incident.sosRoutingStatus] || 'Chưa xác định kết quả điều phối'}
    </p>}
  </section>;
}

function IncidentDetailsList({ incident, info, tick, showOwner, showProgress, snapshot }) {
  const evidenceCount = collectMediaReferences([incident.sourceEvidenceRef, incident.resolutionEvidence]).length + Number(!!snapshot.url);
  const owner = incident.acknowledgedByAccountId ? info.owner : info.responder;
  return <div className="ec-details">
    {showOwner && <IncidentSection className="ec-coordination" icon={UsersRound} title="Điều phối hỗ trợ" meta={owner || 'Chưa có người phụ trách'}>
      <ResponderInfo incident={incident} info={info} />
    </IncidentSection>}
    <IncidentSection lazy className="ec-evidence-details" icon={Layers} title="Bằng chứng sự cố" meta={<span className="ec-count">{evidenceCount}</span>}>
      <IncidentEvidence incident={incident} snapshot={snapshot}/>
    </IncidentSection>
    {showProgress && <IncidentSection className="ec-progress" icon={ListChecks} title="Tiến trình xử lý">
      <IncidentProgress incident={incident}/>
    </IncidentSection>}
    <IncidentSection className="ec-description-details" icon={FileText} title="Nội dung sự cố" meta={stamp(incident.occurredAt)}>
      <section className="ec-description"><p>{incident.description || 'Máy chủ chưa ghi nhận mô tả.'}</p>
        <p>{info.title} · <Severity value={incident.severity}/></p>
        <p>{info.endpoint} · {info.map}</p>
        {incident.resolutionNote && <p><strong>Kết quả xử lý</strong> · {incident.resolutionNote}</p>}
      </section>
    </IncidentSection>
    <IncidentSection className="ec-robot-details" icon={Bot} title="Robot liên quan" meta={info.robot}>
      <IncidentRobot incident={incident} info={info} tick={tick} />
    </IncidentSection>
    <IncidentSection className="ec-technical" icon={Settings} title="Thông tin kỹ thuật">
      <dl>{[['ID sự cố', incident.incidentId], ['ID robot', incident.robotId], ['ID bản đồ', incident.mapId],
        ['ID điểm', incident.endpointId], ['ID người tiếp nhận', incident.acknowledgedByAccountId],
        ['ID người xử lý', incident.resolvedByAccountId], ['Phiên bản bản ghi', incident.rowVersion]]
        .filter(([, value]) => value != null).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    </IncidentSection>
  </div>;
}

function IncidentDetail({ id, opened, account, catalogs, tick, retained, onSaved, history }) {
  const [incident, setIncident] = useState(null), [error, setError] = useState(''), [at, setAt] = useState(null);
  const [retry, setRetry] = useState(0), [dialog, setDialog] = useState(null), [media, setMedia] = useState(null);
  const request = useRef(null), current = useRef(null), currentMedia = useRef(null);
  const loadedId = incident?.incidentId;
  const snapshot = useIncidentSnapshot(incident, account);
  useMarkAdminNotificationRead('incident', opened ? loadedId : null);
  const detailReady = Boolean(loadedId || error);
  useEffect(() => {
    if (opened && detailReady) scrollToStackedDetail();
  }, [opened, detailReady]);
  const acceptMedia = useCallback(value => { currentMedia.current = value; setMedia(value); }, []);
  useEffect(() => () => request.current?.abort(), []);
  const accept = useCallback(value => {
    if (value?.incidentId !== id) throw Error('Chi tiết không khớp sự cố đang chọn.');
    const next = newerIncident(current.current, value);
    current.current = next; setIncident(next); setError(''); setAt(Date.now()); return next;
  }, [id]);
  useEffect(() => {
    if (request.current && !request.current.signal.aborted) return;
    const controller = new AbortController(); request.current = controller;
    getIncident(id, controller.signal).then(value => { if (!controller.signal.aborted) accept(value); })
      .catch(cause => {
        if (controller.signal.aborted) return;
        if ([401, 403, 404, 410].includes(cause.status)) {
          // A revoked or archived record must also release the private JPEG and camera.
          current.current = null;
          setIncident(null);
          setDialog(null);
          setError('Sự cố không còn khả dụng hoặc bạn không có quyền xem.');
        } else setError(emergencyError(cause));
      })
      .finally(() => { if (request.current === controller) request.current = null; });
    return () => { controller.abort(); if (request.current === controller) request.current = null; };
  }, [id, tick, retry, accept]);
  if (!incident) return <section className="ec-detail"><div className="ec-empty" role={error ? 'alert' : 'status'}>{error || 'Đang tải chi tiết…'}{error && <button className="ec-button" onClick={() => setRetry(value => value + 1)}>Thử lại</button>}</div></section>;
  const info = incidentPresentation(incident, catalogs, account), actions = incidentActions(incident, account);
  const primary = actions.find(action => action !== 'false-alarm'), fall = isFallIncident(incident);
  const monitoring = account.role !== 'STAFF' && !(account.role === 'ADMIN' && fall);
  const ready = activeFallReview(media, incident, account), pendingReview = fall && ['OPEN', 'ACKNOWLEDGED'].includes(incident.status);
  const restricted = !monitoring && ['ACKNOWLEDGED', 'IN_PROGRESS'].includes(incident.status) && !actions.length;
  const routing = canRetryIncidentRouting(incident, account);
  const finished = HISTORY_INCIDENT_STATUSES.includes(incident.status);
  const showCamera = !finished && incident.status !== 'RESOLVED' && (fall || canReviewIncident(incident, account));
  const showSnapshot = snapshot.available || (!showCamera && fall && account.role === 'ADMIN');
  const showAssignment = !showCamera && !showSnapshot;
  const open = incident.status === 'OPEN';
  const inlineProgress = !finished && !fall && monitoring;
  const map = catalogs.maps.find(item => item.mapId === incident.mapId);
  const floorName = map?.floorName || catalogs.floors.find(item => item.floorId === map?.floorId)?.floorName;
  const place = incident.endpointId ? info.endpoint : info.map;
  const delay = Math.floor((Date.now() - Date.parse(incident.occurredAt)) / 60000);
  const guidance = {
    OPEN: fall ? 'Tiếp nhận để xác minh dấu hiệu té ngã.' : 'Tiếp nhận và kết nối với người gọi.',
    ACKNOWLEDGED: fall ? 'Chưa xác nhận té ngã' : 'Bắt đầu khi triển khai hỗ trợ.',
    IN_PROGRESS: 'Ghi kết quả khi hoàn tất hỗ trợ.',
    RESOLVED: 'Kiểm tra kết quả trước khi đóng hồ sơ.',
  }[incident.status];
  const routingPanel = routing && <IncidentRouting incident={incident} account={account} onChange={accept} onSaved={onSaved} disabled={!!error}/>;
  const openDialog = action => setDialog({ action, snapshot: incident });
  return <article className="ec-detail" aria-label="Chi tiết sự cố">
    <header className="ec-detail-header">
      <div className="ec-detail-kicker">
        {!fall && <Siren className="ec-sos-icon" size={25}/>}
        <h3>{incidentSource(incident)}</h3>
        <Badge status={incident.status} fall={fall} resolved={history && !!incident.resolvedAt && account.role === 'ADMIN'}/>
        <span className="ec-reference" title="Mã tra cứu">#{incident.incidentId.slice(-8).toUpperCase()}</span>
      </div>
      <div className="ec-detail-meta">
        <span title={info.endpoint}><MapPin size={17}/>{[place, floorName].filter(Boolean).join(' · ')}</span>
        <span><Bot size={18}/>{info.robot}</span>
        <span title={stamp(incident.occurredAt)}><Clock3 size={16}/>
          <time dateTime={incident.occurredAt}>{finished ? historyStamp(incident.occurredAt, true)
            : Number.isFinite(delay) && delay >= 0 && delay < 1440 ? clockTime(incident.occurredAt) : stamp(incident.occurredAt)}</time>
        </span>
        <Severity value={incident.severity}/>
      </div>
    </header>
    <Freshness at={at} failed={!!error} onlyWarning />
    {retained && <p className="ec-inline-warning" role="status">Đang giữ chi tiết đã chọn. Sự cố này không còn trong trang danh sách hiện tại.</p>}
    {error && <div className="ec-notice ec-error" role="alert"><span>{error} Đang giữ chi tiết cũ, tạm khóa thao tác.</span><button className="ec-text-button" onClick={() => setRetry(value => value + 1)}>Tải lại chi tiết</button></div>}
    {open && (!fall || incidentOverdue(incident)) && <div className={`ec-wait-banner ${incidentOverdue(incident) ? 'is-overdue' : ''}`}>
      <strong><Clock3 size={18}/>{delay > 0 ? `Đã chờ ${delay} phút` : elapsed(incident.occurredAt)}</strong>
      <span>{incident.acknowledgedByAccountId ? info.owner : info.responder ? `Đã điều phối · ${info.responder}` : 'Chưa có người phụ trách'}</span>
    </div>}
    {restricted && <p className="ec-inline-warning">Sự cố đang do nhân viên khác phụ trách. Theo dõi tiến trình hoặc liên hệ người phụ trách.</p>}
    <div className={`ec-media-grid ${showCamera && showSnapshot ? 'ec-with-snapshot' : ''}`}>
      {showCamera && <IncidentCamera incident={incident} account={account} robotName={info.robot} onChange={acceptMedia} />}
      {showSnapshot && <IncidentSnapshot snapshot={snapshot} robotName={info.robot} occurredAt={incident.occurredAt}/>}
      <IncidentMap incident={incident} info={info} floorName={floorName}/>
      {showAssignment && (routingPanel || <section className="ec-assignment"><h4><UsersRound size={19}/>Điều phối hỗ trợ</h4><ResponderInfo incident={incident} info={info}/></section>)}
    </div>
    {finished && <IncidentOutcome incident={incident} info={info}/>}
    {primary && <section className="ec-next-step">
      <span>{guidance}</span>
      <div className="ec-step-actions">
        {actions.includes('false-alarm') && <button className="ec-button ec-false-alarm" aria-label="Đánh dấu báo động nhầm"
          disabled={!!error} onClick={() => openDialog('false-alarm')}>Báo động nhầm</button>}
        <button className="ec-button ec-primary" disabled={!!error || primary === 'confirm' && !ready}
          title={primary === 'confirm' && !ready ? 'Mở camera và chờ kết nối để xác minh' : undefined}
          onClick={() => openDialog(primary)}><Check size={17}/>{INCIDENT_ACTIONS[primary].title}</button>
      </div>
    </section>}
    {pendingReview && !ready && <p className="ec-review-note"><Info size={16}/>Chỉ xác nhận khi có hình trực tiếp của đúng sự cố. Nếu mất hình, giữ cảnh báo và kiểm tra trực tiếp.</p>}
    {showCamera && routingPanel}
    {inlineProgress && <section className="ec-progress-panel">
      <h4><ListChecks size={19}/>Tiến trình xử lý</h4>
      <IncidentProgress incident={incident}/>
    </section>}
    <IncidentDetailsList incident={incident} info={info} tick={tick} snapshot={snapshot}
      showOwner={!finished && !showAssignment && !routing} showProgress={!finished && !inlineProgress}/>
    <div className="ec-detail-footer">
      <span>Trạng thái robot được theo dõi riêng.</span>
      <Link to="/admin/live-operations">Mở vận hành trực tiếp <ArrowUpRight size={15}/></Link>
    </div>
    {dialog && !monitoring && <IncidentDialog {...dialog} account={account} accept={accept} latest={() => current.current}
      latestMedia={() => currentMedia.current} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); onSaved(); }} />}
  </article>;
}

function IncidentDialog({ action, snapshot, account, accept, latest, latestMedia, onClose, onSaved }) {
  const ref = useRef(null), lock = useRef(false), controller = useRef(null);
  const [busy, setBusy] = useState(false), [note, setNote] = useState(''), [confirmed, setConfirmed] = useState(false), [error, setError] = useState('');
  const config = INCIDENT_ACTIONS[action];
  useEffect(() => { const previousFocus = document.activeElement; ref.current?.showModal(); return () => { controller.current?.abort(); if (previousFocus?.isConnected) previousFocus.focus(); }; }, []);
  const submit = async event => {
    event.preventDefault(); if (lock.current) return;
    setError('');
    if (getSession()?.account?.accountId !== account.accountId) { setError('Tài khoản đăng nhập đã thay đổi. Hãy tải lại trang.'); return; }
    if (!confirmed) { setError('Vui lòng kiểm tra thông tin và xác nhận thao tác.'); return; }
    if (config.note && !note.trim()) { setError('Vui lòng ghi rõ kết quả hoặc lý do xử lý.'); return; }
    lock.current = true; setBusy(true); controller.current = new AbortController();
    const signal = controller.current.signal;
    try {
      const received = await getIncident(snapshot.incidentId, signal);
      if (signal.aborted) return;
      const fresh = accept(received);
      assertIncidentAction(action, snapshot, fresh, account);
      if (action === 'confirm') {
        const media = latestMedia();
        if (!activeFallReview(media, fresh, account)) throw Error('MEDIA_FALL_REVIEW_NOT_ACTIVE');
        const session = await getIncidentMediaSession(media.session.sessionId, signal);
        const latestReview = latestMedia();
        if (!activeFallReview(latestReview, fresh, account) || latestReview.session.sessionId !== session.sessionId
          || !activeFallReview({ ...latestReview, session, checkedAt: Date.now() }, fresh, account)) throw Error('MEDIA_FALL_REVIEW_NOT_ACTIVE');
      }
      assertIncidentAction(action, snapshot, latest() || fresh, account);
      if (signal.aborted) return;
      const output = await actOnIncident(snapshot.incidentId, action, { note, signal });
      if (signal.aborted) return;
      if (output?.incidentId !== snapshot.incidentId || output.status !== config.next) throw Error('Máy chủ chưa xác nhận kết quả thao tác. Hãy tải lại sự cố.');
      accept(output);
      toast.success(`Đã thực hiện: ${config.title.toLowerCase()}.`);
      onSaved();
    } catch (cause) { if (!signal.aborted) toast.error('Không thể xử lý sự cố', emergencyError(cause)); }
    finally { lock.current = false; setBusy(false); }
  };
  return <dialog className="ec-dialog" ref={ref} aria-label={config.title} onCancel={event => { if (busy) event.preventDefault(); else onClose(); }}><header><div><small>XÁC NHẬN THAO TÁC</small><h3>{config.title}</h3></div><button type="button" className="ec-text-button" aria-label="Đóng biểu mẫu" disabled={busy} onClick={onClose}>Đóng</button></header><p>{config.description}</p><div className="ec-dialog-context"><Badge status={snapshot.status} /><span>#{snapshot.incidentId.slice(-8).toUpperCase()}</span></div><form onSubmit={submit}><fieldset disabled={busy}>{config.note && <label>Ghi chú xử lý<textarea aria-label="Ghi chú xử lý" value={note} onChange={event => setNote(event.target.value)} maxLength={4000} required placeholder={action === 'false-alarm' ? 'Nêu tình huống đã kiểm tra và lý do xác định báo động nhầm…' : 'Nêu kết quả kiểm tra và cách xử lý thực tế…'} /></label>}<label className="ec-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />{action === 'confirm' ? 'Tôi đã xem camera của sự cố này và xác nhận cần hỗ trợ.' : 'Tôi đã kiểm tra sự cố và xác nhận thao tác này.'}</label></fieldset>{error && <p className="ec-notice ec-error" role="alert">{error}</p>}<footer><button className="ec-button" type="button" disabled={busy} onClick={onClose}>Quay lại</button><button className={`ec-button ${action === 'false-alarm' ? 'ec-destructive' : 'ec-primary'}`} disabled={busy} type="submit">{busy ? 'Đang kiểm tra và gửi…' : 'Xác nhận'}</button></footer></form></dialog>;
}
