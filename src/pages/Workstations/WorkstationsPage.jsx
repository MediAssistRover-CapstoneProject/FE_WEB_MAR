import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { vi } from '../../shared/i18n/vi.js';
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
  { label: 'Validating workflow inputs', left: '84%', top: '23%' },
  { label: 'Leaving Pharmacy Pickup', left: '84%', top: '42%' },
  { label: 'Navigating the main corridor', left: '60%', top: '64%' },
  { label: 'Approaching destination', left: '37%', top: '64%' },
  { label: 'Delivery completed', left: '23%', top: '79%' },
];
const titles = { stations: 'Dispatch', configuration: 'Dispatch — Configuration', ready: 'Dispatch — Pharmacy Counter', disabled: 'Dispatch — Disabled', delivery: 'Dispatch — New Job', request: 'Dispatch — Delivery Request', escort: 'Dispatch — New Escort Job', 'review-delivery': 'Dispatch — Review Delivery', 'review-escort': 'Dispatch — Review Escort', missing: 'Dispatch — Missing Input', button: 'Dispatch — Workflow Button', working: 'Dispatch — Workflow Simulation', prompt: 'Dispatch — Pharmacy Counter', history: 'Dispatch — Pharmacy Counter', 'escort-running': 'Job — Patient Escort Running' };
const storageKey = 'mediassist-workstations-v1';
const validViews = new Set([...figmaScreens.map(screen => screen.view), 'running', 'waiting', 'paused', 'succeeded', 'failed', 'cancelled']);
function readSaved() { try { return JSON.parse(localStorage.getItem(storageKey)) || {}; } catch { return {}; } }

function Tile({ title, children, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return <Tag type={onClick ? 'button' : undefined} className="ws-tile" onClick={onClick}><strong>{vi(title)}</strong>{vi(children && <span>{vi(children)}</span>)}</Tag>;
}
function Parameter({ label, value, help }) { return <div className="ws-parameter"><span>{vi(label)}</span><div>{vi(value)}</div>{vi(help && <small>{vi(help)}</small>)}</div>; }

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
      <WorkstationLayout sidebar={sidebar} screenId={source?.id} title="Dispatch" studio onSelectTab={selectWorkspaceTab}>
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
  const action = (label, onClick, primary = false) => <MarButton variant={primary ? 'primary' : 'subtle'} className="ws-action" onClick={onClick}>{vi(label)}</MarButton>;
  function validate() {
    const invalid = {};
    if (!job.destination.trim()) invalid.destination = 'Choose an existing destination.';
    if (job.type === 'delivery' && !job.payload.trim()) invalid.payload = 'Select or scan the expected payload.';
    if (job.type === 'delivery' && !job.pickup.trim()) invalid.pickup = 'Select a pickup endpoint.';
    if (job.type === 'escort' && !job.session.trim()) invalid.session = 'Enter a patient session.';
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
  const title = titles[view] || `Job — ${currentStatus}`;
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
    footer = action('Save dispatch profile', () => { if (!stationDraft.name.trim()) { setErrors({ name: 'Enter a dispatch profile name.' }); return; } saveStation({ ...stationDraft, name: stationDraft.name.trim() }); toast.success('Đã cập nhật cấu hình điều phối.'); go(stationDraft.enabled ? 'ready' : 'disabled'); }, true);
  } else if (view === 'button') {
    content = <ButtonFields draft={buttonDraft} onChange={setButtonDraft} errors={errors}
      workflowOptions={workflowOptions} loading={catalog.loading} />;
    footer = action('Save Button', () => { if (!buttonDraft.label.trim() || Number(buttonDraft.limit) < 1 || !Number.isInteger(Number(buttonDraft.limit))) { setErrors({ label: !buttonDraft.label.trim() ? 'Enter a button label.' : '', limit: 'Use a positive whole number.' }); return; } setButton(buttonDraft); toast.success('Đã cập nhật nút điều phối.'); go('configuration'); }, true);
  } else if (view === 'ready') {
    content = <><Tile title={vi("Ready to Dispatch")}>{vi("MAR-01 is ready to receive a workflow dispatch.")}</Tile><h2>{vi("AVAILABLE WORKFLOWS")}</h2>{action(`Dispatch ${selectedWorkflow.label}`, () => { setJob({ ...initialJob, type: /escort/i.test(selectedWorkflow.label) ? 'escort' : 'delivery' }); go('request'); }, true)}<Tile title={vi(selectedWorkflow.label)}>{vi("Pharmacy → Room 305")}<br />{vi("Workflow definition · ")}{vi(button.repeat)}</Tile><p>{vi(button.dispatch)}{vi(" · Inputs are ready for review.")}</p>{action('Operator Prompts', () => go('prompt'))}{action('Dispatch History', () => go('history'))}{action('New workflow dispatch', () => newJob('delivery'))}</>;
    footer = action('Edit dispatch profile', editStation);
  } else if (view === 'disabled') {
    content = <><Tile title={vi("Dispatch profile disabled")}>{vi("Workflow dispatch is unavailable until this profile is enabled.")}</Tile><Field label="Dispatch profile" value={station.name} readOnly /><Field label="Linked endpoint" value={station.endpoint} readOnly />{action('Edit configuration', editStation)}</>;
    footer = action('Enable dispatch profile', () => { saveStation({ ...station, enabled: true }); toast.success('Đã bật cấu hình điều phối.'); go('ready'); }, true);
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
    footer = action(job.type === 'escort' ? 'Create Job' : 'Review Job Inputs', review, true);
  } else if (view === 'request') {
    content = <><h2>{vi("PRECONFIGURED WORKSTATION DISPATCH")}</h2>{[['Button', button.label], ['Pickup', job.pickup], ['Destination', job.destination], ['Workflow version', `${button.workflow} · 1.0.0`], ['Robot', job.robot]].map(([label, value]) => <Field key={label} label={label} value={value} readOnly />)}{action('Review dispatch inputs', review)}{action('Back to workstation', () => go('ready'))}</>;
    footer = action('Dispatch Job', () => createJob(true), true);
  } else if (view === 'working') {
    const activeStage = simulationStages[simulationStep];
    const percent = Math.round(((simulationStep + 1) / simulationStages.length) * 100);
    const complete = activeJob.status === 'SUCCEEDED';
    content = <><h2>{vi(complete ? 'SIMULATION COMPLETED' : 'WORKFLOW SIMULATION')}</h2><Tile title={vi(complete ? '✓ Job completed' : `Running · ${percent}%`)}>{vi(complete ? 'The simulated robot has reached its destination.' : activeStage.label)}<br />{vi(activeJob.type === 'escort' ? 'Patient Escort' : 'Medical Delivery')}{vi(" · ")}{vi(activeJob.id)}</Tile><Tile title={vi("Route")}>{vi(activeJob.pickup)}{vi(" → ")}{vi(activeJob.destination)}<br />{vi("MAR-01 · Browser simulation only")}</Tile><div className="ws-simulation-progress" aria-label={vi(`Simulation progress: ${percent}%`)}><i style={{ width: `${percent}%` }} /></div><p>{vi(complete ? 'The result is recorded as succeeded. You can review the job or create another dispatch.' : 'The robot advances automatically through this workflow. No manual control or live robot command is used.')}</p></>;
    footer = complete ? action('View Job Details', () => go(activeJob.type === 'escort' ? 'escort-running' : 'succeeded'), true) : action('Restart simulation', () => { setActiveJob((job) => ({ ...job, status: 'RUNNING' })); setSimulationStep(0); }, true);
  } else if (view === 'prompt') {
    content = <><h2>{vi("OPERATOR PROMPT")}</h2><Tile title={vi("Delivery completed")}>{vi(activeJob.destination)}{vi(" · ")}{vi(activeJob.id)}<br />{vi("Would you like to dispatch this workflow again?")}</Tile>{action('Repeat Delivery', () => createJob(true), true)}{action('Finish — Do Not Repeat', () => { const complete = { ...activeJob, status: 'SUCCEEDED' }; setHistory(h => [complete, ...h.filter(j => j.id !== complete.id)]); setActiveJob(complete); go('ready'); })}<small>{vi("Shown when the button repeat rule is Ask user.")}</small></>;
    footer = action('Close', () => go('ready'));
  } else if (view === 'history') {
    const filtered = history.filter(item => `${item.id} ${item.type} ${item.destination} ${item.status}`.toLowerCase().includes(search.toLowerCase()));
    content = <><h2>{vi("WORK HISTORY")}</h2><Field label="Search" value={search} onChange={setSearch} />{filtered.map(item => <Tile key={item.id} title={vi(`${item.status === 'SUCCEEDED' ? '✓ ' : ''}${item.type === 'escort' ? 'Patient Escort' : 'Medical Delivery'}`)} onClick={() => { setActiveJob({ ...initialJob, ...item }); go(item.status.toLowerCase()); }}>{vi(item.status)}{vi(" · ")}{vi(item.destination)}<br />{vi("MAR-01 · ")}{vi(item.id)}</Tile>)}{!filtered.length && <p>{vi("No jobs found.")}</p>}</>;
    footer = action('Back to Dispatch', () => go('stations'));
  } else if (view === 'missing') {
    const missingFields = job.type === 'escort'
      ? [['destination', 'dropoff_location_id'], ['session', 'Patient session']]
      : [['destination', 'dropoff_location_id'], ['payload', 'payload_id'], ['pickup', 'Pickup']];
    content = <>
      <h2>{vi('OVERVIEW')}</h2>
      <Tile title={vi('Job not created')}>{vi('Required inputs must be valid before creating a job.')}</Tile>
      <RecordFields record={job} onChange={setJob} errors={errors} fields={missingFields} />
    </>;
    footer = action('Complete Required Inputs', review, true);
  } else if (view.startsWith('review-')) {
    const escort = view === 'review-escort';
    const values = escort ? [['Workflow version', 'WF_PATIENT_ESCORT / 1.0.0'], ['Robot', job.robot], ['Session', job.session], ['Destination', job.destination]] : [['Workflow version', 'WF_SECURE_MEDICAL_DELIVERY / 1.0.0'], ['Robot', job.robot], ['Pickup → Drop-off', `${job.pickup} → ${job.destination}`], ['Payload', job.payload], ['Compartment', job.compartment], ['Busy robot', 'QUEUED', 'SINGLE_PER_ROBOT']];
    content = <><h2>{vi("CONFIGURATION & PARAMETERS")}</h2>{values.map(([label, value, help]) => <Parameter key={label} label={label} value={value} help={help} />)}</>;
    footer = action(escort ? 'Create Escort Job' : 'Create Delivery Job', () => createJob(), true);
  } else if (jobView) {
    const values = view === 'escort-running' ? [['Job', activeJob.type === 'escort' ? activeJob.id : 'JOB-ESC-104'], ['Workflow', 'WF_PATIENT_ESCORT / 1.0.0'], ['Current step', 'ESCORT_070 · MOVE'], ['Session', activeJob.session], ['Target', activeJob.destination]] : [['Job', activeJob.id, 'Example job'], ['Workflow version', activeJob.type === 'escort' ? 'WF_PATIENT_ESCORT / 1.0.0' : 'WF_SECURE_MEDICAL_DELIVERY / 1.0.0', 'Pinned'], ['Robot', activeJob.robot], ['Status', currentStatus, statusHelp[currentStatus]], ['Current step', ['CREATED', 'QUEUED', 'ASSIGNED'].includes(currentStatus) ? 'Not started' : `Move to ${activeJob.destination}`, 'Illustrative runtime state'], ['Safety', 'Complete hardware transition or compensation before interruption']];
    content = <><h2>{vi("CONFIGURATION & PARAMETERS")}</h2>{values.map(([label, value, help]) => <Parameter key={label} label={label} value={value} help={help} />)}</>;
    footer = action(view === 'queued' ? 'Preview Start' : 'Back to Dispatch', () => view === 'queued' ? setStatus('ASSIGNED') : go('stations'), true);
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
