import { apiRequest } from '../../shared/api/client.js';

function query(path, params = {}) {
  const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));
  return `${path}${search.size ? `?${search}` : ''}`;
}

export const operationsApi = {
  listJobs: (params) => apiRequest(query('/api/v1/jobs', params)),
  listRequests: (params, options) => apiRequest(query('/api/v1/service-requests', params), options),
  getRequest: (id, options) => apiRequest(`/api/v1/service-requests/${encodeURIComponent(id)}`, options),
  submitRequest: (id) => apiRequest(`/api/v1/service-requests/${encodeURIComponent(id)}/submit`, { method: 'POST', retry: false }),
  retireSchedule: (id) => apiRequest(`/api/v1/schedules/${id}/retire`, { method: 'POST' }),
};
