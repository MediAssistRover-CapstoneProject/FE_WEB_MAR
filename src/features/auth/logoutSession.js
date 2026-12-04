import { clearSession, getRefreshToken, isDemoSession } from '../../shared/session/session.js';
import { logout } from './authApi.js';

export async function logoutSession() {
  try {
    if (!isDemoSession()) await logout(getRefreshToken());
  } catch {
    // Sign out locally even when the server is unavailable.
  } finally {
    clearSession();
  }
}
