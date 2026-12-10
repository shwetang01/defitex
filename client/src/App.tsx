import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ToastProvider } from '@/components/ui/toast';
import { AppLayout } from '@/components/layout/AppLayout';
import { LoginPage } from '@/pages/LoginPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { JobsPage } from '@/pages/JobsPage';
import { CandidatesPage } from '@/pages/CandidatesPage';
import { PipelinePage } from '@/pages/PipelinePage';
import { AuditHistoryPage } from '@/pages/AuditHistoryPage';
import { ComingSoonPage } from '@/pages/ComingSoonPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading workspace...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                element={
                  <ProtectedRoute>
                    <AppLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/" element={<DashboardPage />} />
                <Route path="/jobs" element={<JobsPage />} />
                <Route path="/candidates" element={<CandidatesPage />} />
                <Route path="/pipeline" element={<PipelinePage />} />
                <Route
                  path="/import"
                  element={
                    <ComingSoonPage
                      title="CSV Import"
                      description="Upload, clean, validate, and preview messy candidate spreadsheets."
                      phase="Scheduled for Phase 4"
                    />
                  }
                />
                <Route
                  path="/knowledge-base"
                  element={
                    <ComingSoonPage
                      title="Knowledge Base"
                      description="Upload recruitment policy documents for grounded RAG search."
                      phase="Scheduled for Phase 5"
                    />
                  }
                />
                <Route
                  path="/assistant"
                  element={
                    <ComingSoonPage
                      title="AI Assistant"
                      description="Ask grounded questions and approve safe candidate updates."
                      phase="Scheduled for Phases 6–7"
                    />
                  }
                />
                <Route path="/audit" element={<AuditHistoryPage />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}

export default App;
