import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import {
  apiRequest,
  setActiveWorkspaceId,
  setAuthToken,
} from '../lib/api.ts';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  avatarUrl: string | null;
  onboardingCompleted: boolean;
}

export interface WorkspaceSummary {
  id: number;
  name: string;
  slug: string;
  studioType: string;
  country: string;
  primaryLanguage: string;
  isDemo: boolean;
  retentionStrongThreshold: number;
  retentionWeakThreshold: number;
  role: 'Owner' | 'Admin' | 'Analyst' | 'Writer' | 'Viewer';
}

interface AuthContextValue {
  user: AuthUser | null;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary | null;
  loading: boolean;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  loginWithGoogle: () => Promise<void>;
  enterDemoStudio: () => Promise<void>;
  switchWorkspace: (workspaceId: number) => void;
  refreshAccount: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceIdState, setActiveWorkspaceIdState] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [usingLocalSession, setUsingLocalSession] = useState(false);

  const applyWorkspaceSelection = useCallback(
    (list: WorkspaceSummary[], preferredId?: number | null) => {
      setWorkspaces(list);
      const nextId =
        preferredId && list.some((w) => w.id === preferredId)
          ? preferredId
          : list[0]?.id ?? null;
      setActiveWorkspaceIdState(nextId);
      setActiveWorkspaceId(nextId);
    },
    []
  );

  // Sync Firebase Auth state if signed in via Google
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (usingLocalSession) {
        setLoading(false);
        return;
      }
      if (fbUser) {
        try {
          const idToken = await fbUser.getIdToken();
          setAuthToken(idToken);
          const data = await apiRequest<{ user: AuthUser; workspaces: WorkspaceSummary[] }>(
            '/api/auth/me',
            { tokenOverride: idToken }
          );
          setUser(data.user);
          applyWorkspaceSelection(data.workspaces, activeWorkspaceIdState);
        } catch {
          setAuthToken(null);
          setUser(null);
        }
      }
      setLoading(false);
    });
    return () => unsub();
  }, [usingLocalSession, applyWorkspaceSelection, activeWorkspaceIdState]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const data = await apiRequest<{
        token: string;
        user: AuthUser;
        workspaces: WorkspaceSummary[];
      }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      setUsingLocalSession(true);
      setAuthToken(data.token);
      setUser(data.user);
      applyWorkspaceSelection(data.workspaces);
    },
    [applyWorkspaceSelection]
  );

  const registerWithEmail = useCallback(
    async (name: string, email: string, password: string) => {
      const data = await apiRequest<{
        token: string;
        user: AuthUser;
        workspaces: WorkspaceSummary[];
      }>('/api/auth/register', {
        method: 'POST',
        body: { name, email, password },
      });
      setUsingLocalSession(true);
      setAuthToken(data.token);
      setUser(data.user);
      applyWorkspaceSelection(data.workspaces);
    },
    [applyWorkspaceSelection]
  );

  const loginWithGoogle = useCallback(async () => {
    const result = await signInWithPopup(auth, googleAuthProvider);
    const idToken = await result.user.getIdToken();
    setUsingLocalSession(false);
    setAuthToken(idToken);
    const data = await apiRequest<{ user: AuthUser; workspaces: WorkspaceSummary[] }>(
      '/api/auth/me',
      { tokenOverride: idToken }
    );
    setUser(data.user);
    applyWorkspaceSelection(data.workspaces);
  }, [applyWorkspaceSelection]);

  const enterDemoStudio = useCallback(async () => {
    const data = await apiRequest<{
      token: string;
      user: AuthUser;
      workspaces: WorkspaceSummary[];
      activeWorkspaceId: number;
    }>('/api/auth/demo', { method: 'POST' });
    setUsingLocalSession(true);
    setAuthToken(data.token);
    setUser(data.user);
    applyWorkspaceSelection(data.workspaces, data.activeWorkspaceId);
  }, [applyWorkspaceSelection]);

  const switchWorkspace = useCallback((workspaceId: number) => {
    setActiveWorkspaceIdState(workspaceId);
    setActiveWorkspaceId(workspaceId);
  }, []);

  const refreshAccount = useCallback(async () => {
    const data = await apiRequest<{ user: AuthUser; workspaces: WorkspaceSummary[] }>('/api/auth/me');
    setUser(data.user);
    applyWorkspaceSelection(data.workspaces, activeWorkspaceIdState);
  }, [applyWorkspaceSelection, activeWorkspaceIdState]);

  const logout = useCallback(async () => {
    setUsingLocalSession(false);
    setAuthToken(null);
    setActiveWorkspaceId(null);
    setUser(null);
    setWorkspaces([]);
    setActiveWorkspaceIdState(null);
    try {
      await signOut(auth);
    } catch {
      // ignore firebase signout error if local session
    }
  }, []);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceIdState) ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        workspaces,
        activeWorkspace,
        loading,
        loginWithEmail,
        registerWithEmail,
        loginWithGoogle,
        enterDemoStudio,
        switchWorkspace,
        refreshAccount,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
