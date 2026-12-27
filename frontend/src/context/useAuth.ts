import { createContext, useContext } from 'react';
import type { AuthSession, User, UserPreferences, UserRole } from '../types';

export interface AuthContextValue {
  session: AuthSession | null;
  user: User | null;
  isAuthenticated: boolean;
  isDemoMode: boolean;
  authInitializing: boolean;
  login: (
    email: string,
    password: string,
    rememberMe: boolean,
    expectedRole?: UserRole
  ) => Promise<AuthSession>;
  loginWithGoogle: (
    rememberMe: boolean,
    roleHint?: UserRole,
    expectedRole?: UserRole
  ) => Promise<AuthSession>;
  demoLogin: (role: UserRole, specificUserId?: string) => Promise<AuthSession>;
  logout: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  updateCurrentUser: (updated: User) => void;
  updatePreferences: (prefs: UserPreferences) => Promise<void>;
  getDashboardHome: (role?: UserRole) => string;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
