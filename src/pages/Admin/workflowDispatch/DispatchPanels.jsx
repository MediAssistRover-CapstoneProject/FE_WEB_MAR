import { useState } from 'react';
import { Link } from 'react-router-dom';
import AdminNotificationLink from '../../../app/layouts/AdminNotificationLink.jsx';
import { statusInfo } from '../../../features/operations/liveOperations.js';
import { serviceLabels } from '../../../features/workflows/dispatchModel.js';
import { Icon, Modal } from '../../../shared/ui/WorkspaceControls.jsx';

const services = {
  PATROL: 'shield', DELIVERY: 'package', NAVIGATION: 'navigate', GUIDANCE: 'navigate',
  ESCORT: 'route', MAPPING: 'map', ROBOT_TEST: 'robot', AUTO_CHARGING: 'battery',
};
const labels = {
  ...serviceLabels, MAPPING: 'Bản đồ', ROBOT_TEST: 'Kiểm tra robot', AUTO_CHARGING: 'Sạc tự động', GUIDANCE: 'Dẫn đường',
};
const searchKey = text => text.trim().toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const serviceLabel = type => labels[type] || type || 'Khác';

export function ServiceIcon({ type }) {
  const icon = services[type] || 'workflow';
  return <span className={'wd-symbol wd-symbol-' + icon}><Icon name={icon} /></span>;
}

export function Badge({ status }) {
  const info = statusInfo(status);
  return <span className={'wd-badge wd-' + info.tone}>{info.label}</span>;
}

export function DispatchHeading({ ready, total, loading, failed, onRefresh, locked }) {
  return <header className="wd-heading">
    <div>
      <div className="wd-path">Tự động hóa <Icon name="chevron" /> Điều phối</div>
      <h1>Điều phối quy trình</h1>
    </div>
    <div className="wd-actions">
      <span className={'wd-badge wd-availability ' + (loading || failed ? '' : ready ? 'wd-success' : 'wd-waiting')} role="status">
        {loading ? 'Đang tải…' : failed ? 'Chưa có dữ liệu' : `${ready}/${total} robot sẵn sàng`}
      </span>
      <button className="wd-button wd-refresh" aria-label="Làm mới" title="Làm mới" disabled={loading || locked} onClick={onRefresh}>
        <Icon name="refresh" />
      </button>
      <Link className="wd-button wd-live" to="/admin/live-operations" aria-label="Vận hành trực tiếp" title="Vận hành trực tiếp">
        <span>Vận hành trực tiếp</span><Icon name="launch" />
      </Link>
      <AdminNotificationLink />
    </div>
  </header>;
}

export function WorkflowPicker({ catalog, workflowId, loading, failed, disabled, onSelect, open, onClose }) {
  const [search, setSearch] = useState('');
  const [service, setService] = useState('');
  const query = searchKey(search);
  const available = catalog.workflows.filter(item => {
    const kind = catalog.deliveryTimeouts.kindById.get(item.workflowId);
    const currentId = catalog.deliveryTimeouts.active[kind]?.workflow.workflowId;
    return !currentId || item.workflowId === currentId;
  });
  const types = [...new Set(available.map(item => item.serviceType).filter(Boolean))];
  const visible = available.filter(item => (!service || item.serviceType === service) &&
    searchKey(`${item.workflowName} ${item.workflowCode}`).includes(query));
  const heading = <>Chọn quy trình <span className="wd-count" title="Số quy trình trong danh sách">{visible.length}</span></>;
  const picker = <>
    <div className="wd-filters">
      <div className="wd-control">
        <Icon name="search" />
        <input type="search" aria-label="Tìm quy trình" placeholder="Tìm tên hoặc mã…" value={search}
          onChange={event => setSearch(event.target.value)} />
      </div>
      <div className="wd-control wd-filter">
        <Icon name="filter" />
        <select aria-label="Loại quy trình" value={service} title={serviceLabel(service || 'Tất cả')}
          onChange={event => setService(event.target.value)}>
          <option value="">Tất cả</option>
          {types.map(type => <option value={type} key={type}>{serviceLabel(type)}</option>)}
        </select>
      </div>
    </div>
    <div className="wd-workflow-list" key={query + ':' + service}>
      {loading && <p className="wd-empty" role="status">Đang tải quy trình…</p>}
      {!loading && !failed && !visible.length && <div className="wd-empty">
        {query || service ? <>
          <strong>Không tìm thấy quy trình</strong>
          <button className="wd-button" onClick={() => { setSearch(''); setService(''); }}>Xóa bộ lọc</button>
        </> : <>
          <strong>Chưa có quy trình đã phát hành</strong>
          <Link to="/workflow">Mở thiết kế quy trình ↗</Link>
        </>}
      </div>}
      {!loading && visible.map(item => {
        const selected = item.workflowId === workflowId;
        return <button key={item.workflowId} className="wd-choice" aria-pressed={selected}
          title={[item.workflowName, item.workflowCode, item.description].filter(Boolean).join('\n')}
          disabled={disabled || failed} onClick={() => onSelect(item.workflowId)}>
          <ServiceIcon type={item.serviceType} />
          <span className="wd-choice-copy">
            <strong>{item.workflowName}</strong>
            <small>{query && searchKey(item.workflowCode || '').includes(query) ? item.workflowCode : serviceLabel(item.serviceType)} · v{item.versionNo}</small>
          </span>
          {selected && <span className="wd-selected-check"><Icon name="check" /></span>}
        </button>;
      })}
    </div>
  </>;
  return open ? <Modal title={heading} onClose={onClose}>
    <div className="wd-library wd-picker-dialog">{picker}</div>
  </Modal> : <aside className="wd-panel wd-library" aria-label="Chọn quy trình">
    <h2>{heading}</h2>{picker}
  </aside>;
}

export function RecentJobs({ jobs, catalog, receivedAt, error, onMonitor, activeId }) {
  return <section className="wd-panel wd-recent" aria-label="Nhiệm vụ gần đây">
    <header className="wd-recent-heading">
      <h2>Nhiệm vụ gần đây</h2>
      {receivedAt && !error && <span className="wd-updated" title={'Cập nhật lúc ' + receivedAt.toLocaleTimeString('vi-VN')}>Cập nhật mỗi 5 giây</span>}
      <Link to="/admin/live-operations">Xem tất cả <Icon name="launch" /></Link>
    </header>
    {error && <p className="wd-error" role="alert">Chưa cập nhật được nhiệm vụ: {error}</p>}
    {jobs.length > 0 && <div className="wd-job-list">
      <div className="wd-job-head" aria-hidden="true">
        <span>Nhiệm vụ</span><span>Mã nhiệm vụ</span><span>Robot</span><span>Trạng thái</span>
      </div>
      {jobs.map(job => {
        const workflow = catalog.workflows.find(item => item.workflowId === job.workflowId);
        const robot = catalog.robots.find(item => item.robotId === job.robotId);
        const name = workflow?.workflowName || job.workflowName || job.jobCode;
        return <button key={job.jobId} className="wd-job" onClick={() => onMonitor(job)}
          aria-current={activeId === job.jobId ? 'true' : undefined}>
          <span className="wd-job-name"><ServiceIcon type={workflow?.serviceType} /><strong title={name}>{name}</strong></span>
          <span className="wd-job-code" title={job.jobCode}>{job.jobCode}</span>
          <span className="wd-job-robot">{robot?.robotName || robot?.robotCode || 'Chưa phân robot'}</span>
          <Badge status={job.status} />
          <Icon name="chevron" />
        </button>;
      })}
    </div>}
    {!error && !jobs.length && <p className="wd-empty">{receivedAt ? 'Chưa có nhiệm vụ gần đây.' : 'Đang tải nhiệm vụ…'}</p>}
  </section>;
}
