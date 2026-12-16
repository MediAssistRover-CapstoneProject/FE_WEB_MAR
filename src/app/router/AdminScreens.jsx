import { lazy } from 'react';
import { pathForScreen } from './screenRoutes.js';
import ResourceWorkspace from '../../pages/Admin/resources/ResourceWorkspace.jsx';
import DashboardPage from '../../pages/Admin/dashboard/DashboardPage.jsx';
import StaffShiftsPage from '../../pages/Admin/shifts/StaffShiftsPage.jsx';
import UsersRolesPage from '../../pages/Admin/usersRoles/UsersRolesPage.jsx';
import HospitalInfoWorkspace from '../../pages/Admin/facility/HospitalInfoWorkspace.jsx';
import MapStudioPage from '../../pages/Admin/mapStudio/MapStudioPage.jsx';
import RobotStatusPage from '../../pages/Admin/robotOperations/RobotStatusPage.jsx';
import RobotSetupPage from '../../pages/Admin/robotOperations/RobotSetupPage.jsx';
import PatrolPage from '../../pages/Admin/patrol/PatrolPage.jsx';
import EmergencyCenterPage from '../../pages/Admin/emergencyCenter/EmergencyCenterPage.jsx';
import LiveOperationsPage from '../../pages/Admin/liveOperations/LiveOperationsPage.jsx';
import WorkflowDispatchPage from '../../pages/Admin/workflowDispatch/WorkflowDispatchPage.jsx';
import DeliveryTimeoutsPage from '../../pages/Admin/deliveryTimeouts/DeliveryTimeoutsPage.jsx';
import VoiceScriptsPage from '../../pages/Admin/voiceScripts/VoiceScriptsPage.jsx';
import MonitoringWorkspace, { monitoringPages } from '../../pages/Admin/monitoring/MonitoringWorkspace.jsx';

const SystemSettingsPage = lazy(() => import('../../pages/Admin/settings/SystemSettingsPage.jsx'));

const screens = {
  Dashboard: () => <DashboardPage pathForScreen={pathForScreen} />,
  'Live Operations': LiveOperationsPage,
  'Emergency Center': EmergencyCenterPage,
  Patrol: PatrolPage,
  'Staff Shifts': StaffShiftsPage,
  'Map Studio': MapStudioPage,
  'Facility Management': HospitalInfoWorkspace,
  'Robot Status': RobotStatusPage,
  'Robot Setup': RobotSetupPage,
  ...monitoringPages,
  'Workflow Dispatch': WorkflowDispatchPage,
  'Delivery Timeouts': DeliveryTimeoutsPage,
  'Voice & Scripts': VoiceScriptsPage,
  'Users & Roles': UsersRolesPage,
  'System Settings': SystemSettingsPage,
  'My Account': ResourceWorkspace,
};

export default function AdminScreens({ screen = 'Dashboard' }) {
  const Screen = screens[screen] || screens.Dashboard;
  const page = <Screen key={screen} section={screen} />;
  return Object.hasOwn(monitoringPages, screen)
    ? <MonitoringWorkspace section={screen}>{page}</MonitoringWorkspace>
    : page;
}
