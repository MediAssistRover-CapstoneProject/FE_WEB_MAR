export const monitoringScreens = ['Alerts', 'History & Replay', 'Analytics', 'Audit Logs'];

export const navigationGroups = [
  ['Overview', ['Dashboard']],
  ['Operations', ['Live Operations', 'Emergency Center', 'Patrol', 'Staff Shifts']],
  ['Map & Navigation', ['Map Studio', 'Facility Management']],
  ['Robot', ['Robot Status', 'Robot Setup']],
  ['Monitoring', monitoringScreens],
  ['Automation', ['Workflows', 'Workflow Dispatch', 'Delivery Timeouts', 'Voice & Scripts']],
  ['Administration', ['Users & Roles', 'System Settings', 'My Account']],
];

export const screenTitles = {
  Dashboard: 'Bảng điều khiển',
  'Live Operations': 'Vận hành trực tiếp',
  'Emergency Center': 'Trung tâm khẩn cấp',
  Patrol: 'Tuần tra',
  'Staff Shifts': 'Ca trực',
  'Map Studio': 'Bản đồ',
  'Facility Management': 'Thông tin bệnh viện',
  'Robot Status': 'Trạng thái robot',
  'Robot Setup': 'Thiết lập vận hành',
  Alerts: 'Cảnh báo',
  'History & Replay': 'Lịch sử giám sát',
  Analytics: 'Phân tích',
  'Audit Logs': 'Nhật ký kiểm toán',
  Workflows: 'Quy trình',
  'Workflow Dispatch': 'Điều phối quy trình',
  'Delivery Timeouts': 'Thời gian giao hàng',
  'Voice & Scripts': 'Giọng nói & kịch bản',
  'Users & Roles': 'Quản lý nhân viên',
  'System Settings': 'Cài đặt hệ thống',
  'My Account': 'Tài khoản của tôi',
  'Workflow Management': 'Quản lý quy trình',
  'Public Catalog': 'Thông tin bệnh viện',
};

export const navigationGroupLabels = {
  Overview: 'Tổng quan',
  Operations: 'Vận hành',
  'Map & Navigation': 'Bản đồ & điều hướng',
  Robot: 'Robot',
  Monitoring: 'Giám sát',
  Automation: 'Tự động hóa',
  Administration: 'Quản trị',
};

export function isAdminScreen(screen) {
  return navigationGroups.some(([, items]) => items.includes(screen));
}
