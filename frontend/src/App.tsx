import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { DashboardLayout } from './components/layout/DashboardLayout'
import { AuthPage } from './pages/auth/AuthPage'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { DocumentEditorPage } from './pages/editor/DocumentEditorPage'
import { ConflictResolutionCenterPage } from './pages/editor/ConflictResolutionCenterPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { ActivityPage, NotificationsPage, NotificationSettingsPage } from './pages/Day9Pages'
import { DocumentsPage, WorkspaceManagementPage } from './pages/WorkspacePages'
import { ReviewPage } from './pages/ReviewPage'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route path="/forgot-password" element={<AuthPage mode="forgot" />} />
          <Route element={<DashboardLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/workspace/documents" element={<DocumentsPage />} />
            <Route path="/workspace/new-document" element={<DocumentEditorPage />} />
            <Route path="/workspace/documents/:documentId" element={<DocumentEditorPage />} />
            <Route path="/workspace/documents/:documentId/conflicts" element={<ConflictResolutionCenterPage />} />
            <Route path="/workspace/team" element={<WorkspaceManagementPage />} />
            <Route path="/workspace/settings" element={<WorkspaceManagementPage />} />
            <Route path="/workspace/comments" element={<ReviewPage />} />
            <Route path="/workspace/notifications" element={<NotificationsPage />} />
            <Route path="/workspace/settings/notifications" element={<NotificationSettingsPage />} />
            <Route path="/workspace/activity" element={<ActivityPage />} />
            <Route path="/workspace/audit" element={<ActivityPage audit />} />
            <Route path="*" element={<PlaceholderPage notFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
