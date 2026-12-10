import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { apiRequest } from './lib/api';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

interface HealthStatus {
  status: string;
  service: string;
  database: string;
  uptimeSeconds: number;
  timestamp: string;
}

function StatusShell() {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['health'],
    queryFn: () => apiRequest<HealthStatus>('/api/health'),
  });

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-lg border bg-card p-6 shadow-sm space-y-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">RecruitFlow AI</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Phase 1 foundation ready — full-stack workspace & API health check.
          </p>
        </div>
        <div className="rounded-md border bg-muted/40 p-4 text-sm">
          {isLoading && <p className="text-muted-foreground">Checking API health...</p>}
          {isError && (
            <p className="text-destructive">
              API unreachable: {error instanceof Error ? error.message : 'Unknown error'}
            </p>
          )}
          {data && (
            <div className="space-y-1">
              <p>
                <span className="font-medium">Service:</span> {data.service}
              </p>
              <p>
                <span className="font-medium">Status:</span> {data.status}
              </p>
              <p>
                <span className="font-medium">Database:</span> {data.database}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="*" element={<StatusShell />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
