import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from '../../shared/notifications/toast.js';
import { injectStyles } from '../../shared/ui/injectStyles.js';
import DispatchWorkspace from './DispatchWorkspace.jsx';
import WorkstationLayout from './WorkstationLayout.jsx';
import { MarButton } from './WorkstationButton.jsx';
import { figmaScreens } from './figmaScreens.js';
import useWorkstationCatalog from './useWorkstationCatalog.js';
import JobWorkspacePanels, { JobActions } from './jobs/JobWorkspacePanels.jsx';
import { ButtonFields, Field, NewJobFields, ProfileFields, RecordFields } from './jobs/DispatchForms.jsx';
import workstationStyles from './workstations.css?inline';

injectStyles('mediassist-style-pages-Workstations-WorkstationsPage-jsx', workstationStyles);

const statusHelp = {
  CREATED: 'Đã tạo, input hợp lệ nhưng chưa đưa vào hàng đợi.',
  QUEUED: 'Đang chờ robot hoặc tài nguyên.', ASSIGNED: 'Đã gán cho robot cụ thể.',
  RUNNING: 'Đang thực thi step hiện tại.', WAITING: 'Đang chờ event, người dùng hoặc Staff.',
  PAUSED: 'Tạm dừng có chủ đích và cần điều kiện tiếp tục.',
  SUCCEEDED: 'Đi tới transition COMPLETE_JOB hoặc step cuối thành công.',
  FAILED: 'Đi tới FAIL_JOB hoặc gặp lỗi không có nhánh xử lý.',
  CANCELLED: 'Đã hủy và hoàn thành thao tác an toàn hoặc compensation.',
};
const initialStation = { id: 'pharmacy', name: 'Pharmacy Counter', location: 'Endpoint', endpoint: 'EP-01 · Pharmacy Pickup', subscription: 'This workstation', enabled: true };
const initialButton = { label: 'Deliver to Room 305', workflow: 'Secure Medical Delivery', dispatch: 'Run immediately', repeat: 'Don’t repeat', changeRepeat: 'Off', changeRobot: 'Off · MAR-01', limit: '1', second: 'None' };
const initialJob = { description: 'Deliver medication to Room 305', robot: 'MAR-01', pickup: 'Pharmacy · EP-01', destination: 'Room 305', payload: 'PAYLOAD-104 · MEDICATION', compartment: 'COMP-01', session: 'SESSION-104', type: 'delivery' };
const initialHistory = [
  { id: 'JOB-DEL-103', type: 'delivery', destination: 'Room 305', status: 'SUCCEEDED' },
  { id: 'JOB-ESC-102', type: 'escort', destination: 'Outpatient Clinic', status: 'SUCCEEDED' },
  { id: 'JOB-DEL-101', type: 'delivery', destination: 'Room 305', status: 'CANCELLED' },
];
const simulationStages = [
  { label: 'Kiểm tra thông số quy trình', left: '84%', top: '23%' },
  { label: 'Rời điểm nhận thuốc', left: '84%', top: '42%' },
  { label: 'Đang qua hành lang chính', left: '60%', top: '64%' },
  { label: 'Đang tiếp cận điểm đến', left: '37%', top: '64%' },
  { label: 'Giao hàng hoàn tất', left: '23%', top: '79%' },
];
const titles = { stations: 'Điều phối', configuration: 'Điều phối — Cấu hình', ready: 'Điều phối — Quầy thuốc', disabled: 'Điều phối — Đã tắt', delivery: 'Điều phối — Công việc mới', request: 'Điều phối — Yêu cầu giao hàng', escort: 'Điều phối — Công việc hướng dẫn mới', 'review-delivery': 'Điều phối — Kiểm tra giao hàng', 'review-escort': 'Điều phối — Kiểm tra hướng dẫn', missing: 'Điều phối — Thiếu thông tin', button: 'Điều phối — Nút quy trình', working: 'Điều phối — Mô phỏng quy trình', prompt: 'Điều phối — Quầy thuốc', history: 'Điều phối — Quầy thuốc', 'escort-running': 'Công việc — Đang hướng dẫn bệnh nhân' };
const storageKey = 'mediassist-workstations-v1';
const validViews = new Set([...figmaScreens.map(screen => screen.view), 'running', 'waiting', 'paused', 'succeeded', 'failed', 'cancelled']);
function readSaved() { try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; } }

function Tile({ title, children, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return <Tag type={onClick ? 'button' : undefined} className="ws-tile" onClick={onClick}><strong>{title}</strong>{children && <span>{children}</span>}</Tag>;
}
function Parameter({ label, value, help }) { return <div className="ws-parameter"><span>{label}</span><div>{value}</div>{help && <small>{help}</small>}</div>; }

export default function WorkstationsPage({ sidebar }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requestedView = params.get('view') || 'stations';
  const view = validViews.has(requestedView) ? requestedView : 'stations';
  const [saved] = useState(readSaved);
  const [station, setStation] = useState({ ...initialStation, ...saved.station });
  const [stations, setStations] = useState(Array.isArray(saved.stations) ? saved.stations : [{ ...initialStation, ...saved.station }]);
  const [button, setButton] = useState({ ...initialButton, ...saved.button });
  const [stationDraft, setStationDraft] = useState(station);
  const [buttonDraft, setButtonDraft] = useState(button);
  const [job, setJob] = useState({ ...initialJob, type: requestedView.includes('escort') ? 'escort' : 'delivery' });
  const [activeJob, setActiveJob] = useState({ ...initialJob, id: 'JOB-DEL-104', status: 'RUNNING', ...saved.activeJob });
  const [history, setHistory] = useState(Array.isArray(saved.history) ? saved.history : initialHistory);
  const [search, setSearch] = useState('');
  const [errors, setErrors] = useState({});
  const [sequence, setSequence] = useState(saved.sequence || 104);
  const [simulationStep, setSimulationStep] = useState(0);
  const catalog = useWorkstationCatalog();
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify({ station, stations, button, activeJob, history, sequence })); } catch { /* UI remains usable if storage is unavailable. */ } }, [station, stations, button, activeJob, history, sequence]);
  useEffect(() => { if (!validViews.has(requestedView)) setParams({}, { replace: true }); }, [requestedView, setParams]);
  useEffect(() => {
    if (view !== 'working' || activeJob.status !== 'RUNNING') return undefined;
    setSimulationStep(0);
    let step = 0;
    const timer = window.setInterval(() => {
      step++;
      if (step >= simulationStages.length) {
        window.clearInterval(timer);
        setActiveJob((job) => ({ ...job, status: 'SUCCEEDED' }));
        toast.success('Hoàn tất mô phỏng.', activeJob.id);
      } else setSimulationStep(step);
    }, 1400);
    return () => window.clearInterval(timer);
  }, [view, activeJob.id, activeJob.status]);
  const source = figmaScreens.find(s => s.view === view);
  const go = next => { setSearch(''); setErrors({}); setParams(next === 'stations' ? {} : { view: next }); };
  const selectWorkspaceTab = id => id === 'workflow' ? navigate('/workflow') : go('stations');
  if (view === 'stations') {
    return (
      <WorkstationLayout sidebar={sidebar} screenId={source?.id} title="Điều phối" studio onSelectTab={selectWorkspaceTab}>
        <DispatchWorkspace definitions={catalog.workflows} loading={catalog.loading} error={catalog.error} />
      </WorkstationLayout>
    );
  }

  const endpointOptions = catalog.endpoints.filter((item) => item.active && item.accessible).map((item) => ({ value: item.endpointId, label: `${item.endpointCode} · ${item.endpointName}` }));
  const destinationOptions = [...catalog.rooms.filter((item) => item.active).map((item) => ({ value: item.roomId, label: `${item.roomCode} · ${item.roomName}` })), ...endpointOptions];
  const workflowOptions = catalog.workflows.map(item => ({
    value: item.workflowId,
    label: `${item.workflowCode} · ${item.workflowName}`,
  }));
  const selectedWorkflow = workflowOptions.find((item) => item.value === button.workflow) || workflowOptions.find((item) => /delivery/i.test(item.label)) || workflowOptions[0] || { value: button.workflow, label: button.workflow };
  function saveStation(value) { setStation(value); setStations(items => [...items.filter(item => item.id !== value.id), value]); }
  const editStation = () => { setStationDraft(station); go('configuration'); };
  const newJob = type => { setSimulationStep(0); setJob({ ...initialJob, type, description: type === 'escort' ? 'Escort patient to Room 305' : initialJob.description }); go(type); };
  const update = (key, value) => setJob(previous => ({ ...previous, [key]: value }));
  const action = (label, onClick, primary = false) => <MarButton variant={primary ? 'primary' : 'subtle'} className="ws-action" onClick={onClick}>{label}</MarButton>;
  function validate() {
    const invalid = {};
    if (!job.destination.trim()) invalid.destination = 'Chọn điểm đến có sẵn.';
    if (job.type === 'delivery' && !job.payload.trim()) invalid.payload = 'Chọn hoặc quét hàng cần vận chuyển.';
    if (job.type === 'delivery' && !job.pickup.trim()) invalid.pickup = 'Chọn điểm nhận hàng.';
    if (job.type === 'escort' && !job.session.trim()) invalid.session = 'Nhập phiên bệnh nhân.';
    if (Object.keys(invalid).length) { go('missing'); setErrors(invalid); return false; }
    return true;
  }
  const review = () => { if (validate()) go(`review-${job.type}`); };
  function createJob(immediate = false) {
    if (!station.enabled && immediate) {
      toast.error('Chưa chạy được nhiệm vụ mô phỏng', 'Cấu hình điều phối đang tắt.');
      go('disabled');
      return;
    }
    if (!validate()) return;
    const id = `JOB-${job.type === 'escort' ? 'ESC' : 'DEL'}-${sequence + 1}`;
    const next = { ...job, id, status: immediate ? 'RUNNING' : 'CREATED' };
    setSequence(sequence + 1); setSimulationStep(0); setActiveJob(next);
    if (immediate) toast.info('Đã bắt đầu mô phỏng', id);
    else toast.success('Đã tạo nhiệm vụ mô phỏng', id);
    go(immediate ? 'working' : 'created');
  }
  function setStatus(status) {
    const next = { ...activeJob, status }; setActiveJob(next);
    if (['SUCCEEDED', 'CANCELLED', 'FAILED'].includes(status)) setHistory(previous => [next, ...previous.filter(item => item.id !== next.id)]);
    go(status.toLowerCase());
  }
  const jobView = Object.keys(statusHelp).map(s => s.toLowerCase()).includes(view) || view === 'escort-running';
  const details = jobView || ['review-delivery', 'review-escort', 'missing'].includes(view);
  const currentStatus = view === 'escort-running' ? 'RUNNING' : view.toUpperCase();
  const title = titles[view] || `Công việc — ${currentStatus}`;
  let content, footer;

  if (view === 'configuration') {
    content = <ProfileFields
      draft={stationDraft}
      onChange={setStationDraft}
      errors={errors}
      endpointOptions={endpointOptions}
      catalog={catalog}
      onConfigure={() => { setButtonDraft(button); go('button'); }}
      onCancel={() => go('stations')}
    />;
    footer = action('Lưu hồ sơ điều phối', () => { if (!stationDraft.name.trim()) { setErrors({ name: 'Nhập tên hồ sơ điều phối.' }); return; } saveStation({ ...stationDraft, name: stationDraft.name.trim() }); toast.success('Đã cập nhật cấu hình điều phối.'); go(stationDraft.enabled ? 'ready' : 'disabled'); }, true);
  } else if (view === 'button') {
    content = <ButtonFields draft={buttonDraft} onChange={setButtonDraft} errors={errors}
      workflowOptions={workflowOptions} loading={catalog.loading} />;
    footer = action('Lưu nút', () => { if (!buttonDraft.label.trim() || Number(buttonDraft.limit) < 1 || !Number.isInteger(Number(buttonDraft.limit))) { setErrors({ label: !buttonDraft.label.trim() ? 'Nhập nhãn nút.' : '', limit: 'Nhập số nguyên dương.' }); return; } setButton(buttonDraft); toast.success('Đã cập nhật nút điều phối.'); go('configuration'); }, true);
  } else if (view === 'ready') {
    content = <><Tile title={'Sẵn sàng điều phối'}>MAR-01 is ready to receive a workflow dispatch.</Tile><h2>Quy trình có sẵn</h2>{action(`Điều phối ${selectedWorkflow.label}`, () => { setJob({ ...initialJob, type: /escort/i.test(selectedWorkflow.label) ? 'escort' : 'delivery' }); go('request'); }, true)}<Tile title={selectedWorkflow.label}>Khoa Dược → Phòng 305<br />{'Định nghĩa quy trình · '}{button.repeat}</Tile><p>{button.dispatch}{' · Inputs are ready for review.'}</p>{action('Lời nhắc người vận hành', () => go('prompt'))}{action('Lịch sử điều phối', () => go('history'))}{action('Điều phối quy trình mới', () => newJob('delivery'))}</>;
    footer = action('Sửa hồ sơ điều phối', editStation);
  } else if (view === 'disabled') {
    content = <><Tile title={'Hồ sơ điều phối đã tắt'}>Điều phối không khả dụng cho đến khi bật hồ sơ này.</Tile><Field label="Hồ sơ điều phối" value={station.name} readOnly /><Field label="Điểm đích liên kết" value={station.endpoint} readOnly />{action('Sửa cấu hình', editStation)}</>;
    footer = action('Bật hồ sơ điều phối', () => { saveStation({ ...station, enabled: true }); toast.success('Đã bật cấu hình điều phối.'); go('ready'); }, true);
  } else if (['delivery', 'escort'].includes(view)) {
    content = <NewJobFields
      job={job}
      workflow={button.workflow}
      workflowOptions={workflowOptions}
      endpointOptions={endpointOptions}
      destinationOptions={destinationOptions}
      catalog={catalog}
      onChange={update}
      onSwitchType={newJob}
      onWorkflowChange={value => {
        const selected = workflowOptions.find(item => item.value === value);
        setButton(current => ({ ...current, workflow: value }));
        setJob(current => ({ ...current, type: /escort/i.test(selected?.label || '') ? 'escort' : 'delivery' }));
      }}
    />;
    footer = action(job.type === 'escort' ? 'Tạo công việc' : 'Kiểm tra thông số công việc', review, true);
  } else if (view === 'request') {
    content = <><h2>Điều phối theo cấu hình sẵn</h2>{[['Nút bấm', button.label], ['Pickup', job.pickup], ['Điểm đến', job.destination], ['Phiên bản quy trình', `${button.workflow} · 1.0.0`], ['Robot', job.robot]].map(([label, value]) => <Field key={label} label={label} value={value} readOnly />)}{action('Kiểm tra thông số điều phối', review)}{action('Quay lại Điều phối', () => go('ready'))}</>;
    footer = action('Điều phối công việc', () => createJob(true), true);
  } else if (view === 'working') {
    const activeStage = simulationStages[simulationStep];
    const percent = Math.round(((simulationStep + 1) / simulationStages.length) * 100);
    const complete = activeJob.status === 'SUCCEEDED';
    content = <><h2>{complete ? 'Mô phỏng hoàn tất' : 'Mô phỏng quy trình'}</h2><Tile title={complete ? '✓ Job completed' : `Đang chạy · ${percent}%`}>{complete ? 'Robot mô phỏng đã đến đích.' : activeStage.label}<br />{activeJob.type === 'escort' ? 'Hướng dẫn bệnh nhân' : 'Giao vật tư y tế'}{' · '}{activeJob.id}</Tile><Tile title={'Tuyến đường'}>{activeJob.pickup}{' → '}{activeJob.destination}<br />MAR-01 · Browser simulation only</Tile><div className="ws-simulation-progress" aria-label={`Tiến độ mô phỏng: ${percent}%`}><i style={{ width: `${percent}%` }} /></div><p>{complete ? 'Đã ghi nhận thành công. Bạn có thể xem công việc hoặc tạo lượt điều phối mới.' : 'Robot tự chạy trong mô phỏng. Không dùng điều khiển thủ công hay gửi lệnh đến robot thật.'}</p></>;
    footer = complete ? action('Xem chi tiết công việc', () => go(activeJob.type === 'escort' ? 'escort-running' : 'succeeded'), true) : action('Khởi động lại mô phỏng', () => { setActiveJob((job) => ({ ...job, status: 'RUNNING' })); setSimulationStep(0); }, true);
  } else if (view === 'prompt') {
    content = <><h2>Lời nhắc người vận hành</h2><Tile title={'Giao hàng hoàn tất'}>{activeJob.destination}{' · '}{activeJob.id}<br />Bạn muốn điều phối lại quy trình này?</Tile>{action('Lặp giao hàng', () => createJob(true), true)}{action('Kết thúc — Không lặp', () => { const complete = { ...activeJob, status: 'SUCCEEDED' }; setHistory(h => [complete, ...h.filter(j => j.id !== complete.id)]); setActiveJob(complete); go('ready'); })}<small>Hiển thị khi quy tắc lặp là Hỏi người dùng.</small></>;
    footer = action('Đóng', () => go('ready'));
  } else if (view === 'history') {
    const filtered = history.filter(item => `${item.id} ${item.type} ${item.destination} ${item.status}`.toLowerCase().includes(search.toLowerCase()));
    content = <><h2>Lịch sử công việc</h2><Field label="Tìm kiếm" value={search} onChange={setSearch} />{filtered.map(item => <Tile key={item.id} title={`${item.status === 'SUCCEEDED' ? '✓ ' : ''}${item.type === 'escort' ? 'Hướng dẫn bệnh nhân' : 'Giao vật tư y tế'}`} onClick={() => { setActiveJob({ ...initialJob, ...item }); go(item.status.toLowerCase()); }}>{item.status}{' · '}{item.destination}<br />{'MAR-01 · '}{item.id}</Tile>)}{!filtered.length && <p>Không tìm thấy công việc.</p>}</>;
    footer = action('Quay lại Điều phối', () => go('stations'));
  } else if (view === 'missing') {
    const missingFields = job.type === 'escort'
      ? [['destination', 'dropoff_location_id'], ['session', 'Phiên bệnh nhân']]
      : [['destination', 'dropoff_location_id'], ['payload', 'payload_id'], ['pickup', 'Pickup']];
    content = <>
      <h2>Tổng quan</h2>
      <Tile title={'Chưa tạo công việc'}>Cần nhập đủ thông tin hợp lệ trước khi tạo công việc.</Tile>
      <RecordFields record={job} onChange={setJob} errors={errors} fields={missingFields} />
    </>;
    footer = action('Bổ sung thông tin bắt buộc', review, true);
  } else if (view.startsWith('review-')) {
    const escort = view === 'review-escort';
    const values = escort ? [['Phiên bản quy trình', 'WF_PATIENT_ESCORT / 1.0.0'], ['Robot', job.robot], ['Phiên', job.session], ['Điểm đến', job.destination]] : [['Phiên bản quy trình', 'WF_SECURE_MEDICAL_DELIVERY / 1.0.0'], ['Robot', job.robot], ['Pickup → Drop-off', `${job.pickup} → ${job.destination}`], ['Hàng vận chuyển', job.payload], ['Ngăn hàng', job.compartment], ['Robot đang bận', 'QUEUED', 'SINGLE_PER_ROBOT']];
    content = <><h2>{'CONFIGURATION & PARAMETERS'}</h2>{values.map(([label, value, help]) => <Parameter key={label} label={label} value={value} help={help} />)}</>;
    footer = action(escort ? 'Tạo công việc hướng dẫn' : 'Tạo công việc giao hàng', () => createJob(), true);
  } else if (jobView) {
    const values = view === 'escort-running' ? [['Công việc', activeJob.type === 'escort' ? activeJob.id : 'JOB-ESC-104'], ['Quy trình', 'WF_PATIENT_ESCORT / 1.0.0'], ['Bước hiện tại', 'ESCORT_070 · MOVE'], ['Phiên', activeJob.session], ['Mục tiêu', activeJob.destination]] : [['Công việc', activeJob.id, 'Công việc mẫu'], ['Phiên bản quy trình', activeJob.type === 'escort' ? 'WF_PATIENT_ESCORT / 1.0.0' : 'WF_SECURE_MEDICAL_DELIVERY / 1.0.0', 'Đã ghim'], ['Robot', activeJob.robot], ['Trạng thái', currentStatus, statusHelp[currentStatus]], ['Bước hiện tại', ['CREATED', 'QUEUED', 'ASSIGNED'].includes(currentStatus) ? 'Chưa bắt đầu' : `Di chuyển đến ${activeJob.destination}`, 'Trạng thái vận hành minh họa'], ['An toàn', 'Hoàn tất chuyển trạng thái phần cứng hoặc bù trừ trước khi ngắt']];
    content = <><h2>{'CONFIGURATION & PARAMETERS'}</h2>{values.map(([label, value, help]) => <Parameter key={label} label={label} value={value} help={help} />)}</>;
    footer = action(view === 'queued' ? 'Bắt đầu nghe thử' : 'Quay lại Điều phối', () => view === 'queued' ? setStatus('ASSIGNED') : go('stations'), true);
  }

  const detailsPanel = details && (
    <JobActions
      jobView={jobView}
      onChangeStatus={setStatus}
      onOpenEscort={() => go('escort-running')}
      onNewJob={newJob}
      onMissingInput={() => { update('destination', ''); go('missing'); }}
    />
  );

  return (
    <WorkstationLayout sidebar={sidebar} screenId={source?.id} title={title} onSelectTab={selectWorkspaceTab}>
      <JobWorkspacePanels footer={footer} detailsPanel={detailsPanel} onBack={() => navigate('/workflows')}>
        {content}
      </JobWorkspacePanels>
    </WorkstationLayout>
  );
}
