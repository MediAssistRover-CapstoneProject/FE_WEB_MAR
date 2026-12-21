import { restrictedAlertsUrl } from '../../features/monitoring/monitoringModel.js';

const screenRoutes = {
  Dashboard: '/admin',
  'Map Studio': '/admin/map',
  'Facility Management': '/admin/facility',
  'Live Operations': '/admin/live-operations',
  'Emergency Center': '/admin/emergency-center',
  Patrol: '/admin/patrol',
  'Staff Shifts': '/admin/staff-shifts',
  'Robot Status': '/admin/robots',
  'Robot Setup': '/admin/robot-setup',
  Alerts: '/admin/alerts',
  'History & Replay': '/admin/history-replay',
  Analytics: '/admin/analytics',
  'Audit Logs': '/admin/audit-logs',
  'Workflow Dispatch': '/admin/workflow-dispatch',
  'Delivery Timeouts': '/admin/delivery-timeouts',
  'Voice & Scripts': '/admin/voice-scripts',
  'Users & Roles': '/admin/users-roles',
  'System Settings': '/admin/system-settings',
  'My Account': '/admin/my-account',
};

const slugToScreen = Object.fromEntries(Object.entries(screenRoutes)
  .filter(([, path]) => path.startsWith('/admin/'))
  .map(([screen, path]) => [path.slice('/admin/'.length), screen]));

export function pathForScreen(screen) {
  const canonicalScreen = screen === 'Public Catalog' ? 'Facility Management' : screen === 'Workflow Management' ? 'Workflows' : screen;
  return canonicalScreen === 'Workflows' ? '/workflow' : screenRoutes[canonicalScreen] || '/admin';
}

export function notificationDetailPath({ kind, id, restrictedStatus }) {
  if (restrictedStatus) return restrictedAlertsUrl(restrictedStatus, id);
  const incident = kind === 'incident';
  const query = new URLSearchParams(incident ? { incidentId: id } : { status: 'ALL', alertId: id });
  return pathForScreen(incident ? 'Emergency Center' : 'Alerts') + '?' + query;
}

export function screenForSlug(slug) {
  if (slug === 'public-catalog') return 'Facility Management';
  return slugToScreen[slug] || null;
}
