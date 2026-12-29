import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  api,
  UNAUTHORIZED_EVENT,
  clearStoredAuth,
  errorMessage,
  getStoredToken,
  getStoredUser,
  storeAuth,
  storeUser,
} from '../lib/api';
import type { User } from '../lib/types';

type AuthStatus = 'checking' | 'authenticated' | 'guest';

interface AuthContextValue {
  user: User | null;
  status: AuthStatus;
  sessionExpired: boolean;
  /** True setelah pengguna keluar sengaja, agar guard tidak menyimpan rute asal sebagai tujuan login. */
  justLoggedOut: boolean;
  clearJustLoggedOut: () => void;
  login: (email: string, password: string) => Promise<User>;
  register: (fullName: string, email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  /** Perbarui data pengguna yang sedang masuk (mis. setelah Admin mengubah namanya sendiri). */
  syncUser: (user: User) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => (getStoredToken() ? getStoredUser() : null));
  const [status, setStatus] = useState<AuthStatus>(() => (getStoredToken() ? 'checking' : 'guest'));
  const [sessionExpired, setSessionExpired] = useState(false);
  const [justLoggedOut, setJustLoggedOut] = useState(false);
  const bootstrapping = useRef(true);

  // Validasi token tersimpan sekali saat aplikasi dimuat.
  useEffect(() => {
    let cancelled = false;
    const token = getStoredToken();
    if (!token) {
      bootstrapping.current = false;
      setStatus('guest');
      return;
    }
    api
      .me()
      .then((response) => {
        if (cancelled) return;
        setUser(response.user);
        storeUser(response.user);
        setStatus('authenticated');
      })
      .catch(() => {
        if (cancelled) return;
        clearStoredAuth();
        setUser(null);
        setSessionExpired(false);
        setStatus('guest');
      })
      .finally(() => {
        bootstrapping.current = false;
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sesi kedaluwarsa / token tidak valid saat memakai aplikasi.
  useEffect(() => {
    const handleUnauthorized = () => {
      if (bootstrapping.current) return;
      clearStoredAuth();
      setUser(null);
      setStatus('guest');
      setJustLoggedOut(false);
      setSessionExpired((expired) => expired || true);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<User> => {
    try {
      const response = await api.login(email, password);
      storeAuth(response.access_token, response.user);
      setUser(response.user);
      setSessionExpired(false);
      setJustLoggedOut(false);
      setStatus('authenticated');
      return response.user;
    } catch (error) {
      throw new Error(errorMessage(error, 'Gagal masuk. Silakan coba lagi.'), { cause: error });
    }
  }, []);

  const register = useCallback(async (fullName: string, email: string, password: string): Promise<User> => {
    try {
      const response = await api.register({ full_name: fullName, email, password });
      storeAuth(response.access_token, response.user);
      setUser(response.user);
      setSessionExpired(false);
      setJustLoggedOut(false);
      setStatus('authenticated');
      return response.user;
    } catch (error) {
      throw new Error(errorMessage(error, 'Gagal membuat akun. Silakan coba lagi.'), { cause: error });
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Token bersifat stateless; keluar tetap dilanjutkan meski panggilan gagal.
    }
    clearStoredAuth();
    setUser(null);
    setSessionExpired(false);
    setJustLoggedOut(true);
    setStatus('guest');
  }, []);

  const clearJustLoggedOut = useCallback(() => setJustLoggedOut(false), []);

  const syncUser = useCallback((next: User) => {
    storeUser(next);
    setUser(next);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, sessionExpired, justLoggedOut, clearJustLoggedOut, login, register, logout, syncUser }),
    [user, status, sessionExpired, justLoggedOut, clearJustLoggedOut, login, register, logout, syncUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
