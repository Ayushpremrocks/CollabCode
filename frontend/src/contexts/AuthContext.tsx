import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setTokenGetter, type TokenGetter } from '../services/api';
import {
  authService,
  clearStoredToken,
  getStoredToken,
  type AuthUserResponse,
  type LoginPayload,
  type RegisterPayload,
} from '../services/authService';

export interface AppUser {
  /** Local database id. */
  userId: number;
  /** The backend's username for this user — matches chat, presence, and ownership. */
  username: string;
  /** Human-friendly name for display. */
  displayName: string;
  email: string;
  imageUrl: string;
}

interface AuthContextType {
  user: AppUser | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (payload: LoginPayload) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => Promise<void>;
  getToken: TokenGetter;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function toAppUser(u: AuthUserResponse): AppUser {
  return {
    userId: u.id,
    username: u.username,
    displayName: u.username,
    email: u.email,
    imageUrl: '',
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState<boolean>(() => getStoredToken() !== null);

  const getToken = useCallback<TokenGetter>(async () => getStoredToken(), []);

  useEffect(() => {
    setTokenGetter(getToken);
    return () => setTokenGetter(null);
  }, [getToken]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      return;
    }
    let cancelled = false;
    authService
      .me()
      .then((me) => {
        if (!cancelled) setUser(toAppUser(me));
      })
      .catch(() => {
        if (!cancelled) {
          clearStoredToken();
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const login = useCallback(async (payload: LoginPayload) => {
    const res = await authService.login(payload);
    setUser(toAppUser(res.user));
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const res = await authService.register(payload);
    setUser(toAppUser(res.user));
  }, []);

  const logout = useCallback(async () => {
    clearStoredToken();
    setUser(null);
  }, []);

  const value = useMemo<AuthContextType>(() => ({
    user,
    isAuthenticated: user !== null,
    loading,
    login,
    register,
    logout,
    getToken,
  }), [user, loading, login, register, logout, getToken]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
