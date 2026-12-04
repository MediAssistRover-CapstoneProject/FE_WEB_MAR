import { apiRequest } from '../../shared/api/client.js';

export const adminApi = {
  getStaffFaceStatus: (accountId, signal) => apiRequest(`/api/v1/staff/${encodeURIComponent(accountId)}/face-status`, { signal }),
  reviewStaffFace: (accountId, { avatarVersion, approve }, signal) => apiRequest(`/api/v1/admin/staff/${encodeURIComponent(accountId)}/face-review`, {
    method: 'POST', body: { avatarVersion, approve }, signal,
  }),
};
