import { apiRequest } from '../../shared/api/client.js';

const KNOWLEDGE = '/api/v1/knowledge';
export const KNOWLEDGE_DOCUMENTS = `${KNOWLEDGE}/documents`;
export const documentFileTypes = '.pdf,.docx,.doc,.txt,.md';
export const documentStatuses = {
  QUEUED: 'Chờ xử lý', UPLOADING: 'Đang gửi tệp', ATTACHING: 'Đang đưa vào kho AI', PROCESSING: 'Đang xử lý',
  COMPLETED: 'Sẵn sàng', FAILED: 'Xử lý lỗi', CANCELLED: 'Đã hủy',
  RECONCILIATION_REQUIRED: 'Cần kiểm tra xử lý',
};
export const documentPending = doc => ['QUEUED', 'UPLOADING', 'ATTACHING', 'PROCESSING'].includes(doc?.status);

const documentPath = id => `${KNOWLEDGE_DOCUMENTS}/${encodeURIComponent(id)}`;
const chunkPath = (id, chunkId) => `${documentPath(id)}/chunks/${encodeURIComponent(chunkId)}`;

async function readPage(path, params, signal, request = apiRequest) {
  const result = await request(`${path}?${new URLSearchParams(params)}`, { signal });
  if (!Array.isArray(result?.content) || !Number.isInteger(result.totalElements) || result.totalElements < 0) {
    throw new Error('Không đọc được danh sách từ máy chủ.');
  }
  return result;
}

function search(path, query, { page = 0, size = 20, documentId } = {}, signal) {
  const q = query.trim();
  if (q.length < 2 || q.length > 200 || /[\u0000-\u001f\u007f-\u009f]/u.test(q)) {
    throw new Error('Nhập từ khóa từ 2 đến 200 ký tự để tìm nội dung.');
  }
  return readPage(path, { q, ...(documentId ? { documentId } : {}), page, size }, signal);
}

export const knowledgeApi = {
  list: (page = 0, size = 20, signal) => readPage(KNOWLEDGE_DOCUMENTS, { page, size }, signal),
  get: (id, signal) => apiRequest(documentPath(id), { signal }),
  async extractedText(id, signal) {
    const response = await apiRequest(`${documentPath(id)}/extracted-text`, {
      signal, headers: { Accept: 'text/plain, application/json' }, responseType: 'response',
    });
    return response.text();
  },
  chunks: (id, signal) => apiRequest(`${documentPath(id)}/chunks`, { signal }),
  searchDocuments: (q, paging, signal) => search(`${KNOWLEDGE_DOCUMENTS}/search`, q, paging, signal),
  searchChunks: (q, paging, signal) => search(`${KNOWLEDGE}/chunks/search`, q, paging, signal),
  upload: (file, signal) => apiRequest(KNOWLEDGE_DOCUMENTS, { method: 'POST', body: documentUploadBody(file), signal }),
  replace: (id, file, signal) => apiRequest(`${documentPath(id)}/replace`, { method: 'POST', body: documentUploadBody(file), signal }),
  retry: (id, signal) => apiRequest(`${documentPath(id)}/retry`, { method: 'POST', signal }),
  updateText: (id, content, signal) => apiRequest(documentPath(id), { method: 'PUT', body: { content }, signal }),
  updateChunk: (id, chunkId, content, signal) => apiRequest(chunkPath(id, chunkId), { method: 'PUT', body: { content }, signal }),
  deleteDocument: (id, signal) => apiRequest(documentPath(id), { method: 'DELETE', signal }),
  deleteChunk: (id, chunkId, signal) => apiRequest(chunkPath(id, chunkId), { method: 'DELETE', signal }),
};

export async function loadKnowledgeDocuments(signal, request = apiRequest) {
  const documents = [];
  for (let page = 0; ; page++) {
    const result = await readPage(KNOWLEDGE_DOCUMENTS, { page, size: 100 }, signal, request);
    documents.push(...result.content);
    if (!result.content.length || documents.length >= result.totalElements) return documents;
  }
}

export function documentFileError(file) {
  if (!file || !file.size) return 'Chọn tài liệu có nội dung để tải lên.';
  if (!documentFileTypes.split(',').some(extension => file.name.toLowerCase().endsWith(extension))) {
    return 'Chỉ hỗ trợ PDF, DOCX, DOC, TXT hoặc MD.';
  }
  if (file.size > 20 * 1024 * 1024) return 'Tệp phải nhỏ hơn hoặc bằng 20 MB.';
  return '';
}

export function documentUploadBody(file) {
  const error = documentFileError(file);
  if (error) throw new Error(error);
  const body = new FormData();
  body.append('file', file);
  return body;
}
