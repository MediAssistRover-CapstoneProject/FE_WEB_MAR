export function demoResponse(path) {
  if (path.startsWith('/api/v1/admin/reports/overview')) {
    return {
      robotsByStatus: {}, succeededJobs: 0, terminalJobs: 0,
      jobCompletionRatePercent: 0, openAlerts: 0, activeEmergencyIncidents: 0,
    };
  }
  if (path.includes('/workflows/step-types') || path === '/api/v1/workflows/published') return [];
  return { content: [], totalElements: 0, totalPages: 0, number: 0, size: 0 };
}
