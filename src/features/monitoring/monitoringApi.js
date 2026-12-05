import { apiRequest } from '../../shared/api/client.js';
import { callBackend } from '../../shared/api/contractRequest.js';
import { batteryAlertTypes } from './monitoringModel.js';

function query(path, params = {}) {
  const search = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));
  return `${path}${search.size ? `?${search}` : ''}`;
}

export const monitoringApi = {
  listDetections: (params) => apiRequest(query('/api/v1/admin/monitoring/detections', params)),
};

export async function applyAlertAction(id, action, reason) {
  if (!['acknowledge', 'resolve', 'close', 'false-alarm'].includes(action)) throw Error('Thao tác cảnh báo không hợp lệ.');
  const path = { id };
  const key = `POST /api/v1/alerts/{id}/${action}`;
  if (action === 'false-alarm') {
    const text = typeof reason === 'string' ? reason.trim() : '';
    if (text.length < 5 || text.length > 500) throw Error('Vui lòng nhập lý do báo động giả từ 5 đến 500 ký tự.');
    return callBackend(key, { path, body: { reason: text } }, { retry: false });
  }
  return callBackend(key, { path });
}

export async function readAlertPage(key, input, options) {
  const { robotId, ...query } = input.query;
  const grouped = query.type === 'BATTERY';
  if (!grouped && !(robotId && batteryAlertTypes.includes(query.type))) {
    return callBackend(key, { ...input, query }, options);
  }
  const { page = 0, size = 20 } = query;
  const end = (page + 1) * size;
  // The API filters by an exact type. The robot ID is inside each alert's dataJson.
  // Counting for one robot requires visiting every matching server page.
  const requestSize = robotId ? 100 : Math.min(100, end);
  const types = grouped ? batteryAlertTypes : [query.type];
  const groups = await Promise.all(types.map(async type => {
    const rows = [];
    const matchedIds = new Set();
    let totalElements = 0;
    for (let index = 0; ; index++) {
      const result = await callBackend(key, { query: { ...query, type, page: index, size: requestSize } }, options);
      if (!Array.isArray(result?.content) || !Number.isInteger(result.totalElements)) {
        throw Error('Danh sách cảnh báo pin không đúng định dạng.');
      }
      if (robotId) {
        for (const alert of result.content) {
          if (alert.dataJson?.robot_id !== robotId || matchedIds.has(alert.alertId)) continue;
          matchedIds.add(alert.alertId);
          if (rows.length < end) rows.push(alert);
        }
        totalElements = matchedIds.size;
      } else {
        totalElements = result.totalElements;
        rows.push(...result.content);
        if (rows.length >= end) break;
      }
      if (result.last || result.content.length < requestSize || (index + 1) * requestSize >= result.totalElements) break;
    }
    return { rows, totalElements };
  }));
  const combined = groups.flatMap(group => group.rows);
  combined.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const totalElements = groups.reduce((sum, group) => sum + group.totalElements, 0);
  const totalPages = Math.ceil(totalElements / size);
  return { content: combined.slice(page * size, end), page, size, totalElements, totalPages, first: page === 0, last: page + 1 >= totalPages };
}
