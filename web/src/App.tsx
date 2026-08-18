import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Layout } from './components/layout/Layout'
import { AppsPage } from './pages/AppsPage'
import { AppDetailPage } from './pages/AppDetailPage'
import { LiveFeedPage } from './pages/LiveFeedPage'
import { TemplatesPage } from './pages/TemplatesPage'
import { InsightsPage } from './pages/InsightsPage'
import { DevicesPage } from './pages/DevicesPage'
import { SessionDetailPage } from './pages/SessionDetailPage'
import { ActivityLogPage } from './pages/ActivityLogPage'
import { FunnelsPage } from './pages/FunnelsPage'
import { FunnelHistoryPage } from './pages/FunnelHistoryPage'
import { FunnelDeviceHistoryPage } from './pages/FunnelDeviceHistoryPage'
import { ScreensPage } from './pages/ScreensPage'
import { DeeplinkPagesPage } from './pages/DeeplinkPagesPage'
import { IntegrationsPage } from './pages/IntegrationsPage'
import { GclQueryHistoryPage } from './pages/GclQueryHistoryPage'

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Layout />}>
            <Route index element={<Navigate to="/apps" replace />} />
            <Route path="apps" element={<AppsPage />} />
            <Route path="apps/:id" element={<AppDetailPage />} />
            <Route path="apps/:id/templates" element={<TemplatesPage />} />
            <Route path="apps/:id/insights" element={<InsightsPage />} />
            <Route path="apps/:id/devices" element={<DevicesPage />} />
            <Route path="apps/:id/sessions/:sessionId" element={<SessionDetailPage />} />
            <Route path="apps/:id/activity" element={<ActivityLogPage />} />
            <Route path="apps/:id/funnels" element={<FunnelsPage />} />
            <Route path="apps/:id/funnels/:funnelId/history" element={<FunnelHistoryPage />} />
            <Route path="apps/:id/funnels/:funnelId/history/:deviceId" element={<FunnelDeviceHistoryPage />} />
            <Route path="apps/:id/screens" element={<ScreensPage />} />
            <Route path="apps/:id/deeplinks" element={<DeeplinkPagesPage />} />
            <Route path="apps/:id/integrations" element={<IntegrationsPage />} />
            <Route path="apps/:id/gcl-queries/:queryId/history" element={<GclQueryHistoryPage />} />
            <Route path="live" element={<LiveFeedPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
