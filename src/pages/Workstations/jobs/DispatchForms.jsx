import { vi } from '../../../shared/i18n/vi.js';
import { MarButton } from '../WorkstationButton.jsx';

export function Field({ label, value, onChange, options, error, type = 'text', readOnly = false }) {
  return (
    <label className="ws-field">
      <span>{vi(label)}</span>
      {options ? (
        <select value={value} onChange={event => onChange(event.target.value)} aria-invalid={!!error}>
          {options.map(option => {
            const item = typeof option === 'string' ? { value: option, label: option } : option;
            return <option key={item.value} value={item.value}>{vi(item.label)}</option>;
          })}
        </select>
      ) : (
        <input
          type={type}
          placeholder={label.startsWith('Search') ? vi('Search…') : undefined}
          min={type === 'number' ? '1' : undefined}
          value={value}
          readOnly={readOnly}
          onChange={onChange ? event => onChange(event.target.value) : undefined}
          aria-invalid={!!error}
        />
      )}
      {error && <small role="alert">{vi(error)}</small>}
    </label>
  );
}

export function RecordFields({ record, onChange, errors, fields }) {
  return fields.map(([key, label, options, type]) => (
    <Field
      key={key}
      label={label}
      value={record[key]}
      options={options}
      type={type}
      error={errors[key]}
      onChange={value => onChange(previous => ({ ...previous, [key]: value }))}
    />
  ));
}

function catalogOptions(options, value, loadingLabel) {
  if (!options.length) return [{ value, label: loadingLabel || value }];
  if (options.some(option => option.value === value)) return options;
  return [{ value, label: value }, ...options];
}

export function ProfileFields({ draft, onChange, errors, endpointOptions, catalog, onConfigure, onCancel }) {
  const endpoints = catalogOptions(endpointOptions, draft.endpoint, catalog.loading && 'Loading endpoints…');
  return (
    <>
      <h2>{vi('DISPATCH PROFILE')}</h2>
      {catalog.error && <p>{vi(catalog.error)}</p>}
      <RecordFields record={draft} onChange={onChange} errors={errors} fields={[
        ['name', 'Dispatch profile name'],
        ['location', 'Location type', ['Endpoint', 'Location']],
        ['endpoint', 'Endpoint', endpoints],
        ['subscription', 'Prompt subscription', ['This dispatch profile', 'All dispatch profiles']],
      ]} />
      <h2>{vi('WORKFLOW CONFIGURATION')}</h2>
      <MarButton className="ws-action" variant="subtle" onClick={onConfigure}>Configure workflow dispatch</MarButton>
      <label className="ws-checkbox">
        <input type="checkbox" checked={draft.enabled} onChange={event => {
          const enabled = event.target.checked;
          onChange(current => ({ ...current, enabled }));
        }} />
        {vi('Dispatch profile enabled')}
      </label>
      <MarButton className="ws-action" variant="subtle" onClick={onCancel}>Cancel</MarButton>
    </>
  );
}

export function ButtonFields({ draft, onChange, errors, workflowOptions, loading }) {
  const workflows = catalogOptions(workflowOptions, draft.workflow, loading && 'Loading workflows…');
  return (
    <>
      <h2>{vi('WORKFLOW DISPATCH CONFIGURATION')}</h2>
      <RecordFields record={draft} onChange={onChange} errors={errors} fields={[
        ['label', 'Dispatch button label'],
        ['workflow', 'Workflow definition', workflows],
        ['dispatch', 'On dispatch', ['Run immediately', 'Ask at start']],
        ['repeat', 'Repeat this job', ['Don’t repeat', 'Repeat forever', 'Ask user']],
      ]} />
      <small>{vi('Workflow definitions are loaded from the Workflow Definitions API.')}</small>
      <RecordFields record={draft} onChange={onChange} errors={errors} fields={[
        ['changeRepeat', 'Allow operator to change repeat', ['Off', 'On']],
        ['changeRobot', 'Allow operator to change robot', ['Off · MAR-01', 'On']],
        ['limit', 'Limit queued jobs', null, 'number'],
        ['second', 'Add a second job', ['None', 'Return to Ready']],
      ]} />
    </>
  );
}

export function NewJobFields({
  job, workflow, workflowOptions, endpointOptions, destinationOptions, catalog,
  onChange, onWorkflowChange, onSwitchType,
}) {
  const delivery = job.type === 'delivery';
  return (
    <>
      <h2>{vi('NEW WORKFLOW DISPATCH')}</h2>
      <p>{vi('Select a workflow definition, assign a robot, then provide its dispatch inputs.')}</p>
      {catalog.error && <p>{vi(catalog.error)}</p>}
      <Field label="Description" value={job.description} onChange={value => onChange('description', value)} />
      <Field
        label="Workflow definition"
        value={workflow}
        options={catalogOptions(workflowOptions, workflow, catalog.loading && 'Loading workflows…')}
        onChange={onWorkflowChange}
      />
      <MarButton className="ws-action" variant="subtle" onClick={() => onSwitchType(delivery ? 'escort' : 'delivery')}>
        {delivery ? 'Choose Patient Escort Instead' : 'Choose Medical Delivery'}
      </MarButton>
      <Field label="Assign robot (optional)" value={job.robot} options={['MAR-01', 'Auto assign']} onChange={v => onChange('robot', v)} />
      {delivery && <Field
        label="Pickup"
        value={job.pickup}
        options={catalogOptions(endpointOptions, job.pickup, catalog.loading && 'Loading pickup endpoints…')}
        onChange={v => onChange('pickup', v)}
      />}
      <Field
        label="Destination"
        value={job.destination}
        options={catalogOptions(destinationOptions, job.destination, catalog.loading && 'Loading destinations…')}
        onChange={v => onChange('destination', v)}
      />
      {job.type === 'escort' && <Field label="Patient session" value={job.session} onChange={v => onChange('session', v)} />}
      <p>{vi('Workflow, pickup and destination choices are loaded from the backend catalog.')}</p>
    </>
  );
}
