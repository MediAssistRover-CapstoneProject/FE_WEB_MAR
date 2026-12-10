import { useEffect, useRef, useState } from 'react';
import { API_SELECTION_POLICIES } from '../../../features/facility/endpointGroups.js';
import { PATH_SEARCH_BUDGET, validPathSearchBudget } from '../../../features/facility/facilityContract.js';
import { Icon } from '../../../shared/ui/WorkspaceControls.jsx';

const maxSequence = 2147483647;
const blankGroup = {
  code: '', name: '', description: '', selectionPolicy: 'PRIORITY', allowFallback: true,
  active: true, roomId: null, pathSearchBudgetSec: PATH_SEARCH_BUDGET.defaultValue,
};

function useSubmission(onSubmit, busy) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const disabled = busy || pending;

  async function submit(event, value, valid) {
    event.preventDefault();
    if (disabled || uncertain || lock.current || !valid) return;
    lock.current = true;
    setPending(true);
    setError('');
    try {
      await onSubmit(value);
    } catch (failure) {
      const unknown = failure.uncertain || failure.status === 0 || failure.status === 408 ||
        failure.status >= 500 || failure.name === 'AbortError' || failure.name === 'TimeoutError';
      setUncertain(Boolean(unknown));
      if (unknown || failure.retryInPlace) {
        setError(unknown && !failure.uncertain ? 'Chưa xác nhận được kết quả. Quay lại danh sách và tải lại để kiểm tra thay đổi.' :
          failure.message || 'Không lưu được thay đổi.');
      }
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { disabled, pending, uncertain, error, submit };
}

function FormActions({ submission, valid, onCancel, label, cancelLabel = 'Hủy', destructive = false }) {
  const { disabled, pending, uncertain, error } = submission;
  const buttonClass = destructive ? 'eg-delete-confirm' : 'eg-primary';
  const pendingLabel = destructive ? 'Đang xóa…' : 'Đang lưu…';
  return <>
    {error && <p className="eg-error" role="alert">{error}</p>}
    <div className="eg-actions">
      <button type="button" className="eg-button" disabled={disabled} onClick={onCancel}>{uncertain ? 'Quay lại danh sách' : cancelLabel}</button>
      <button type="submit" className={`eg-button ${buttonClass}`} disabled={disabled || uncertain || !valid}>{pending ? pendingLabel : label}</button>
    </div>
  </>;
}

function PathSearchBudgetField({ value, onChange }) {
  return <label>Thời gian tìm đường mỗi điểm (giây)
    <input type="number" required step="1" min={PATH_SEARCH_BUDGET.min} max={PATH_SEARCH_BUDGET.max}
      value={value} onChange={event => onChange(event.target.value)} />
  </label>;
}

export const groupSearchText = value => (value || '').toLocaleLowerCase('vi').normalize('NFD')
  .replace(/\p{M}/gu, '').replaceAll('đ', 'd').trim();

function GroupPointPicker({ points, selection, setSelection }) {
  const [query, setQuery] = useState('');
  const term = groupSearchText(query);
  const visible = points.filter(point => groupSearchText(`${point.name || ''} ${point.code || ''}`).includes(term));
  const names = new Map(points.map(point => [point.id, point.name || point.code || point.id]));

  function move(index, offset) {
    const order = [...selection];
    const next = index + offset;
    [order[index], order[next]] = [order[next], order[index]];
    setSelection(order);
  }

  return <section className="eg-picker" aria-label="Thành viên nhóm điểm đích">
    <div className="eg-picker-heading"><h4>Chọn điểm đích</h4><span className="eg-count" aria-live="polite">{selection.length} đã chọn</span></div>
    {points.length ? <>
      <div className="eg-search"><Icon name="search"/><input type="search" aria-label="Tìm điểm đích trong bản đồ" placeholder="Tìm tên hoặc mã điểm đích" value={query} onChange={event => setQuery(event.target.value)} /></div>
      <div className="eg-point-options" role="group" aria-label="Điểm đích trên bản đồ">
        {visible.map(point => {
          const index = selection.indexOf(point.id);
          return <label className="eg-point-option" key={point.id}>
            <input type="checkbox" checked={index !== -1} onChange={event => setSelection(event.target.checked
              ? [...selection, point.id] : selection.filter(id => id !== point.id))}/>
            <span><strong>{names.get(point.id)}</strong>{point.code && point.code !== point.name && <small>{point.code}</small>}</span>
            {index !== -1 && <span className="eg-sequence" aria-hidden="true">{index + 1}</span>}
          </label>;
        })}
        {!visible.length && <p className="eg-note">Không tìm thấy điểm đích phù hợp.</p>}
      </div>
    </> : <p className="eg-note">Bản đồ này chưa có điểm đích đang bật và có thể tiếp cận.</p>}
    {selection.length > 1 && <details className="eg-point-order">
      <summary>Đổi thứ tự điểm đã chọn</summary>
      <ol>{selection.map((id, index) => <li key={id}>
        <span>{names.get(id) || id}</span>
        <div className="eg-order-actions">
          <button type="button" className="eg-button" aria-label={'Đưa lên: ' + names.get(id)} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
          <button type="button" className="eg-button" aria-label={'Đưa xuống: ' + names.get(id)} disabled={index === selection.length - 1} onClick={() => move(index, 1)}>↓</button>
        </div>
      </li>)}</ol>
    </details>}
  </section>;
}

function GroupPairPicker({ points, pair, setPair }) {
  return <section className="eg-picker eg-pair-picker" aria-label="Điểm chính và dự phòng">
    {['Điểm chính', 'Điểm dự phòng'].map((label, index) => <label key={label}>{label}
      <select aria-label={label} required value={pair[index]} onChange={event => setPair(pair.map((id, position) => position === index ? event.target.value : id))}>
        <option value="">Chọn điểm đích</option>
        {points.map(point => <option key={point.id} value={point.id} disabled={point.id === pair[1 - index]}>
          {point.name || point.code}{point.code && point.code !== point.name ? ` · ${point.code}` : ''}
        </option>)}
      </select>
    </label>)}
    {points.length < 2 && <p className="eg-note">Cần hai điểm đang bật và có thể tiếp cận trên bản đồ này.</p>}
  </section>;
}

export function GroupForm({ group, groups, endpoints, mapId, busy, onSubmit, onCancel }) {
  const [form, setForm] = useState(() => ({ ...blankGroup, ...group }));
  const [selection, setSelection] = useState([]);
  const [pairMode, setPairMode] = useState(!group);
  const [pair, setPair] = useState(['', '']);
  const [creationProgress, setCreationProgress] = useState(null);
  const points = endpoints.filter(point => point.mapId === mapId && point.enabled && point.accessible);
  const availableIds = new Set(points.map(point => point.id));
  const endpointIds = pairMode ? pair.filter(Boolean) : selection;
  const submission = useSubmission(draft => onSubmit(draft, endpointIds, {
    createdGroupId: creationProgress?.groupId, onProgress: setCreationProgress,
  }), busy);
  const code = form.code.trim();
  const name = form.name.trim();
  const duplicate = !creationProgress && code && groups.some(item => item.id !== group?.id && item.code.trim().toUpperCase() === code.toUpperCase());
  const unavailablePoint = !creationProgress && endpointIds.some(id => !availableIds.has(id));
  const validPair = !pairMode || (!!pair[0] && !!pair[1] && pair[0] !== pair[1]);
  const valid = !!creationProgress || (name && code && !duplicate && !unavailablePoint && validPair && validPathSearchBudget(form.pathSearchBudgetSec));
  const fieldsDisabled = submission.disabled || submission.uncertain || !!creationProgress;
  const set = (key, value) => setForm(previous => ({ ...previous, [key]: value }));
  const result = { ...form, name, code, selectionPolicy: pairMode || form.roomId ? 'PRIORITY' : form.selectionPolicy,
    allowFallback: pairMode || form.allowFallback };
  const clearUnavailable = () => pairMode ? setPair(pair.map(id => availableIds.has(id) ? id : ''))
    : setSelection(selection.filter(id => availableIds.has(id)));

  return <form className="eg-form" aria-label="Thông tin nhóm" onSubmit={event => submission.submit(event, result, valid)}>
    <div className={group ? undefined : 'eg-create-layout'}>
      <fieldset className="eg-fields" disabled={fieldsDisabled}>
        {!group && <label className="eg-wide">Kiểu nhóm
          <select aria-label="Kiểu nhóm" value={pairMode ? 'pair' : 'multiple'} onChange={event => setPairMode(event.target.value === 'pair')}>
            <option value="pair">Cặp chính và dự phòng</option>
            <option value="multiple">Nhóm nhiều điểm</option>
          </select>
        </label>}
        <label>Tên nhóm
          <input required maxLength={160} value={form.name} onChange={event => set('name', event.target.value)} />
        </label>
        <label>Mã nhóm
          <input required maxLength={64} value={form.code} aria-invalid={duplicate || undefined} onChange={event => set('code', event.target.value)} />
        </label>
        {duplicate && <p className="eg-error eg-wide" role="alert">Mã nhóm đã tồn tại trên bản đồ. Hãy chọn mã khác.</p>}
        {!pairMode && <label>Chính sách chọn điểm
          <select aria-label="Chính sách chọn điểm" value={result.selectionPolicy} disabled={Boolean(form.roomId)} onChange={event => set('selectionPolicy', event.target.value)}>
            {Object.entries(API_SELECTION_POLICIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>}
        <PathSearchBudgetField value={form.pathSearchBudgetSec} onChange={value => set('pathSearchBudgetSec', value)}/>
        <label className="eg-wide">Mô tả
          <textarea rows={3} value={form.description || ''} onChange={event => set('description', event.target.value)} />
        </label>
        {!pairMode && <label className="eg-check eg-wide">
          <input type="checkbox" checked={form.allowFallback} onChange={event => set('allowFallback', event.target.checked)} />
          Dùng điểm dự phòng khi không tìm được đường
        </label>}
      </fieldset>
      {!group && <fieldset className="eg-picker-fields" disabled={fieldsDisabled}>
        {pairMode ? <GroupPairPicker points={points} pair={pair} setPair={setPair}/>
          : <GroupPointPicker points={points} selection={selection} setSelection={setSelection}/>}
        {unavailablePoint && <p className="eg-error" role="alert">Điểm đã chọn vừa thay đổi. <button type="button" className="eg-button" onClick={clearUnavailable}>Bỏ các điểm không khả dụng</button></p>}
      </fieldset>}
    </div>
    {creationProgress && <p className="eg-note" role="status">Đã tạo nhóm. Máy chủ đã xác nhận {creationProgress.completed}/{endpointIds.length} điểm đích.</p>}
    <FormActions submission={submission} valid={valid} onCancel={onCancel}
      label={creationProgress ? 'Lưu tiếp điểm đích' : 'Lưu nhóm'} cancelLabel={creationProgress ? 'Đóng' : 'Hủy'}/>
  </form>;
}

function nextSequence(members, roomId) {
  const occupied = new Set(members.map(member => member.sequenceNo));
  if (roomId && !occupied.has(1)) return 1;
  if (roomId && !occupied.has(2)) return 2;
  const highest = members.reduce((highest, member) => Math.max(highest, member.sequenceNo), 0);
  if (highest < maxSequence) return highest + 1;
  let sequence = 1;
  while (occupied.has(sequence)) sequence += 1;
  return sequence;
}

export function MemberForm({ group, member, endpoints, busy, onSubmit, onCancel }) {
  const others = group.members.filter(item => item.endpointId !== member?.endpointId);
  const atLimit = Boolean(group.roomId) && others.filter(item => item.active).length >= 2;
  const available = endpoints.filter(point => (!group.mapId || point.mapId === group.mapId) &&
    (!group.roomId || point.roomId === group.roomId) &&
    (member ? point.id === member.endpointId : !others.some(item => item.endpointId === point.id)));
  const [form, setForm] = useState(() => member || { endpointId: '', sequenceNo: nextSequence(others, group.roomId), active: !atLimit });
  const submission = useSubmission(onSubmit, busy);
  const sequenceNo = Number(form.sequenceNo);
  const duplicate = others.some(item => item.sequenceNo === sequenceNo);
  const valid = available.some(point => point.id === form.endpointId) && Number.isInteger(sequenceNo) &&
    sequenceNo > 0 && sequenceNo <= maxSequence && !duplicate && !(atLimit && form.active);
  const set = (key, value) => setForm(previous => ({ ...previous, [key]: value }));

  return <form className="eg-form" aria-label="Thành viên nhóm" onSubmit={event => submission.submit(event, { ...form, sequenceNo }, valid)}>
    <fieldset className="eg-fields" disabled={submission.disabled || submission.uncertain}>
      <label className="eg-wide">Điểm đích
        <select aria-label="Điểm đích" required value={form.endpointId} disabled={Boolean(member)} onChange={event => set('endpointId', event.target.value)}>
          <option value="">Chọn điểm đích</option>
          {available.map(point => <option key={point.id} value={point.id}>
            {point.name}{point.code ? ' · ' + point.code : ''}{point.enabled === false ? ' · đã tắt' : ''}{point.accessible === false ? ' · không thể tiếp cận' : ''}
          </option>)}
        </select>
      </label>
      {!available.length && <p className="eg-note eg-wide">{member ? 'Điểm này hiện nằm ngoài phạm vi của nhóm.' :
        'Không còn điểm đích phù hợp để thêm vào nhóm.'}</p>}
      <label>Thứ tự ưu tiên
        <input type="number" required min="1" max={maxSequence} step="1" value={form.sequenceNo}
          aria-invalid={duplicate || undefined} onChange={event => set('sequenceNo', event.target.value)} />
      </label>
      {duplicate && <p className="eg-error eg-wide" role="alert">Thứ tự này đã được dùng trong nhóm. Hãy chọn số khác.</p>}
      <label className="eg-check eg-wide">
        <input type="checkbox" checked={form.active} onChange={event => set('active', event.target.checked)} />
        Thành viên hoạt động
      </label>
      {atLimit && <p className="eg-note eg-wide">Nhóm của phòng đã có hai thành viên hoạt động. Tắt một thành viên trước khi bật thêm.</p>}
    </fieldset>
    <FormActions submission={submission} valid={valid} onCancel={onCancel} label="Lưu thành viên" />
  </form>;
}

export function ReasonForm({ prompt, children, busy, onSubmit, onCancel, canSubmit = true, destructive = false }) {
  const [reason, setReason] = useState('');
  const submission = useSubmission(onSubmit, busy);
  const trimmed = reason.trim();
  const valid = canSubmit && trimmed.length >= 5 && trimmed.length <= 500;
  return <form className="eg-form" aria-label={destructive ? 'Xác nhận xóa nhóm' : 'Xác nhận thay đổi trạng thái'} onSubmit={event => submission.submit(event, trimmed, valid)}>
    {prompt && <p className="eg-note">{prompt}</p>}
    {children}
    <fieldset className="eg-fields" disabled={submission.disabled || submission.uncertain || !canSubmit}>
      <label className="eg-wide">{destructive ? 'Lý do xóa' : 'Lý do'}
        <textarea rows={3} required minLength={5} maxLength={500} placeholder="Nhập từ 5 đến 500 ký tự"
          value={reason} onChange={event => setReason(event.target.value)} />
      </label>
    </fieldset>
    <FormActions submission={submission} valid={valid} onCancel={onCancel} label={destructive ? 'Xóa vĩnh viễn' : 'Xác nhận'} destructive={destructive} />
  </form>;
}

export function DeleteGroupForm({ groupId, loadImpact, busy, onSubmit, onCancel }) {
  const [check, setCheck] = useState(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadImpact(groupId, { signal: controller.signal }).then(impact => {
      if (impact?.resourceId !== groupId || impact.resourceType !== 'ENDPOINT_GROUP'
        || typeof impact.canHardDelete !== 'boolean' || !Array.isArray(impact.blockers)
        || impact.blockers.some(message => typeof message !== 'string')) {
        throw new Error('Dữ liệu kiểm tra trả về không khớp với nhóm đã chọn.');
      }
      if (!controller.signal.aborted) setCheck({ impact });
    }).catch(error => {
      if (!controller.signal.aborted) setCheck({ error: error.message || 'Chưa nhận được kết quả từ máy chủ.' });
    });
    return () => controller.abort();
  }, [groupId, loadImpact, revision]);

  const checkAgain = () => { setCheck(null); setRevision(value => value + 1); };
  const canDelete = check?.impact?.canHardDelete === true;
  const remove = async reason => {
    try {
      await onSubmit(reason);
    } catch (error) {
      if (error.status === 409) checkAgain();
      throw error;
    }
  };
  return <ReasonForm destructive canSubmit={canDelete} busy={busy} onSubmit={remove} onCancel={onCancel}
    prompt="Xóa vĩnh viễn nhóm này và các liên kết thành viên.">
    {!check && <p className="eg-note" role="status">Đang kiểm tra liên kết của nhóm…</p>}
    {check?.error && <p className="eg-error" role="alert">Không kiểm tra được liên kết của nhóm. {check.error}</p>}
    {check?.impact && !canDelete && <div className="eg-error" role="alert">
      <strong>Nhóm đang có liên kết chặn xóa.</strong>
      <ul className="eg-delete-blockers">{check.impact.blockers.map(message => <li key={message}>
        {message.startsWith('Room.default_endpoint_group_id ') ? 'Có phòng đang dùng nhóm này làm nhóm mặc định.' : message}
      </li>)}</ul>
    </div>}
    {check && !canDelete && <div><button type="button" className="eg-button" disabled={busy} onClick={checkAgain}>Kiểm tra lại</button></div>}
  </ReasonForm>;
}
