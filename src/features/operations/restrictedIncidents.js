import { isRestrictedAlert, restrictedAlertType } from '../monitoring/monitoringModel.js';
import { incidentQuery, loadIncidentHistory, newerIncident } from './emergencyCenter.js';

// Alerts have their own lifecycle. Only the queue uses incident statuses.
// Keep the original alert for authorization, media and /alerts/{id} actions.
export function normalizeRestrictedAlert(alert) {
  if (!isRestrictedAlert(alert) || !alert.alertId) return null;
  const data = alert.dataJson;
  const recipients = (alert.recipients || []).filter(row => row.accountId && (!row.channel || row.channel === 'WEB'));
  const owner = recipients.find(row => row.acknowledgedAt);
  const zoneId = data.zone_id || alert.zoneId;
  const finished = data.review_outcome === 'FALSE_ALARM' ? 'FALSE_ALARM' : 'CLOSED';
  const status = { OPEN: 'OPEN', ACKNOWLEDGED: 'IN_PROGRESS', RESOLVED: finished, CLOSED: finished }[alert.status];
  if (!status) return null;
  return {
    incidentId: `zone:${alert.alertId}`, incidentType: restrictedAlertType, alert,
    status, severity: alert.severity, rowVersion: alert.rowVersion,
    occurredAt: data.detected_at || alert.createdAt,
    robotId: data.robot_id, mapId: data.map_id, zoneId,
    zoneName: data.zone_name || (zoneId ? `Vùng · ${zoneId.slice(0, 8)}` : 'Vùng cấm'),
    sosResponderAccountId: recipients[0]?.accountId,
    acknowledgedByAccountId: owner?.accountId, acknowledgedAt: owner?.acknowledgedAt,
    resolvedByAccountId: data.reviewed_by, resolutionNote: data.review_reason,
  };
}

// Both endpoints cap pages at 100. Read only the prefix needed for a merged
// page, unless a client-side filter requires visiting all pages to count hits.
async function readStream(fetchPage, query, limit, project = row => row) {
  const size = Math.min(limit, 100);
  const rows = [];
  let scanAll = limit === Infinity;
  for (let page = 0; ; page++) {
    const result = await fetchPage({ ...query, page, size });
    if (!Array.isArray(result?.content) || !Number.isInteger(result.totalElements)) {
      throw Error('Danh sách cảnh báo không đúng định dạng.');
    }
    for (const raw of result.content) {
      const row = project(raw);
      if (row) rows.push(row);
      else scanAll = true; // A workflow can use the same type without a detection.
    }
    if (result.last || page + 1 >= result.totalPages || !result.content.length || (page + 1) * size >= result.totalElements) {
      return { content: rows, totalElements: rows.length };
    }
    if (!scanAll && rows.length >= limit) return { content: rows, totalElements: result.totalElements };
  }
}

// A transition between two concurrent requests can put one record in both.
function uniqueRows(streams) {
  const unique = new Map();
  for (const { content } of streams) {
    for (const row of content) unique.set(row.incidentId, newerIncident(unique.get(row.incidentId), row));
  }
  return [...unique.values()];
}

export async function loadRestrictedActive(fetchPage) {
  const streams = await Promise.all(['OPEN', 'ACKNOWLEDGED'].map(status =>
    readStream(fetchPage, { type: restrictedAlertType, status }, Infinity, normalizeRestrictedAlert)));
  return uniqueRows(streams);
}

function historyPage(streams, page, size) {
  const rows = uniqueRows(streams).sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)
    || a.incidentId.localeCompare(b.incidentId));
  const totalElements = rows.length + streams.reduce((count, stream) => count + stream.totalElements - stream.content.length, 0);
  return { content: rows.slice(page * size, (page + 1) * size), totalElements, totalPages: Math.ceil(totalElements / size) };
}

export async function loadRestrictedHistory(fetchPage, filters, page, size = 10) {
  const { from, to, severity, mapId } = incidentQuery(filters);
  // /alerts filters createdAt with an exclusive upper bound. The map and the
  // false-alarm outcome are only available inside dataJson.
  const query = { type: restrictedAlertType, severity, from, to: to && new Date(Date.parse(to) + 1).toISOString() };
  const limit = mapId || filters.status ? Infinity : (page + 1) * size;
  const project = raw => {
    const row = normalizeRestrictedAlert(raw);
    if (!row || (mapId && row.mapId !== mapId) || (filters.status && row.status !== filters.status)) return null;
    return row;
  };
  const streams = await Promise.all(['RESOLVED', 'CLOSED'].map(status =>
    readStream(fetchPage, { ...query, status }, limit, project)));
  return historyPage(streams, page, size);
}

export async function loadCombinedHistory(fetchIncidents, fetchAlerts, filters, page, size = 10) {
  if (filters.type === restrictedAlertType) {
    return fetchAlerts ? loadRestrictedHistory(fetchAlerts, filters, page, size) : historyPage([], page, size);
  }
  if (!fetchAlerts || filters.type) return loadIncidentHistory(fetchIncidents, filters, page, size);

  const end = (page + 1) * size;
  const [incidents, zones] = await Promise.all([
    loadIncidentHistory(query => readStream(fetchIncidents, query, end), filters, 0, end),
    loadRestrictedHistory(fetchAlerts, filters, 0, end).catch(error => {
      if (error?.name === 'AbortError') throw error;
      return null;
    }),
  ]);
  return { ...historyPage(zones ? [incidents, zones] : [incidents], page, size), zoneError: !zones };
}
