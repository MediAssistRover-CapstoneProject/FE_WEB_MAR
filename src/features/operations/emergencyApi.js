import { apiRequest } from '../../shared/api/client.js';
import { getSession } from '../../shared/session/session.js';
import { FALL_INCIDENT_TYPE, isFallIncident } from './emergencyCenter.js';

export const INCIDENT_ROOT = '/api/v1/emergency-incidents';
const incidentPath = id => `${INCIDENT_ROOT}/${encodeURIComponent(id)}`;
const snapshotPath = id => `${incidentPath(id)}/snapshot`;

export function hasIncidentSnapshot(incident, account) {
  return account?.role === 'ADMIN' && !!account.accountId && incident?.incidentType === FALL_INCIDENT_TYPE
    && !!incident.incidentId && incident.sourceEvidenceRef === snapshotPath(incident.incidentId);
}

export async function getIncidentSnapshot(incident, signal) {
  // Never forward a bearer token to a URL supplied by the incident.
  if (!hasIncidentSnapshot(incident, getSession()?.account)) return null;
  const image = await apiRequest(snapshotPath(incident.incidentId), { responseType: 'blob', signal });
  if (image.type.split(';')[0] !== 'image/jpeg' || !image.size || image.size > 256 * 1024) {
    throw Error('Ảnh lúc phát hiện không hợp lệ.');
  }
  return image;
}

export const getIncident = (id, signal) => apiRequest(incidentPath(id), { signal });
export const getIncidentRouting = (id, signal) => apiRequest(`${incidentPath(id)}/routing`, { signal });
export const retryIncidentRouting = (id, rowVersion, signal) => apiRequest(`${incidentPath(id)}/retry-routing`, {
  method: 'POST', body: { rowVersion }, signal, retry: false,
});
export function actOnIncident(id, action, { note, signal } = {}) {
  if (!['acknowledge', 'start', 'confirm', 'resolve', 'close', 'false-alarm'].includes(action)) throw Error('Thao tác sự cố không hợp lệ.');
  return apiRequest(`${incidentPath(id)}/${action}`, { method: 'POST', signal,
    ...(['resolve', 'false-alarm'].includes(action) ? { body: { resolutionNote: note?.trim() } } : {}) });
}
export const getIncidentLocation = (id, signal) => apiRequest(`${incidentPath(id)}/location`, { signal });
export const getIncidentResponseRoute = (id, signal) => apiRequest(`${incidentPath(id)}/response-route`, { signal });
export const getSavedIncidentResponseRoute = (id, signal) => apiRequest(`${incidentPath(id)}/response-route/saved`, { signal });

const sameIncidentMap = (value, incident) => value?.unit === 'cm' && value.mapId === incident.mapId
  && (value.incidentId == null || value.incidentId === incident.incidentId);
const matchesIncidentPoint = (point, incident) => point?.xCm === incident.xM * 100 && point?.yCm === incident.yM * 100;

function needsSavedPair(id, incident, location) {
  return id && isFallIncident(incident) && incident.incidentId === id && ['RESOLVED', 'CLOSED', 'FALSE_ALARM'].includes(incident.status)
    && [incident.xM, incident.yM].every(Number.isFinite) && incident.mapId && sameIncidentMap(location, incident)
    && typeof location.mapAssetHash === 'string' && location.mapAssetHash.trim()
    && (incident.mapAssetHash == null || incident.mapAssetHash === location.mapAssetHash)
    && ['PREVIEW', 'UNAVAILABLE'].includes(location.status) && location.estimatedPatientLocation == null && location.estimatedCapturedAt == null
    && (location.patientLocation == null || location.robotObservationLocation == null)
    && (location.patientLocation == null || matchesIncidentPoint(location.patientLocation, incident));
}

function recordedPair(saved, incident, location) {
  if (!sameIncidentMap(saved, incident) || saved.mapAssetHash !== location.mapAssetHash || saved.status !== 'FOUND'
    || !['PATIENT_RGBD', 'PATIENT_RGBD_NEARBY_WALKABLE'].includes(saved.destinationBasis)
    || saved.estimatedPatientLocation != null || !matchesIncidentPoint(saved.patientLocation, incident)) return location;
  const { patientLocation, robotObservationLocation: robot, destinationCapturedAt } = saved;
  const previous = location.robotObservationLocation;
  if (![robot?.xCm, robot?.yCm].every(Number.isFinite)
    || previous != null && (previous.xCm !== robot.xCm || previous.yCm !== robot.yCm)) return location;
  // Pi may refine a detection for up to 12 seconds. Never combine different samples.
  const captured = Date.parse(destinationCapturedAt);
  const elapsed = captured - Date.parse(incident.occurredAt);
  if (typeof destinationCapturedAt !== 'string' || !Number.isFinite(captured)
    || (location.destinationCapturedAt != null && location.destinationCapturedAt !== destinationCapturedAt)
    || (incident.occurredAt != null && !(elapsed >= 0 && elapsed <= 12000))
    || (location.destinationCapturedAt == null && incident.occurredAt == null)) return location;
  return { status: 'PREVIEW', unit: 'cm', mapId: saved.mapId, mapAssetHash: saved.mapAssetHash,
    patientLocation, robotObservationLocation: robot, destinationCapturedAt, destinationBasis: 'PATIENT_RGBD' };
}

export async function getHistoricalFallLocation(id, signal, incident) {
  let location;
  try {
    location = await getIncidentLocation(id, signal);
  } catch (error) {
    // Older servers restrict /location to active falls. Only successful routes were archived.
    if (signal?.aborted || error.status !== 422) throw error;
    return getSavedIncidentResponseRoute(id, signal);
  }
  signal?.throwIfAborted();
  if (!needsSavedPair(id, incident, location)) return location;
  let saved;
  try {
    saved = await getSavedIncidentResponseRoute(id, signal);
  } catch (error) {
    if (signal?.aborted || error.name === 'AbortError' || [401, 403].includes(error.status)) throw error;
    return location;
  }
  signal?.throwIfAborted();
  return recordedPair(saved, incident, location);
}
export const getIncidentMediaSession = (id, signal) => apiRequest(`/api/v1/media-sessions/${encodeURIComponent(id)}`, { signal });

export function emergencyError(error) {
  return ({
    MEDIA_FALL_REVIEW_NOT_ACTIVE: 'Cần mở camera của sự cố này và chờ robot kết nối trước khi xác nhận.',
    MEDIA_FALL_REVIEW_REQUIRES_MONITOR: 'Sự cố nghi té ngã cần phiên camera xác minh riêng.',
    MEDIA_ROBOT_STOP_PENDING: 'Robot đang hoàn tất dừng để hỗ trợ. Hãy chờ rồi kết nối lại.',
    MEDIA_DEVICE_NOT_CONNECTED: 'Robot chưa kết nối dịch vụ camera. Sự cố vẫn được giữ để kiểm tra trực tiếp.',
    MEDIA_DISABLED: 'Máy chủ chưa bật dịch vụ camera. Sự cố vẫn được giữ để kiểm tra trực tiếp.',
    ROBOT_MEDIA_SESSION_ALREADY_OPEN: 'Robot đang có phiên camera khác. Hãy kiểm tra người đang phụ trách.',
    MEDIA_ALREADY_ACCEPTED_BY_ANOTHER_STAFF: 'Một nhân viên khác đã tiếp nhận phiên camera này.',
    MEDIA_SESSION_CLOSED: 'Phiên camera đã kết thúc. Hãy mở lại camera của sự cố.',
    MEDIA_INCIDENT_ALREADY_CLOSED: 'Sự cố đã kết thúc. Hãy tải lại thông tin.',
  })[error?.message] || error?.message || 'Không thực hiện được thao tác. Vui lòng thử lại.';
}
