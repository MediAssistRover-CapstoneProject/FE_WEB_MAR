import { INCIDENT_ROOT } from '../operations/emergencyApi.js';
import { INCIDENT_STATUSES, incidentSource } from '../operations/emergencyCenter.js';
import { alertStates, isRestrictedAlert, notificationLabels } from './monitoringModel.js';

export const notificationEndpoints = { incident: `GET ${INCIDENT_ROOT}`, alert: 'GET /api/v1/alerts' };
const timeField = { incident: 'occurredAt', alert: 'createdAt' };
const requestSize = 40;

export function notificationEntry(kind, row) {
  if (kind === 'incident') {
    if (!row?.incidentId) return null;
    return {
      id: row.incidentId, kind, time: row.occurredAt, title: incidentSource(row), message: row.description,
      status: INCIDENT_STATUSES[row.status]?.label, severity: row.severity,
    };
  }
  // The emergency flow also registers a companion SOS alert for the same incident.
  if (!row?.alertId || (row.incidentId && row.notificationType === 'SOS' && !row.jobStepId)) return null;
  const restricted = isRestrictedAlert(row);
  return {
    id: row.alertId, kind, time: row.createdAt,
    title: restricted ? incidentSource({ incidentType: row.notificationType }) : notificationLabels[row.notificationType] || 'Thông báo hệ thống',
    restrictedStatus: restricted ? row.status || 'ALL' : null,
    message: row.message, severity: row.severity,
    status: restricted && row.dataJson.review_outcome === 'FALSE_ALARM' ? 'Báo nhầm' : alertStates[row.status],
  };
}

export const notificationKey = ({ kind, id }) => `${kind}:${id}`;
export const newestNotificationFirst = (a, b) => (Date.parse(b.time) || 0) - (Date.parse(a.time) || 0);

async function fillSource(source, fetchPage) {
  if (source.buffer.length || source.done) return;
  const { kind, page, to } = source;
  const result = await fetchPage(notificationEndpoints[kind], { page, size: requestSize, to });
  if (!Array.isArray(result?.content)) throw Error('Danh sách thông báo không đúng định dạng.');
  const rows = result.content;
  const latest = Date.parse(rows[0]?.[timeField[kind]]);
  // Keep new arrivals ahead of the first page from shifting subsequent offsets.
  if (!page && Number.isFinite(latest)) source.to = new Date(latest + 1).toISOString();
  source.buffer = rows.map(row => ({ time: row?.[timeField[kind]], entry: notificationEntry(kind, row) }));
  source.page += 1;
  source.done = result.last || source.page >= result.totalPages || rows.length < requestSize;
}

export async function readNotificationHistory(fetchPage, { kind, limit, previous }) {
  if (previous && (previous.complete || previous.entries.length >= limit)) return previous;
  const kinds = kind ? [kind] : Object.keys(notificationEndpoints);
  const entries = previous ? [...previous.entries] : [];
  // Commit the offsets and buffers together with their rows after the whole read succeeds.
  const sources = previous
    ? previous.sources.map(source => ({ ...source, buffer: [...source.buffer] }))
    : kinds.map(kind => ({ kind, page: 0, buffer: [], done: false }));
  const seen = new Set(entries.map(notificationKey));
  await Promise.all(sources.map(source => fillSource(source, fetchPage)));
  while (entries.length < limit) {
    const source = sources.filter(item => item.buffer.length)
      .sort((a, b) => newestNotificationFirst(a.buffer[0], b.buffer[0]))[0];
    if (!source) break;
    const { entry } = source.buffer.shift();
    if (entry) {
      const key = notificationKey(entry);
      if (!seen.has(key)) {
        entries.push(entry);
        seen.add(key);
      }
    }
    if (entries.length < limit) await fillSource(source, fetchPage);
  }

  return { entries, sources, complete: sources.every(source => source.done && !source.buffer.length) };
}
