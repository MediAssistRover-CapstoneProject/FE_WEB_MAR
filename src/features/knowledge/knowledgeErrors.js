const errorMessages = {
  'Knowledge document not found': 'Tài liệu này không còn trong kho dữ liệu AI.',
  'Knowledge chunk not found': 'Đoạn này không còn trong tài liệu.',
  KNOWLEDGE_EXTRACTION_NOT_READY: 'Văn bản trích xuất chưa sẵn sàng.',
  KNOWLEDGE_REPLACEMENT_PENDING: 'Một phiên bản mới của tài liệu đang được xử lý.',
  KNOWLEDGE_ORIGINAL_FILE_MISSING: 'Máy chủ không còn tệp nguồn để tạo phiên bản mới.',
  KNOWLEDGE_TEXT_UPDATE_REQUIRES_READY_INDEXED_DOCUMENT: 'Chỉ có thể sửa văn bản của tài liệu đã lập chỉ mục và đang hoạt động.',
  KNOWLEDGE_CHUNK_UPDATE_REQUIRES_READY_V3_DOCUMENT: 'Phiên bản tài liệu này chưa hỗ trợ sửa riêng từng đoạn.',
  KNOWLEDGE_DELETE_IN_PROGRESS: 'Tài liệu đang được xử lý. Hãy thử xóa lại sau.',
  KNOWLEDGE_UPLOAD_OUTCOME_UNKNOWN: 'Cần kiểm tra kết quả tải tệp trên máy chủ trước khi xóa.',
};

export function knowledgeError(error) {
  const missingEndpoint = error.status === 405 || (error.status === 404 && error.message === 'API endpoint not found');
  if (missingEndpoint && /\/chunks(?:\/|$)/.test(error.body?.path || '')) {
    return 'Máy chủ này chưa hỗ trợ thao tác trên từng đoạn. Bạn có thể dùng văn bản OCR của tài liệu.';
  }
  return errorMessages[error.message] || error.message || 'Không thực hiện được yêu cầu.';
}
