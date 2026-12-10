import { useNavigate } from 'react-router-dom';
import AuthShell from './components/AuthShell.jsx';
import LoginForm from './components/LoginForm.jsx';
import { clearSession, createDemoSession, createSession, updateCurrentUser } from '../../shared/session/session.js';
import { getCurrentUser, login as loginWithApi } from '../../features/auth/authApi.js';
import { DEMO_USERNAME, loginWithMockApi } from '../../features/auth/mockAuthApi.js';
import { clearToasts, toast } from '../../shared/notifications/toast.js';

export default function LoginPage() {
  const navigate = useNavigate();
  const login = async (credentials) => {
    if (credentials.username.toLowerCase() === DEMO_USERNAME) {
      createDemoSession(loginWithMockApi(credentials));
      clearToasts();
      toast.success('Đã đăng nhập');
      navigate('/admin');
      return;
    }
    const tokens = await loginWithApi(credentials);
    if (!tokens?.accessToken) throw new Error('Máy chủ chưa trả phiên đăng nhập hợp lệ. Vui lòng thử lại.');
    createSession({ tokens });
    if (tokens.mustChangePassword) { navigate('/change-password', { replace: true }); return; }
    try {
      const account = await getCurrentUser();
      if (!account || !['ADMIN', 'STAFF'].includes(account.role)) throw new Error('Tài khoản chưa được cấp quyền truy cập. Vui lòng liên hệ quản trị viên.');
      updateCurrentUser(account);
    } catch (error) {
      clearSession();
      throw error;
    }
    clearToasts();
    toast.success('Đã đăng nhập');
    navigate('/admin');
  };

  return (
    <AuthShell>
      <LoginForm
        onHome={() => navigate('/')}
        onAuthenticated={login}
      />
    </AuthShell>
  );
}
