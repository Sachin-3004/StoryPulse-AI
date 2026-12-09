import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { AppShell } from './components/layout/AppShell.tsx';
import {
  ForgotPasswordPage,
  LoginPage,
  OnboardingPage,
  RegisterPage,
  ResetPasswordPage,
} from './pages/AuthPages.tsx';
import { OverviewPage } from './pages/OverviewPage.tsx';
import { SeriesPage } from './pages/SeriesPage.tsx';
import { SeriesDetailPage } from './pages/SeriesDetailPage.tsx';
import { EpisodeDetailPage } from './pages/EpisodeDetailPage.tsx';
import { EpisodeAnalyticsPage } from './pages/EpisodeAnalyticsPage.tsx';
import { RetentionIntelligencePage } from './pages/RetentionIntelligencePage.tsx';
import { StoryAiPage } from './pages/StoryAiPage.tsx';
import { ExperimentLabPage } from './pages/ExperimentLabPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import {
  IntegrationsPage,
  SettingsPage,
  TeamPage,
} from './pages/TeamIntegrationsSettingsPages.tsx';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 20_000,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, workspaces, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B1020] flex items-center justify-center text-sm text-[#94A3B8]">
        Loading StoryPulse AI...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (workspaces.length === 0) {
    return <Navigate to="/onboarding" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function OnboardingGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#0B1020] flex items-center justify-center text-sm text-[#94A3B8]">
        Loading StoryPulse AI...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Auth Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route
              path="/onboarding"
              element={
                <OnboardingGuard>
                  <OnboardingPage />
                </OnboardingGuard>
              }
            />

            {/* Protected SaaS Application Routes */}
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <OverviewPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/series"
              element={
                <ProtectedRoute>
                  <SeriesPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/series/:id"
              element={
                <ProtectedRoute>
                  <SeriesDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/episodes/:id"
              element={
                <ProtectedRoute>
                  <EpisodeDetailPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/analytics"
              element={
                <ProtectedRoute>
                  <EpisodeAnalyticsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/intelligence"
              element={
                <ProtectedRoute>
                  <RetentionIntelligencePage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/story-ai"
              element={
                <ProtectedRoute>
                  <StoryAiPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/experiments"
              element={
                <ProtectedRoute>
                  <ExperimentLabPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/reports"
              element={
                <ProtectedRoute>
                  <ReportsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/team"
              element={
                <ProtectedRoute>
                  <TeamPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/integrations"
              element={
                <ProtectedRoute>
                  <IntegrationsPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settings"
              element={
                <ProtectedRoute>
                  <SettingsPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            style: {
              background: '#151E33',
              border: '1px solid rgba(255,255,255,0.12)',
              color: '#F8FAFC',
            },
          }}
        />
      </AuthProvider>
    </QueryClientProvider>
  );
}
