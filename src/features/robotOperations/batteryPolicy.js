const stateLabels = {
  NORMAL: 'Bình thường', LOW: 'Pin thấp', RETURN_REQUESTED: 'Đã yêu cầu về sạc',
  WAITING_FOR_STOP: 'Chờ robot dừng', BLOCKED: 'Về sạc bị chặn',
  RETURNING: 'Đang về điểm sạc', ARRIVED: 'Đã đến điểm sạc', FAILED: 'Về sạc thất bại',
};

const blockReasons = {
  WAITING_FOR_PHYSICAL_STOP: 'Đang chờ xác nhận robot đã dừng.',
  DELIVERY_RECOVERY_REQUIRED: 'Cần hoàn tất xử lý bàn giao hàng.',
  INCIDENT_OR_MEDIA_HOLD: 'Robot đang phục vụ sự cố hoặc phiên hỗ trợ trực tiếp.',
  MAPPING_ACTIVE: 'Robot đang quét bản đồ.',
  ROBOT_UNAVAILABLE: 'Robot chưa sẵn sàng hoạt động.',
  NO_ACTIVE_MAP: 'Chưa có bản đồ đang hoạt động.',
  MISSING_CHARGER: 'Chưa cấu hình điểm sạc hợp lệ trên bản đồ hiện tại.',
  CHARGER_UNAVAILABLE: 'Điểm sạc đã chọn hiện không khả dụng.',
  NAVIGATION_NOT_READY: 'Chưa xác minh phiên dẫn đường.',
  BATTERY_TELEMETRY_UNAVAILABLE: 'Chưa có thông số pin mới.',
  RETURN_WORKFLOW_UNAVAILABLE: 'Chưa có quy trình về sạc phù hợp.',
  WARNING_JOB_FAILED: 'Tác vụ thông báo về sạc gặp lỗi.',
  RETURN_JOB_MISSING: 'Chưa tìm thấy tác vụ về sạc.',
  RETURN_JOB_FAILED: 'Tác vụ về sạc gặp lỗi.',
  TEST_EXPIRED: 'Đã hết thời gian kiểm thử. Đang chờ robot dừng.',
};

export function batteryStateLabel(state) {
  return stateLabels[state] || state || 'Chưa có dữ liệu';
}

export function batteryBlockReason(code) {
  if (!code) return '';
  return blockReasons[code] || `Cần kiểm tra điều kiện vận hành (${code}).`;
}

export function batteryLevel(percent, policy) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100 ||
      !Number.isFinite(policy?.lowThreshold) || !Number.isFinite(policy?.criticalThreshold)) return '';
  if (percent <= policy.criticalThreshold) return 'critical';
  return percent <= policy.lowThreshold ? 'low' : 'normal';
}

export function batteryDetailsUrl(robotId) {
  const params = new URLSearchParams({ tab: 'battery' });
  if (robotId) params.set('robotId', robotId);
  return `/admin/robots?${params}`;
}
