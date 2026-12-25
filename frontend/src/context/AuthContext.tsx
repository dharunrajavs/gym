import { onAuthStateChanged } from 'firebase/auth';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { notify } from '../components/ui/notify';
import { getStoredSessionRaw, SESSION_STORAGE_KEY } from '../services/apiClient';
import { authService } from '../services/apiService';
import {
  ensureEmulatorsInitialized,
  getFirebaseAuth,
  IS_MOCK_DATA_MODE,
  isFirebaseConfigured,
} from '../services/firebase';
import {
  completeGoogleRedirectIfPending,
  resolveCurrentFirebaseUser,
} from '../services/firebaseService';
import type { AuthSession, User, UserPreferences, UserRole } from '../types';
import { AuthContext } from './useAuth';
import type { AuthContextValue } from './useAuth';

function loadStoredMockSession(): AuthSession | null {
  if (!IS_MOCK_DATA_MODE) return null;
  try {
    const raw = getStoredSessionRaw();
    return raw ? (JSON.parse(raw) as AuthSession) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() => loadStoredMockSession());
  const [authInitializing, setAuthInitializing] = useState<boolean>(
    () => !IS_MOCK_DATA_MODE && isFirebaseConfigured()
  );

  const persistMockSession = useCallback((next: AuthSession | null, rememberMe = true) => {
    setSession(next);
    localStorage.removeItem(SESSION_STORAGE_KEY);
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    if (next && IS_MOCK_DATA_MODE) {
      const serialized = JSON.stringify(next);
      if (rememberMe) {
        localStorage.setItem(SESSION_STORAGE_KEY, serialized);
      } else {
        sessionStorage.setItem(SESSION_STORAGE_KEY, serialized);
      }
    }
  }, []);

  useEffect(() => {
    if (IS_MOCK_DATA_MODE || !isFirebaseConfigured()) {
      return;
    }

    let active = true;
    ensureEmulatorsInitialized();
    const auth = getFirebaseAuth();

    void completeGoogleRedirectIfPending().then((redirectError) => {
      if (active && redirectError) {
        notify.error('Google sign-in failed', redirectError);
      }
    });

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (!fbUser) {
          if (active) setSession(null);
        } else {
          const resolved = await resolveCurrentFirebaseUser();
          if (!active) return;
          if (resolved?.user.status === 'inactive') {
            await authService.logout();
            setSession(null);
          } else {
            setSession(resolved);
          }
        }
      } catch {
        if (active) setSession(null);
      } finally {
        if (active) setAuthInitializing(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const login = useCallback(
    async (email: string, password: string, rememberMe: boolean): Promise<AuthSession> => {
      const result = await authService.login({ email, password, rememberMe });
      if (IS_MOCK_DATA_MODE) {
        persistMockSession(result.data, rememberMe);
      } else {
        setSession(result.data);
      }
      return result.data;
    },
    [persistMockSession]
  );

  const demoLogin = useCallback(
    async (role: UserRole, specificUserId?: string): Promise<AuthSession> => {
      const result = await authService.demoLogin(role, specificUserId);
      persistMockSession(result.data, true);
      return result.data;
    },
    [persistMockSession]
  );

  const loginWithGoogle = useCallback(
    async (rememberMe: boolean, roleHint?: UserRole): Promise<AuthSession> => {
      const result = await authService.loginWithGoogle(rememberMe, roleHint);
      if (IS_MOCK_DATA_MODE) {
        persistMockSession(result.data, rememberMe);
      } else {
        setSession(result.data);
      }
      return result.data;
    },
    [persistMockSession]
  );

  const logout = useCallback(async () => {
    await authService.logout();
    persistMockSession(null);
  }, [persistMockSession]);

  const sendPasswordReset = useCallback(async (email: string) => {
    await authService.sendPasswordReset(email);
  }, []);

  const updateCurrentUser = useCallback(
    (updated: User) => {
      if (!session) return;
      const next: AuthSession = { ...session, user: updated };
      if (IS_MOCK_DATA_MODE) {
        const inLocal = Boolean(localStorage.getItem(SESSION_STORAGE_KEY));
        persistMockSession(next, inLocal);
      } else {
        setSession(next);
      }
    },
    [persistMockSession, session]
  );

  const updatePreferences = useCallback(
    async (prefs: UserPreferences) => {
      if (!session) return;
      await authService.updatePreferences(session.user.id, prefs);
      updateCurrentUser({ ...session.user, preferences: prefs });
    },
    [session, updateCurrentUser]
  );

  const getDashboardHome = useCallback(
    (role?: UserRole) => {
      const targetRole = role ?? session?.user.role;
      if (targetRole === 'admin') return '/admin/dashboard';
      if (targetRole === 'trainer') return '/trainer/dashboard';
      if (targetRole === 'trainee') return '/trainee/dashboard';
      if (targetRole === 'nutrition_professional') return '/nutrition-plans';
      return '/login';
    },
    [session]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      isAuthenticated: Boolean(session),
      isDemoMode: Boolean(session?.isDemoMode),
      authInitializing,
      login,
      loginWithGoogle,
      demoLogin,
      logout,
      sendPasswordReset,
      updateCurrentUser,
      updatePreferences,
      getDashboardHome,
    }),
    [
      session,
      authInitializing,
      login,
      loginWithGoogle,
      demoLogin,
      logout,
      sendPasswordReset,
      updateCurrentUser,
      updatePreferences,
      getDashboardHome,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
