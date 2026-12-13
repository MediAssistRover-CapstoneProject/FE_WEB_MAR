import { useEffect, useState } from 'react';
import {
  Bell, Bot, CalendarDays, ChevronDown, ChevronUp, Clock3, Cpu, FileText, ListChecks, Map as MapIcon,
  MapPin, Minus, Package, Plus, Settings, ShieldCheck, Siren, UserRound, Users, Workflow, X,
} from 'lucide-react';
import { getSession } from '../../../shared/session/session.js';
import { auditActors, dateQuery, isUuid, presetRange } from '../../../features/monitoring/monitoringModel.js';
import { useMonitoringCatalogs, useMonitoringData } from '../../../features/monitoring/useMonitoringData.js';
import RecordDetails from '../resources/RecordDetails.jsx';
import {
  DateFields, Empty, Facts, FeedError, Field, FilterButton, Filters, Frame, Metrics,
  Pager, RefreshButton, SelectField, clock, day, number, stamp,
} from './shared.jsx';
import './audit.css';

const commonActions = ['LOGIN_SUCCEEDED', 'LOGOUT', 'TOKEN_REFRESHED', 'JOB_CREATED', 'JOB_CANCELLED', 'ALERT_ACKNOWLEDGED', 'ALERT_RESOLVED', 'ALERT_CLOSED', 'WORKFLOW_CREATED', 'WORKFLOW_PUBLISHED', 'MAP_ACTIVATED'];
const commonEntities = ['Account', 'Job', 'Workflow', 'Robot', 'Map', 'Alert', 'EmergencyIncident', 'Shift', 'SystemSetting'];
const actions = new Map([
  ['LOGIN_SUCCEEDED', 'Đăng nhập thành công'], ['LOGOUT', 'Đăng xuất'], ['TOKEN_REFRESHED', 'Làm mới phiên đăng nhập'],
  ['JOB_SUCCEEDED', 'Hoàn tất công việc'], ['PUBLISHED_WORKFLOW_JOB_CREATED', 'Tạo công việc từ quy trình'],
  ['ALERT_ACKNOWLEDGED', 'Tiếp nhận cảnh báo'], ['ALERT_RESOLVED', 'Xử lý cảnh báo'], ['ALERT_CLOSED', 'Đóng cảnh báo'],
  ['WORKFLOW_CLONED', 'Sao chép quy trình'], ['WORKFLOW_VALIDATED', 'Kiểm tra quy trình'],
  ['WORKFLOW_GRAPH_REPLACED', 'Thay sơ đồ quy trình'], ['WORKFLOW_START_STEP_SET', 'Chọn bước đầu quy trình'],
  ['REPORT_CSV_EXPORTED', 'Xuất báo cáo CSV'], ['BATTERY_RETURN_REQUESTED', 'Yêu cầu về sạc'],
  ['DELIVERY_PICKUP_CONFIRMED', 'Xác nhận lấy hàng'], ['DELIVERY_HANDOFF_CONFIRMED', 'Xác nhận bàn giao'],
  ['EMERGENCY_ACKNOWLEDGED', 'Tiếp nhận sự cố'], ['EMERGENCY_HANDLING_STARTED', 'Bắt đầu xử lý sự cố'],
  ['RESTRICTED_ALERT_FALSE_ALARM', 'Báo nhầm tại vùng cấm'], ['EMERGENCY_CLOSED', 'Đóng sự cố'],
  ['PASSWORD_CHANGED', 'Đổi mật khẩu'], ['PASSWORD_RESET_BY_ADMIN', 'Đặt lại mật khẩu'],
  ['EMERGENCY_RESOLVED', 'Xử lý sự cố'], ['EMERGENCY_FALSE_ALARM', 'Xác nhận báo nhầm'],
]);
const entities = new Map([
  ['Account', ['Tài khoản', UserRound]], ['Job', ['Công việc', Package]], ['Workflow', ['Quy trình', Workflow]],
  ['Robot', ['Robot', Bot]], ['Map', ['Bản đồ', MapIcon]], ['Alert', ['Cảnh báo', Bell]],
  ['EmergencyIncident', ['Sự cố', Siren]], ['Shift', ['Ca trực', CalendarDays]],
  ['SystemSetting', ['Cài đặt hệ thống', Settings]], ['Endpoint', ['Điểm đích', MapPin]],
  ['EndpointGroup', ['Nhóm điểm đích', MapPin]], ['EndpointGroupMember', ['Điểm trong nhóm', MapPin]],
  ['Room', ['Phòng', MapIcon]], ['Floor', ['Tầng', MapIcon]], ['Zone', ['Vùng', MapIcon]],
  ['Schedule', ['Lịch chạy', CalendarDays]], ['PatrolRoute', ['Tuyến tuần tra', MapIcon]],
  ['DeliveryRequest', ['Yêu cầu giao hàng', Package]], ['ServiceRequest', ['Yêu cầu dịch vụ', FileText]],
  ['JobReport', ['Báo cáo công việc', FileText]], ['StaffProfile', ['Hồ sơ nhân viên', UserRound]],
  ['HospitalInformation', ['Thông tin bệnh viện', FileText]], ['HospitalInformationArticle', ['Bài viết', FileText]],
  ['Step', ['Bước quy trình', Workflow]], ['Task', ['Tác vụ', Workflow]], ['StepTransition', ['Chuyển bước', Workflow]],
]);
const subjects = new Map([...entities].map(([type, [name]]) => [
  type.replace(/[A-Z]/g, (letter, i) => i ? '_' + letter : letter).toUpperCase(), name.toLowerCase(),
]));
const verbs = new Map([
  ['CREATED', 'Tạo'], ['UPDATED', 'Cập nhật'], ['PUBLISHED', 'Phát hành'], ['ARCHIVED', 'Lưu trữ'],
  ['ACTIVATED', 'Kích hoạt'], ['DEACTIVATED', 'Ngừng sử dụng'], ['CANCELLED', 'Hủy'],
  ['RESTORED', 'Khôi phục'], ['RETIRED', 'Ngừng sử dụng'], ['DELETED', 'Xóa'], ['FORCE_DELETED', 'Xóa vĩnh viễn'],
]);
function actionLabel(code) {
  if (actions.has(code)) return actions.get(code);
  const [, subject, verb] = /^(.*?)(?:_(FORCE_DELETED|[A-Z]+))$/.exec(code) || [];
  if (subjects.has(subject) && verbs.has(verb)) return verbs.get(verb) + ' ' + subjects.get(subject);
  return '';
}
const filterKeys = ['actionCode', 'entityType', 'accountId', 'from', 'to'];

function Actor({ item }) {
  const name = item.actorUsername || (item.accountId ? 'Chưa rõ tài khoản' : 'Hệ thống');
  const initials = name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return <div className="au-actor">
    <span className="au-avatar" aria-hidden="true">{item.accountId ? initials : <Cpu />}</span>
    <strong>{name}</strong>
  </div>;
}

function AuditDetail({ detail, id }) {
  const row = detail.value?.auditLogId === id ? detail.value : null;
  return <section className="au-detail" id="mw-audit-detail" aria-label="Chi tiết nhật ký kiểm toán" aria-busy={detail.loading}>
    <FeedError feed={detail} />
    {!row && !detail.error && <p role="status">Đang tải chi tiết…</p>}
    {row && <>
      <div className="au-changes">
        <article>
          <h4><Minus aria-hidden="true" />Trước thay đổi</h4>
          {Object.keys(row.beforeData || {}).length ? <RecordDetails value={row.beforeData} /> : <p>Không có dữ liệu trước thay đổi.</p>}
        </article>
        <article>
          <h4><Plus aria-hidden="true" />Sau thay đổi</h4>
          {Object.keys(row.afterData || {}).length ? <RecordDetails value={row.afterData} /> : <p>Không có dữ liệu sau thay đổi.</p>}
        </article>
      </div>
      <details className="mw-technical">
        <summary>Mã tham chiếu và thông tin kỹ thuật</summary>
        <Facts items={[
          ['Mã nhật ký', row.auditLogId], ['Mã tài khoản', row.accountId], ['Loại đối tượng', row.entityType],
          ['Mã đối tượng', row.entityId], ['Mã tương quan', row.correlationId], ['Địa chỉ IP', row.ipAddress],
          ['Trình duyệt', row.userAgent],
        ]} />
      </details>
    </>}
  </section>;
}

function AuditRow({ item, expanded, onToggle, detail }) {
  const [entity, EntityIcon] = entities.get(item.entityType) || [item.entityType || 'Chưa ghi nhận', FileText];
  const label = actionLabel(item.actionCode);
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <>
    <tr className={expanded ? 'au-row is-selected' : 'au-row'}>
      <td><time dateTime={item.occurredAt || undefined} title={stamp(item.occurredAt)}>
        <strong>{clock(item.occurredAt) || 'Chưa ghi nhận'}</strong>
        {item.occurredAt && <small>{day(item.occurredAt)}</small>}
      </time></td>
      <td><Actor item={item} /></td>
      <td>
        <strong>{label || item.actionCode || 'Chưa ghi nhận'}</strong>
        {label && <small className="au-code">{item.actionCode}</small>}
      </td>
      <td><span className="au-entity" title={item.entityType}><EntityIcon aria-hidden="true" />{entity}</span></td>
      <td><button type="button" className="mw-link au-open-detail"
        aria-label={`${expanded ? 'Thu gọn' : 'Xem chi tiết'}: ${item.actionCode || 'hoạt động'}`}
        aria-expanded={expanded} aria-controls={expanded ? 'mw-audit-detail' : undefined} onClick={onToggle}>
        {expanded ? 'Thu gọn' : 'Chi tiết'}<Chevron aria-hidden="true" />
      </button></td>
    </tr>
    {expanded && <tr className="au-expanded"><td colSpan={5}>
      <AuditDetail detail={detail} id={item.auditLogId} />
    </td></tr>}
  </>;
}

export default function AuditPage() {
  const [draft, setDraft] = useState({}), [applied, setApplied] = useState({}), [appliedFilters, setAppliedFilters] = useState({});
  const [error, setError] = useState(''), [page, setPage] = useState(0), [selectedId, setSelectedId] = useState(null);
  const [actors, setActors] = useState([]), [customActor, setCustomActor] = useState(false);
  const [codes, setCodes] = useState({ actions: commonActions, entities: commonEntities });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const feed = useMonitoringData('GET /api/v1/admin/audit-logs', { ...applied, page, size: 20 });
  const rows = feed.value?.content || [], account = getSession()?.account;
  const detail = useMonitoringData('GET /api/v1/admin/audit-logs/{auditLogId}', {}, {
    path: { auditLogId: selectedId }, enabled: !!selectedId && rows.some(item => item.auditLogId === selectedId),
  });
  const catalogs = useMonitoringCatalogs(['admin/staff']);

  useEffect(() => {
    const staff = (catalogs.values['admin/staff'] || []).map(item => ({ accountId: item.account?.accountId, actorUsername: item.account?.fullName || item.account?.username }));
    const entries = feed.value?.content || [];
    setActors(previous => auditActors(previous, [...staff, ...entries], account));
    setCodes(previous => ({
      actions: [...new Set([...previous.actions, ...entries.map(item => item.actionCode).filter(Boolean)])],
      entities: [...new Set([...previous.entities, ...entries.map(item => item.entityType).filter(Boolean)])],
    }));
  }, [feed.value, catalogs.values, account?.accountId]);

  const apply = (values = draft) => {
    try {
      if (values.accountId && !isUuid(values.accountId)) throw Error('Mã tài khoản phải là UUID hợp lệ.');
      setApplied(dateQuery(values)); setAppliedFilters({ ...values }); setDraft({ ...values });
      setPage(0); setSelectedId(null); setError(''); setFiltersOpen(false);
    } catch (cause) { setError(cause.message); }
  };
  const reset = () => { setCustomActor(false); apply({}); };
  const removeFilter = key => {
    const next = { ...appliedFilters };
    if (key === 'date') { delete next.from; delete next.to; } else delete next[key];
    if (key === 'accountId') setCustomActor(false);
    apply(next);
  };
  const chips = [
    appliedFilters.actionCode && ['actionCode', actionLabel(appliedFilters.actionCode) || appliedFilters.actionCode],
    appliedFilters.entityType && ['entityType', entities.get(appliedFilters.entityType)?.[0] || appliedFilters.entityType],
    appliedFilters.accountId && ['accountId', actors.find(actor => actor.accountId === appliedFilters.accountId)?.actorUsername || appliedFilters.accountId],
    (appliedFilters.from || appliedFilters.to) && ['date', `${day(appliedFilters.from) || 'Từ đầu'} → ${day(appliedFilters.to) || 'Hiện tại'}`],
  ].filter(Boolean);
  const pending = filterKeys.some(key => (draft[key] || '') !== (appliedFilters[key] || ''));
  const latest = rows.filter(item => item.occurredAt && Number.isFinite(Date.parse(item.occurredAt))).reduce((value, item) => !value || Date.parse(item.occurredAt) > Date.parse(value) ? item.occurredAt : value, null);
  const actorCount = new Set(rows.filter(item => item.accountId).map(item => item.accountId)).size;
  const rangeFilters = filtersOpen ? draft : appliedFilters;
  const customAction = draft.actionCode && !codes.actions.includes(draft.actionCode);
  const customEntity = draft.entityType && !codes.entities.includes(draft.entityType);

  return <Frame className="au-page" title="Nhật ký kiểm toán" feed={feed} actions={<>
    <span className="au-readonly"><ShieldCheck aria-hidden="true" />Chỉ đọc</span>
    <RefreshButton feed={{ ...feed, refresh: () => { feed.refresh(); detail.refresh(); } }} />
  </>}>
    <Metrics items={[
      ['Tổng bản ghi', number(feed.value?.totalElements), null, ListChecks, 'blue'],
      ['Tài khoản trên trang', feed.value ? number(actorCount) : '—', null, Users, 'purple'],
      ['Gần nhất trên trang', latest ? <time dateTime={latest} title={stamp(latest)}>{clock(latest)}</time> : '—', null, Clock3, 'green'],
    ]} />
    <FeedError feed={feed} />
    <section className="mw-card au-logs" aria-label="Danh sách nhật ký">
      <div className="mw-toolbar">
        <h2>Lịch sử hoạt động</h2>
        <div className="mw-actions">
          <div className="mw-presets" role="group" aria-label="Chọn nhanh thời gian">
            {[0, 7, 30].map(days => {
              const range = days ? presetRange(days) : { from: '', to: '' };
              const active = (rangeFilters.from || '') === range.from && (rangeFilters.to || '') === range.to;
              return <button type="button" key={days} aria-pressed={active}
                onClick={() => filtersOpen ? setDraft({ ...draft, ...range }) : apply({ ...appliedFilters, ...range })}>
                {days ? days + ' ngày' : 'Toàn bộ'}
              </button>;
            })}
          </div>
          <FilterButton count={chips.length} open={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)} />
        </div>
      </div>

      {filtersOpen && <Filters onApply={() => apply()} onReset={reset} error={error}
        note={pending ? 'Có thay đổi chưa áp dụng' : 'Thời gian theo giờ Việt Nam (GMT+7)'}>
        <SelectField label="Hành động" value={draft.actionCode} onChange={actionCode => setDraft({ ...draft, actionCode })}
          options={[...codes.actions, ...(customAction ? [draft.actionCode] : [])].map(value => [value, actionLabel(value) || value])} />
        <SelectField label="Đối tượng" value={draft.entityType} onChange={entityType => setDraft({ ...draft, entityType })}
          options={[...codes.entities, ...(customEntity ? [draft.entityType] : [])].map(value => [value, entities.get(value)?.[0] || value])} />
        <SelectField label="Người thực hiện" value={customActor ? '__custom__' : draft.accountId}
          onChange={value => { setCustomActor(value === '__custom__'); setDraft({ ...draft, accountId: value === '__custom__' ? '' : value }); }}
          options={[...actors.map(item => [item.accountId, item.actorUsername]), ['__custom__', 'Nhập mã tài khoản khác…']]} />
        <DateFields value={draft} onChange={setDraft} />
        {customActor && <Field className="au-custom-actor" label="Mã tài khoản">
          <input value={draft.accountId || ''} onChange={event => setDraft({ ...draft, accountId: event.target.value.trim() })} placeholder="UUID tài khoản Admin hoặc Staff" />
        </Field>}
        <details className="au-advanced">
          <summary>Tra cứu nâng cao</summary>
          <div>
            <Field label="Mã hành động">
              <input value={draft.actionCode || ''} onChange={event => setDraft({ ...draft, actionCode: event.target.value.trim() })} placeholder="Nhập mã hành động khác" />
            </Field>
            <Field label="Loại đối tượng">
              <input value={draft.entityType || ''} onChange={event => setDraft({ ...draft, entityType: event.target.value.trim() })} placeholder="Nhập loại đối tượng khác" />
            </Field>
          </div>
        </details>
      </Filters>}

      {chips.length > 0 && <div className="au-applied" aria-label="Bộ lọc đang áp dụng">
        {chips.map(([key, label]) => <button type="button" key={key} onClick={() => removeFilter(key)}
          aria-label={`Bỏ bộ lọc: ${label}`} className="mw-button is-active">{label}<X aria-hidden="true" /></button>)}
        <button type="button" className="mw-link" onClick={reset}>Xóa bộ lọc</button>
      </div>}

      <div className="mw-table-scroll" aria-busy={feed.loading}>
        <table className="au-table">
          <caption className="mw-sr-only">Nhật ký hoạt động hệ thống</caption>
          <thead><tr>
            <th scope="col">Thời điểm</th>
            <th scope="col">Người thực hiện</th>
            <th scope="col">Hành động</th>
            <th scope="col">Đối tượng</th>
            <th scope="col"><span className="mw-sr-only">Chi tiết</span></th>
          </tr></thead>
          <tbody>{rows.map(item => <AuditRow key={item.auditLogId} item={item} detail={detail}
            expanded={selectedId === item.auditLogId}
            onToggle={() => setSelectedId(selectedId === item.auditLogId ? null : item.auditLogId)} />)}</tbody>
        </table>
        {!rows.length && feed.loading && <p className="au-loading" role="status">Đang tải nhật ký hoạt động…</p>}
        {!rows.length && !feed.loading && (feed.error ? <Empty title="Chưa tải được nhật ký">Bấm Thử lại để kết nối và tải dữ liệu.</Empty>
          : <Empty title="Chưa có hoạt động phù hợp">Thử thay đổi hành động, tài khoản hoặc khoảng thời gian tra cứu.</Empty>)}
      </div>
      <Pager data={feed.value} page={page} loading={feed.loading} onChange={value => { setPage(value); setSelectedId(null); }} />
    </section>
  </Frame>;
}
