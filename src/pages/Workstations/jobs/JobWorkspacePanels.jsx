import { vi } from '../../../shared/i18n/vi.js';
import { MarButton } from '../WorkstationButton.jsx';
import routeMap from '../assets/workstation-route.png';

const jobStatuses = [
  ['Running', 'RUNNING'],
  ['Waiting for Input', 'WAITING'],
  ['Paused', 'PAUSED'],
  ['Failed', 'FAILED'],
  ['Cancelled', 'CANCELLED'],
  ['Queue Job', 'QUEUED'],
  ['Assign Robot', 'ASSIGNED'],
];

function ActionButton({ children, onClick }) {
  return <MarButton className="ws-action" variant="subtle" onClick={onClick}>{children}</MarButton>;
}

export function JobActions({ jobView, onChangeStatus, onOpenEscort, onNewJob, onMissingInput }) {
  return (
    <aside className="ws-panel ws-details">
      <h2>{vi('DETAILS & ACTIONS')}</h2>
      <strong>{vi('MediAssistRover')}</strong>
      <p>{vi('MAR-01 · Hospital Floor 1')}</p>
      {jobView ? (
        <>
          {jobStatuses.map(([label, status]) => (
            <ActionButton key={status} onClick={() => onChangeStatus(status)}>{label}</ActionButton>
          ))}
          <ActionButton onClick={onOpenEscort}>Patient Escort Running</ActionButton>
          <p>{vi('Illustrative job states. No live robot commands are sent by this prototype.')}</p>
        </>
      ) : (
        <>
          <ActionButton onClick={() => onNewJob('delivery')}>Medical Delivery</ActionButton>
          <ActionButton onClick={() => onNewJob('escort')}>Patient Escort</ActionButton>
          <ActionButton onClick={onMissingInput}>Input Error State</ActionButton>
          <p>{vi('Choose a workflow definition, provide its required inputs, then review the dispatch request.')}</p>
        </>
      )}
      <small className="ws-blue">{vi('DISPATCH')}</small>
      <p>{vi('Configuration follows the backend workflow definition and Facility Catalog.')}</p>
    </aside>
  );
}

export default function JobWorkspacePanels({ children, footer, detailsPanel, onBack }) {
  return (
    <>
      <div className={detailsPanel ? 'ws-details-grid' : 'ws-dispatch-grid'}>
        <section className="ws-panel ws-controls">
          <div className="ws-scroll">{children}</div>
          {!detailsPanel && <footer>{footer}</footer>}
        </section>
        {detailsPanel || (
          <section className="ws-panel ws-map">
            <h2>{vi('HOSPITAL FLOOR 1 / MAR-01')}</h2>
            <div className="ws-map-image">
              <img src={routeMap} alt={vi('Hospital Floor 1: MAR-01 route from Pharmacy to Room 305')} />
            </div>
            <small>{vi('Route preview · Pharmacy → Room 305')}</small>
          </section>
        )}
      </div>
      {detailsPanel && (
        <footer className="ws-footer">
          {footer}
          <ActionButton onClick={onBack}>Back to Workflows</ActionButton>
        </footer>
      )}
    </>
  );
}
