import {
  Activity,
  ArrowRight,
  Bell,
  Building2,
  Clock3,
  FileText,
  LockKeyhole,
  MessageSquareText,
  Plus,
  Settings2,
  ShieldCheck,
  Users,
  UserPlus,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import type { DashboardOutletContext } from '../../components/layout/DashboardLayout'
import { activityApi, documentApi } from '../../lib/api'

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function activityTone(action: string): 'blue' | 'green' | 'purple' | 'amber' {
  if (action.includes('COMMENT')) return 'purple'
  if (action.includes('MEMBER')) return 'amber'
  if (action.includes('UPDATED') || action.includes('REVISION')) return 'green'
  return 'blue'
}

export function DashboardPage() {
  const { user, currentWorkspace } = useOutletContext<DashboardOutletContext>()
  const workspaceId = currentWorkspace?.id
  const documentsQuery = useQuery({
    queryKey: ['workspace-documents', workspaceId],
    queryFn: () => documentApi.list(workspaceId!),
    enabled: Boolean(workspaceId),
  })
  const activityQuery = useQuery({
    queryKey: ['workspace-activities', workspaceId, 'dashboard'],
    queryFn: () => activityApi.workspace(workspaceId!, { page: 1, limit: 6 }),
    enabled: Boolean(workspaceId),
  })

  const documents = documentsQuery.data?.documents ?? []
  const activities = activityQuery.data?.activities ?? []
  const workspaceViews = [
    { title: 'Documents', description: 'Browse workspace documents', to: '/workspace/documents', icon: <FileText /> },
    { title: 'Team workspace', description: 'Manage members and roles', to: '/workspace/team', icon: <Users /> },
    { title: 'Comments & suggestions', description: 'Review document feedback', to: '/workspace/comments', icon: <MessageSquareText /> },
    { title: 'Activity timeline', description: 'See recent workspace updates', to: '/workspace/activity', icon: <Activity /> },
    { title: 'Audit logs', description: 'Review workspace audit events', to: '/workspace/audit', icon: <ShieldCheck /> },
    { title: 'Notifications', description: 'View your recent updates', to: '/workspace/notifications', icon: <Bell /> },
    { title: 'Notification settings', description: 'Choose which updates to receive', to: '/workspace/settings/notifications', icon: <Settings2 /> },
    { title: 'Workspace settings', description: 'Manage workspace details', to: '/workspace/settings', icon: <Settings2 /> },
  ]

  return (
    <div className="dashboard-page">
      <section className="welcome-row">
        <div>
          <p className="welcome-eyebrow">{currentWorkspace ? 'WORKSPACE OVERVIEW' : 'GET STARTED'}</p>
          <h1>Welcome, {user.fullName.split(/\s+/)[0]}</h1>
          <p className="welcome-subtitle">{currentWorkspace?.workspaceName ?? 'Create or select a workspace to get started.'}</p>
        </div>
        {currentWorkspace && (
          <Link className="button button-primary create-button" to="/workspace/new-document">
            <Plus size={18} /> New document
          </Link>
        )}
      </section>

      {!currentWorkspace ? (
        <section className="day9-empty">
          <Users size={24} />
          <h2>No workspace selected</h2>
          <p>Create a workspace from the sidebar to start collaborating.</p>
        </section>
      ) : (
        <>
          <section className="company-workspace-banner" aria-label="Company workspace">
            <div className="company-banner-main">
              <span className="company-banner-icon"><Building2 size={22} /></span>
              <div className="company-banner-copy">
                <span className="company-banner-eyebrow">{currentWorkspace.workspaceType === 'PERSONAL' ? 'Personal Workspace' : 'Company Workspace'}</span>
                <h2>{currentWorkspace.companyName || currentWorkspace.workspaceName}</h2>
                <p>{currentWorkspace.description || 'A shared space for documents and team collaboration.'}</p>
                <div className="company-banner-details">
                  <span><strong>Workspace</strong> {currentWorkspace.workspaceName}</span>
                  {currentWorkspace.industry && <span>{currentWorkspace.industry}</span>}
                  <span>{currentWorkspace.workspaceType === 'PERSONAL' ? 'Personal' : 'Company / Team'}</span>
                  <span><LockKeyhole size={13} /> {currentWorkspace.visibility === 'PRIVATE' ? 'Private' : currentWorkspace.visibility}</span>
                </div>
              </div>
            </div>
            <Link className="button company-invite-button" to="/workspace/team">
              <UserPlus size={16} /> Invite Members
            </Link>
          </section>

          <section className="metrics-grid" aria-label="Workspace summary">
            <MetricCard tone="blue" title="Documents" value={documentsQuery.isSuccess ? String(documents.length) : '—'} icon={<FileText />} />
            <MetricCard tone="green" title="Workspace members" value={String(currentWorkspace.members.length)} icon={<Users />} />
            <MetricCard tone="purple" title="Recent activity" value={activityQuery.isSuccess ? String(activityQuery.data.pagination.total) : '—'} icon={<Clock3 />} />
          </section>

          <div className="dashboard-grid">
            <section className="panel recent-panel">
              <div className="panel-heading">
                <div><h2>Recent documents</h2><p>Documents in {currentWorkspace.workspaceName}</p></div>
                <Link className="subtle-link" to="/workspace/documents">View all <ArrowRight size={15} /></Link>
              </div>
              {documentsQuery.isPending && <div className="day9-state">Loading documents…</div>}
              {documentsQuery.isError && (
                <div className="day9-state day9-error" role="alert">
                  <p>{documentsQuery.error.message}</p>
                  <button type="button" onClick={() => void documentsQuery.refetch()}>Try again</button>
                </div>
              )}
              {documentsQuery.isSuccess && documents.length === 0 && (
                <div className="day9-empty">
                  <FileText size={22} />
                  <h2>No documents yet</h2>
                  <p>Create a document to start working with your team.</p>
                </div>
              )}
              {documents.length > 0 && (
                <div className="document-table-wrap">
                  <table className="document-table">
                    <thead><tr><th>NAME</th><th>LAST UPDATED</th></tr></thead>
                    <tbody>
                      {documents.slice(0, 6).map((document) => (
                        <tr key={document.id}>
                          <td>
                            <Link className="document-name" to={`/workspace/documents/${document.id}`}>
                              <span className="document-file-icon file-blue"><FileText size={17} /></span>
                              <span><strong>{document.title}</strong><small>Revision {document.revision}</small></span>
                            </Link>
                          </td>
                          <td className="edited-cell">{formatDate(document.updatedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel activity-panel">
              <div className="panel-heading"><div><h2>Recent activity</h2><p>Updates in this workspace</p></div></div>
              {activityQuery.isPending && <div className="day9-state">Loading activity…</div>}
              {activityQuery.isError && (
                <div className="day9-state day9-error" role="alert">
                  <p>{activityQuery.error.message}</p>
                  <button type="button" onClick={() => void activityQuery.refetch()}>Try again</button>
                </div>
              )}
              {activityQuery.isSuccess && activities.length === 0 && (
                <div className="day9-empty"><Clock3 size={22} /><h2>No activity yet</h2></div>
              )}
              {activities.length > 0 && (
                <div className="activity-list">
                  {activities.map((activity) => (
                    <div className="activity-item" key={activity.id}>
                      <span className={`activity-marker activity-marker-${activityTone(activity.action)}`}><Clock3 size={14} /></span>
                      <div className="activity-copy">
                        <p><strong>{activity.action.replaceAll('_', ' ').toLowerCase()}</strong></p>
                        <span>{formatDate(activity.createdAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="quick-access-section" aria-label="Workspace views">
            <div className="section-title-row">
              <div><h2>Quick access</h2><p>Jump to any workspace view</p></div>
            </div>
            <div className="quick-access-grid">
              {workspaceViews.map((view) => (
                <OverviewViewCard
                  key={view.to}
                  title={view.title}
                  description={view.description}
                  to={view.to}
                  icon={view.icon}
                />
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function MetricCard({
  title,
  value,
  icon,
  tone,
}: {
  title: string
  value: string
  icon: ReactNode
  tone: 'blue' | 'green' | 'purple'
}) {
  return (
    <article className={`metric-card metric-card-${tone}`}>
      <div className="metric-top"><span>{title}</span><span className="metric-icon">{icon}</span></div>
      <div className="metric-value">{value}</div>
    </article>
  )
}

function OverviewViewCard({
  title,
  description,
  to,
  icon,
}: {
  title: string
  description: string
  to: string
  icon: ReactNode
}) {
  return (
    <Link to={to} className="quick-folder-card">
      <div className="quick-folder-top">
        <span className="folder-icon folder-blue">{icon}</span>
        <ArrowRight size={16} className="folder-more" />
      </div>
      <strong>{title}</strong>
      <small>{description}</small>
    </Link>
  )
}
