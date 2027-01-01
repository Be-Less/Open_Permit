import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router';
import { get, post, setSessionExpiredHandler, tokenStore } from '../api/client';
import type { Membership, Profile, Role } from '../api/types';

interface AuthState {
  user: Profile | null;
  loading: boolean;
  /** Roles from the user's active memberships. */
  roles: Role[];
  has: (role: Role) => boolean;
  activeMemberships: Membership[];
  signIn: (email: string, password: string) => Promise<void>;
  signOut: (message?: string) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(Boolean(tokenStore.get()));
  const navigate = useNavigate();

  const signOut = useCallback(
    (message?: string) => {
      tokenStore.clear();
      setUser(null);
      navigate('/login', { state: message ? { message } : undefined });
    },
    [navigate],
  );

  useEffect(() => {
    setSessionExpiredHandler(() =>
      signOut('Your session has ended. Please sign in again.'),
    );
  }, [signOut]);

  // Restore the session after a page refresh.
  useEffect(() => {
    if (!tokenStore.get()) return;
    get<Profile>('/auth/profile')
      .then(setUser)
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    const { accessToken } = await post<{ accessToken: string }>('/auth/login', {
      email,
      password,
    });
    tokenStore.set(accessToken);
    setUser(await get<Profile>('/auth/profile'));
  }, []);

  const value = useMemo<AuthState>(() => {
    const activeMemberships = (user?.memberships ?? []).filter((m) => m.status === 'ACTIVE');
    const roles = [...new Set(activeMemberships.map((m) => m.role))];
    return {
      user,
      loading,
      roles,
      has: (role) => roles.includes(role),
      activeMemberships,
      signIn,
      signOut,
    };
  }, [user, loading, signIn, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>');
  return context;
}
