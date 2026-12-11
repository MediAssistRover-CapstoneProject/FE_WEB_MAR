import { MarButton } from '../WorkstationButton.jsx';

export function Field({ label, value, onChange, options, error, type = 'text', readOnly = false }) {
  return (
    <label className="ws-field">
      <span>{label}</span>
      {options ? (
        <select value={value} onChange={event => onChange(event.target.value)} aria-invalid={!!error}>
          {options.map(option => {
            const item = typeof option === 'string' ? { value: option, label: option } : option;
            return <option key={item.value} value={item.value}>{item.label}</option>;
          })}
        </select>
      ) : (
        <input
          type={type}
          placeholder={label === 'Tìm kiếm' ? 'Tìm kiếm…' : undefined}
          min={type === 'number' ? '1' : undefined}
          value={value}
          readOnly={readOnly}
          onChange={onChange ? event => onChange(event.target.value) : undefined}
          aria-invalid={!!error}
        />
      )}
      {error && <small role="alert">{error}</small>}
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
  const endpoints = catalogOptions(endpointOptions, draft.endpoint, catalog.loading && 'Đang tải Điểm đích…');
  return (
    <>
      <h2>Hồ sơ điều phối</h2>
      {catalog.error && <p>{catalog.error}</p>}
      <RecordFields record={draft} onChange={onChange} errors={errors} fields={[
        ['name', 'Tên hồ sơ điều phối'],
        ['location', 'Loại vị trí', [{ value: "Endpoint", label: 'Điểm đích' }, { value: "Location", label: 'Vị trí' }]],
        ['endpoint', 'Điểm đích', endpoints],
        ['subscription', 'Đăng ký nhận lời nhắc', [{ value: "This dispatch profile", label: 'Hồ sơ điều phối này' }, { value: "All dispatch profiles", label: 'Tất cả hồ sơ điều phối' }]],
      ]} />
      <h2>Cấu hình quy trình</h2>
      <MarButton className="ws-action" variant="subtle" onClick={onConfigure}>{'Cấu hình điều phối quy trình'}</MarButton>
      <label className="ws-checkbox">
        <input type="checkbox" checked={draft.enabled} onChange={event => {
          const enabled = event.target.checked;
          onChange(current => ({ ...current, enabled }));
        }} />
        Hồ sơ điều phối đã bật
      </label>
      <MarButton className="ws-action" variant="subtle" onClick={onCancel}>Hủy</MarButton>
    </>
  );
}

export function ButtonFields({ draft, onChange, errors, workflowOptions, loading }) {
  const workflows = catalogOptions(workflowOptions, draft.workflow, loading && 'Đang tải quy trình…');
  return (
    <>
      <h2>Cấu hình điều phối quy trình</h2>
      <RecordFields record={draft} onChange={onChange} errors={errors} fields={[
        ['label', 'Nhãn nút điều phối'],
        ['workflow', 'Định nghĩa quy trình', workflows],
        ['dispatch', 'Khi điều phối', [{ value: "Run immediately", label: 'Chạy ngay' }, { value: "Ask at start", label: 'Hỏi khi bắt đầu' }]],
        ['repeat', 'Lặp công việc này', [{ value: "Don’t repeat", label: 'Không lặp' }, { value: "Repeat forever", label: 'Lặp liên tục' }, { value: "Ask user", label: 'Hỏi người dùng' }]],
      ]} />
      <small>Định nghĩa quy trình được tải từ API.</small>
      <RecordFields record={draft} onChange={onChange} errors={errors} fields={[
        ['changeRepeat', 'Cho phép thay đổi quy tắc lặp', [{ value: "Off", label: 'Tắt' }, { value: "On", label: 'Bật' }]],
        ['changeRobot', 'Cho phép thay đổi robot', [{ value: "Off · MAR-01", label: 'Tắt · MAR-01' }, { value: "On", label: 'Bật' }]],
        ['limit', 'Giới hạn công việc chờ', null, 'number'],
        ['second', 'Thêm công việc thứ hai', [{ value: "None", label: 'Không có' }, { value: "Return to Ready", label: 'Trở lại sẵn sàng' }]],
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
      <h2>Điều phối quy trình mới</h2>
      <p>Chọn quy trình, phân công robot rồi nhập thông số điều phối.</p>
      {catalog.error && <p>{catalog.error}</p>}
      <Field label="Mô tả" value={job.description} onChange={value => onChange('description', value)} />
      <Field
        label="Định nghĩa quy trình"
        value={workflow}
        options={catalogOptions(workflowOptions, workflow, catalog.loading && 'Đang tải quy trình…')}
        onChange={onWorkflowChange}
      />
      <MarButton className="ws-action" variant="subtle" onClick={() => onSwitchType(delivery ? 'escort' : 'delivery')}>
        {delivery ? 'Chọn hướng dẫn bệnh nhân' : 'Chọn giao vật tư y tế'}
      </MarButton>
      <Field label="Phân công robot (không bắt buộc)" value={job.robot} options={['MAR-01', { value: "Auto assign", label: 'Tự động phân công' }]} onChange={v => onChange('robot', v)} />
      {delivery && <Field
        label="Điểm nhận"
        value={job.pickup}
        options={catalogOptions(endpointOptions, job.pickup, catalog.loading && 'Đang tải điểm nhận…')}
        onChange={v => onChange('pickup', v)}
      />}
      <Field
        label="Điểm đến"
        value={job.destination}
        options={catalogOptions(destinationOptions, job.destination, catalog.loading && 'Đang tải điểm đến…')}
        onChange={v => onChange('destination', v)}
      />
      {job.type === 'escort' && <Field label="Phiên bệnh nhân" value={job.session} onChange={v => onChange('session', v)} />}
      <p>Quy trình, điểm nhận và điểm đến được tải từ danh mục máy chủ.</p>
    </>
  );
}
