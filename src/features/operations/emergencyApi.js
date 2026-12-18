import { apiRequest } from '../../shared/api/client.js';
import { getSession } from '../../shared/session/session.js';
import { FALL_INCIDENT_TYPE } from './emergencyCenter.js';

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
export async function getHistoricalFallLocation(id, signal) {
  try {
    return await getIncidentLocation(id, signal);
  } catch (error) {
    // Older servers restrict /location to active falls. Only successful routes were archived.
    if (signal?.aborted || error.status !== 422) throw error;
    return getSavedIncidentResponseRoute(id, signal);
  }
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
