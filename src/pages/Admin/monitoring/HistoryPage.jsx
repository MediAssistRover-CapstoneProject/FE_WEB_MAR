import { Bot, Crosshair, ExternalLink, Eye, EyeOff, FileText, Image, Map, MapPin, PersonStanding, Scan, ScanLine, Siren } from 'lucide-react';
import { Fragment, useState } from 'react';
import { API_BASE_URL } from '../../../shared/api/client.js';
import { dateQuery, detectionLabels, evidenceUrl } from '../../../features/monitoring/monitoringModel.js';
import { useMonitoringCatalogs, useMonitoringData } from '../../../features/monitoring/useMonitoringData.js';
import {
  CatalogSelect, DateFields, Empty, Facts, FeedError, FeedStatus, FilterButton, Filters, Frame, Notice,
  RefreshButton, revealDetail, SelectField, Technical, number, stamp, day, clock,
} from './shared.jsx';
import MonitoringInbox, { InboxItem } from './MonitoringInbox.jsx';

const icons = {
  SUSPECTED_FALL: [PersonStanding, 'amber'], RESTRICTED_INTRUSION: [ScanLine, 'blue'],
  SOS_SIGNAL: [Siren, 'red'], OTHER: [Eye, 'purple'],
};

function evidenceInfo(reference) {
  const url = evidenceUrl(reference, API_BASE_URL);
  const image = url && /\.(png|jpe?g|webp|gif)$/i.test(new URL(url).pathname);
  return { url, image, label: image ? 'Có ảnh' : url ? 'Có liên kết' : reference ? 'Có tham chiếu' : 'Chưa có bằng chứng' };
}

export default function HistoryPage() {
  const catalogs = useMonitoringCatalogs(['robots', 'maps', 'zones']);
  const [draft, setDraft] = useState({}), [activeFilters, setActiveFilters] = useState({});
  const [error, setError] = useState(''), [page, setPage] = useState(0), [selectedId, setSelectedId] = useState(null);
  const feed = useMonitoringData('GET /api/v1/admin/monitoring/detections', { ...dateQuery(activeFilters), page, size: 20 });
  const detail = useMonitoringData('GET /api/v1/admin/monitoring/detections/{id}', {}, { path: { id: selectedId }, enabled: !!selectedId });
  const row = detail.value?.detectionEventId === selectedId ? detail.value : null;
  const rows = feed.value?.content || [], values = catalogs.values;
  const name = (type, key, value, field) => values[type]?.find(item => item[key] === value)?.[field] || (value ? `Mã ${value.slice(0, 8)}` : 'Chưa ghi nhận');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const clearSelection = () => setSelectedId(null);
  const apply = (next = draft) => {
    try {
      dateQuery(next);
      setActiveFilters(next);
      setFiltersOpen(false); setPage(0); clearSelection(); setError('');
    } catch (cause) { setError(cause.message); }
  };
  const reset = () => { setDraft({}); apply({}); };
  const filterLabels = [
    activeFilters.robotId && name('robots', 'robotId', activeFilters.robotId, 'robotName'),
    detectionLabels[activeFilters.type],
    activeFilters.from && 'Từ ' + activeFilters.from,
    activeFilters.to && 'Đến ' + activeFilters.to,
  ].filter(Boolean);
  const toolbar = <>
    <h2>Sự kiện ghi nhận <span className="mw-count">{number(feed.value?.totalElements)}</span></h2>
    <FilterButton open={filtersOpen} count={filterLabels.length} onClick={() => setFiltersOpen(!filtersOpen)} />
  </>;
  const filters = filtersOpen ? <Filters onApply={apply} onReset={reset} error={error}>
    <CatalogSelect label="Robot" value={draft.robotId} onChange={robotId => setDraft({ ...draft, robotId })}
      rows={values.robots} idKey="robotId" nameKey="robotName" />
    <SelectField label="Loại sự kiện" value={draft.type} onChange={type => setDraft({ ...draft, type })} options={Object.entries(detectionLabels)} />
    <DateFields value={draft} onChange={setDraft} />
  </Filters> : filterLabels.length > 0 && <div className="mw-applied">
    <span>{filterLabels.join(' · ')}</span><button type="button" className="mw-link" onClick={reset}>Đặt lại</button>
  </div>;
  const info = !selectedId ? <Empty title="Chọn một ghi nhận">Thông tin thời gian, vị trí và bằng chứng sẽ xuất hiện tại đây.</Empty> : <>
    <FeedError feed={detail} />
    {!row ? !detail.error && <p role="status">Đang tải chi tiết…</p> : <>
      <div>
        <h3>{detectionLabels[row.eventType] || row.eventType}</h3>
        <p className="mw-muted">{stamp(row.detectedAt)} · Giờ Việt Nam</p>
      </div>
      {(detail.stale || detail.loading) && <FeedStatus feed={detail} />}
      <Facts items={[
        ['Robot', name('robots', 'robotId', row.robotId, 'robotName'), Bot],
        ['Khu vực', name('zones', 'zoneId', row.zoneId, 'zoneName'), MapPin],
        ['Bản đồ', name('maps', 'mapId', row.mapId, 'mapName'), Map],
        [row.locationBasis === 'OBJECT' ? 'Vị trí đối tượng (m)' : 'Vị trí ghi nhận (m)',
          row.xM != null && row.yM != null ? `X: ${row.xM} · Y: ${row.yM}` : 'Chưa ghi nhận', Crosshair],
        ['Độ tin cậy', typeof row.confidenceScore === 'number' && row.confidenceScore >= 0 && row.confidenceScore <= 1
          ? <span className="mw-badge mw-green">{number(row.confidenceScore * 100, '%')}</span> : 'Chưa ghi nhận', Scan],
      ]} />
      <Evidence key={row.detectionEventId} reference={row.evidenceRef} />
      <Technical value={row} />
    </>}
  </>;
  return <Frame title="Lịch sử giám sát" feed={feed} actions={
    <RefreshButton feed={{ ...feed, refresh: () => { feed.refresh(); detail.refresh(); } }} />}>
    {catalogs.warning && <Notice>{catalogs.warning}</Notice>}
    <FeedError feed={feed} />
    <MonitoringInbox toolbar={toolbar} filters={filters} listLabel="Danh sách sự kiện giám sát"
      detailLabel="Chi tiết sự kiện" detailId="mw-history-detail" selectedId={selectedId} onClose={clearSelection}
      feed={feed} page={page} onPage={value => { setPage(value); clearSelection(); }} detail={info}>
      {!rows.length && !feed.loading && <Empty title="Chưa có ghi nhận phù hợp">Thử khoảng thời gian khác hoặc kiểm tra nguồn ghi nhận từ robot.</Empty>}
      {rows.map((item, i) => {
        const date = day(item.detectedAt);
        const [icon, tone] = icons[item.eventType] || icons.OTHER;
        const evidence = evidenceInfo(item.evidenceRef);
        return <Fragment key={item.detectionEventId}>
          {(!i || day(rows[i - 1].detectedAt) !== date) && <div className="mw-day">
            {date === day(Date.now()) && 'Hôm nay · '}{date || 'Chưa ghi nhận ngày'}
          </div>}
          <InboxItem icon={icon} tone={tone} active={selectedId === item.detectionEventId}
            onClick={() => { setSelectedId(item.detectionEventId); revealDetail('mw-history-detail', true); }}
            title={detectionLabels[item.eventType] || item.eventType}
            description={[name('robots', 'robotId', item.robotId, 'robotName'), item.zoneId && name('zones', 'zoneId', item.zoneId, 'zoneName')].filter(Boolean).join(' · ')}
            meta={<><time>{clock(item.detectedAt) || '—'}</time><span>{evidence.image && <Image />}{evidence.label}</span></>} />
        </Fragment>;
      })}
    </MonitoringInbox>
  </Frame>;
}

function Evidence({ reference }) {
  const [preview, setPreview] = useState(false), [failed, setFailed] = useState(false);
  const { url, image } = evidenceInfo(reference);
  return <section className="mw-evidence">
    <header>
      <h4>Bằng chứng</h4>
      {url && <a className="mw-link" href={url} target="_blank" rel="noopener noreferrer">Mở nguồn bằng chứng <ExternalLink /></a>}
    </header>
    {!url && <p>{reference ? 'Máy chủ lưu mã tham chiếu bằng chứng, chưa cung cấp liên kết xem trực tiếp.' : 'Ghi nhận này chưa có bằng chứng đính kèm.'}</p>}
    {url && <>
      {preview && (failed ? <p role="status">Chưa tải được ảnh. Bạn có thể mở nguồn bằng chứng để kiểm tra quyền truy cập.</p>
        : <img src={url} alt="Ảnh bằng chứng của ghi nhận đã chọn" referrerPolicy="no-referrer" onError={() => setFailed(true)} />)}
      <div>
        <span>{image ? <Image /> : <FileText />}{new URL(url).pathname.split('/').pop() || 'Tệp đính kèm'}</span>
        {image && <button type="button" className="mw-button" aria-expanded={preview} onClick={() => setPreview(!preview)}>
          {preview ? <EyeOff /> : <Eye />}{preview ? 'Ẩn ảnh' : 'Xem ảnh'}
        </button>}
      </div>
    </>}
  </section>;
}
