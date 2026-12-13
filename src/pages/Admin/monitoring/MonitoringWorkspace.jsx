import { NavLink } from 'react-router-dom';
import { monitoringScreens, screenTitles } from '../../../app/router/navigation.js';
import { pathForScreen } from '../../../app/router/screenRoutes.js';
import { getSession } from '../../../shared/session/session.js';
import AlertsPage from './AlertsPage.jsx';
import AnalyticsPage from './AnalyticsPage.jsx';
import AuditPage from './AuditPage.jsx';
import HistoryPage from './HistoryPage.jsx';
import './monitoring.css';

export const monitoringPages = {
  'Alerts': AlertsPage,
  'History & Replay': HistoryPage,
  'Analytics': AnalyticsPage,
  'Audit Logs': AuditPage,
};

export default function MonitoringWorkspace({ section, children }) {
  const role = getSession()?.account?.role;
  if (!['ADMIN', 'STAFF'].includes(role) || section !== 'Alerts' && role !== 'ADMIN') {
    return <p className="mw-denied" role="status">Tài khoản này không có quyền xem mục giám sát này.</p>;
  }
  return <>
    {role === 'ADMIN' && <nav className="mw-mobile-nav" aria-label="Các trang giám sát">
      {monitoringScreens.map(screen => <NavLink to={pathForScreen(screen)} key={screen}>{screenTitles[screen]}</NavLink>)}
    </nav>}
    {children}
  </>;
}
