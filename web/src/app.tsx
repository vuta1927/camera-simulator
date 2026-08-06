import type { ReactElement } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { AppShell } from '@/components/layout/app-shell';
import { SseProvider } from '@/hooks/use-sse-stream-state';
import { DashboardPage } from '@/routes/dashboard-page';
import { LibraryPage } from '@/routes/library-page';
import { StreamDetailPage } from '@/routes/stream-detail-page';

// SSE patches this cache live; REST queries only seed and mutate (phase-04 key insight).
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 5000, retry: 1, refetchOnWindowFocus: false },
  },
});

export function App(): ReactElement {
  return (
    <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <SseProvider>
        <TooltipProvider delayDuration={200}>
          <BrowserRouter>
            <Routes>
              <Route element={<AppShell />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/library" element={<LibraryPage />} />
                <Route path="/streams/:id" element={<StreamDetailPage />} />
              </Route>
            </Routes>
          </BrowserRouter>
          <Toaster />
        </TooltipProvider>
      </SseProvider>
    </QueryClientProvider>
    </ThemeProvider>
  );
}
