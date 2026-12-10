import { clearSession, getRefreshToken, isDemoSession } from '../../shared/session/session.js';
import { clearToasts, toast } from '../../shared/notifications/toast.js';
import { logout } from './authApi.js';

export async function logoutSession() {
  try {
    if (!isDemoSession()) await logout(getRefreshToken());
  } catch {
    // Sign out locally even when the server is unavailable.
  } finally {
    clearSession();
    clearToasts();
    toast.success('Đã đăng xuất');
  }
}
