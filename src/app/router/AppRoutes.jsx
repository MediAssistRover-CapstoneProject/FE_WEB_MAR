import { lazy } from 'react';
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import AppLayout from '../layouts/AppLayout.jsx';
import LandingPage from '../../pages/Landing/LandingPage.jsx';
import LoginPage from '../../pages/Auth/LoginPage.jsx';
import RegisterPage from '../../pages/Auth/RegisterPage.jsx';
import ChangePasswordPage from '../../pages/Auth/ChangePasswordPage.jsx';
import ProtectedRoute from './ProtectedRoute.jsx';

const AdminRoute = lazy(() => import('./AdminRoute.jsx'));
const WorkflowLayout = lazy(() => import('../layouts/WorkflowLayout.jsx'));
const WorkflowDesigner = lazy(() => import('../../pages/Workflows/WorkflowDesignerPage.jsx'));
const Workstations = lazy(() => import('../../pages/Workstations/WorkstationsPage.jsx'));

function LandingRoute() {
  const navigate = useNavigate();
  return <LandingPage onLogin={() => navigate('/login')} onRegister={() => navigate('/register')} />;
}

export default function AppRoutes() {
  return <Routes>
    <Route element={<AppLayout />}>
      <Route index element={<LandingRoute />} />
      <Route path="login" element={<LoginPage />} />
      <Route path="register" element={<RegisterPage />} />
      <Route path="change-password" element={<ProtectedRoute allowPasswordChange><ChangePasswordPage /></ProtectedRoute>} />
      <Route element={<ProtectedRoute />}>
        <Route path="admin/:screenSlug?" element={<AdminRoute />} />
        <Route path="workstations" element={<WorkflowLayout page={Workstations} />} />
      </Route>
      <Route path="workflow" element={<ProtectedRoute adminOnly><WorkflowLayout page={WorkflowDesigner} /></ProtectedRoute>} />
      <Route path="workflows" element={<Navigate to="/workflow" replace />} />
    </Route>
  </Routes>;
}
