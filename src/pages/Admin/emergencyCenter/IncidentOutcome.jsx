import { Check, FileText, ListChecks } from 'lucide-react';
import { isFallIncident } from '../../../features/operations/emergencyCenter.js';
import { durationLabel } from '../../../features/operations/liveOperations.js';
import './incidentOutcome.css';

const day = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
const clock = new Intl.DateTimeFormat('vi-VN', { timeStyle: 'medium', hourCycle: 'h23' });
const hasTime = value => Number.isFinite(Date.parse(value));

function OutcomeTime({ at, start }) {
  if (!hasTime(at)) return 'Chưa ghi nhận';
  const date = day.format(Date.parse(at)), time = clock.format(Date.parse(at));
  return <time dateTime={at} title={`${date} · ${time}`}>
    {time}{(!hasTime(start) || date !== day.format(Date.parse(start))) && <small>{date}</small>}
  </time>;
}

export default function IncidentOutcome({ incident, info }) {
  const { occurredAt, acknowledgedAt, startedAt, resolvedAt, closedAt } = incident;
  const falseAlarm = incident.status === 'FALSE_ALARM';
  const resolved = hasTime(resolvedAt);
  const end = resolved ? resolvedAt : closedAt;
  const duration = durationLabel((Date.parse(end) - Date.parse(occurredAt)) / 1000);
  const owner = incident.acknowledgedByAccountId ? info.owner : info.responder;
  const ownerId = incident.acknowledgedByAccountId || incident.sosResponderAccountId;
  const differentResolver = info.resolver && owner && ownerId !== incident.resolvedByAccountId;
  const firstLabel = isFallIncident(incident) ? 'Phát hiện' : 'Ghi nhận';
  const lastLabel = falseAlarm ? 'Báo động nhầm' : resolved ? 'Hoàn tất' : 'Đóng hồ sơ';
  // Some records close without a resolution. Never infer a start time from the acknowledgement.
  const steps = [
    [firstLabel, occurredAt],
    ['Tiếp nhận', acknowledgedAt],
    ['Hỗ trợ', !falseAlarm && startedAt],
    [lastLabel, end],
  ].filter(([, at]) => hasTime(at));
  const separateClose = resolved && hasTime(closedAt) && Date.parse(closedAt) !== Date.parse(resolvedAt);
  const showCloseInSummary = separateClose && steps.length === 4;
  if (separateClose && !showCloseInSummary) steps.push(['Đóng hồ sơ', closedAt]);

  return <section className={`ec-outcome ${falseAlarm || !resolved ? 'ec-muted' : 'ec-green'}`} aria-label="Kết quả xử lý">
    <header>
      <h4><span className="ec-outcome-check"><Check size={15}/></span>Kết quả xử lý</h4>
      {duration && <span className="ec-outcome-duration" title={`${firstLabel} → ${lastLabel}`}>{duration}</span>}
    </header>
    <dl>
      <div>
        <dt>{!owner && info.resolver ? 'Người xác nhận' : 'Người phụ trách'}</dt>
        <dd>{owner || info.resolver || 'Chưa ghi nhận'}</dd>
        {differentResolver && <dd><small>Xác nhận kết quả · {info.resolver}</small></dd>}
      </div>
      <div><dt>Tiếp nhận</dt><dd><OutcomeTime at={acknowledgedAt} start={occurredAt}/></dd></div>
      <div>
        <dt>{lastLabel}</dt><dd><OutcomeTime at={end} start={occurredAt}/></dd>
        {showCloseInSummary && <dd><small>Đóng hồ sơ · <OutcomeTime at={closedAt} start={occurredAt}/></small></dd>}
      </div>
    </dl>
    <div className="ec-outcome-note">
      <h4><FileText size={18}/>{falseAlarm ? 'Lý do báo động nhầm' : 'Ghi chú'}</h4>
      <p>{incident.resolutionNote?.trim() || 'Chưa có ghi chú.'}</p>
    </div>
    {steps.length > 0 && <section className="ec-timeline" aria-label="Tiến trình xử lý">
      <h4><ListChecks size={19}/>Tiến trình xử lý</h4>
      <ol>{steps.map(([label, at]) => <li className="is-done" key={label}>
        <span className="ec-timeline-dot"><Check size={16}/></span>
        <strong>{label}</strong>
        <OutcomeTime at={at} start={occurredAt}/>
      </li>)}</ol>
    </section>}
  </section>;
}
