import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Clock3,
  FilePlus2,
  FileText,
  FolderClosed,
  MoreHorizontal,
  Plus,
  Users,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useOutletContext } from 'react-router-dom'
import type { DashboardOutletContext } from '../../components/layout/DashboardLayout'

const sampleDocuments = [
  { title: 'Product roadmap — 2026', folder: 'Product', edited: 'Today, 10:42 AM', initials: 'JD', color: 'blue', collaborators: 4 },
  { title: 'Q4 planning notes', folder: 'Planning', edited: 'Yesterday, 4:18 PM', initials: 'ML', color: 'purple', collaborators: 3 },
  { title: 'Customer research synthesis', folder: 'Research', edited: 'Dec 10, 2026', initials: 'AR', color: 'orange', collaborators: 2 },
]

export function DashboardPage() {
  const { user, currentWorkspace } = useOutletContext<DashboardOutletContext>()

  return (
    <div className="dashboard-page">
      <div className="preview-banner">
        <span className="preview-banner-dot" />
        <span><strong>Sample dashboard</strong> · Document counts, activity, and folders below are illustrative and are not stored data.</span>
      </div>

      <section className="welcome-row">
        <div>
          <p className="welcome-eyebrow">{currentWorkspace ? 'CURRENT WORKSPACE' : 'WORKSPACE SETUP'}</p>
          <h1>Welcome, {user.fullName.split(/\s+/)[0]} <span aria-hidden="true">✦</span></h1>
          <p className="welcome-subtitle">{currentWorkspace?.workspaceName ?? 'Create or select a workspace to get started.'}</p>
        </div>
        <Link className="button button-primary create-button" to="/workspace/new-document">
          <Plus size={18} /> New document
        </Link>
      </section>

      {!currentWorkspace && (
        <div className="workspace-empty-notice" role="status">
          <strong>No workspace selected</strong>
          <span>Use the workspace switcher in the sidebar to create or choose a workspace.</span>
        </div>
      )}

      <section className="metrics-grid" aria-label="Workspace summary">
        <MetricCard title="Total documents" value="12" detail="Across 4 folders" icon={<FileText />} trend="Sample preview" trendUp />
        <MetricCard title="Shared with you" value="04" detail="From 3 collaborators" icon={<Users />} trend="Preview only" />
        <MetricCard title="Recently updated" value="03" detail="In the last 7 days" icon={<Clock3 />} trend="Sample preview" trendUp />
      </section>

      <div className="dashboard-grid">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div>
              <h2>Recent documents</h2>
              <p>Pick up where you left off</p>
            </div>
            <Link className="subtle-link" to="/workspace/documents">View all <ArrowRight size={15} /></Link>
          </div>
          <div className="document-table-wrap">
            <table className="document-table">
              <thead>
                <tr><th>NAME</th><th>LAST EDITED</th><th>COLLABORATORS</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {sampleDocuments.map((document) => (
                  <tr key={document.title}>
                    <td>
                      <div className="document-name">
                        <span className={`document-file-icon file-${document.color}`}><FileText size={17} /></span>
                        <span><strong>{document.title}</strong><small><FolderClosed size={12} /> {document.folder}</small></span>
                      </div>
                    </td>
                    <td className="edited-cell">{document.edited}</td>
                    <td>
                      <div className="collaborator-cell">
                        <span className={`mini-avatar avatar-${document.color}`}>{document.initials}</span>
                        <span>+{document.collaborators - 1}</span>
                      </div>
                    </td>
                    <td><button className="table-action" type="button" aria-label={`More options for ${document.title}`} title="Actions are planned"><MoreHorizontal size={17} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="sample-note">Sample content for interface preview</div>
        </section>

        <section className="panel activity-panel">
          <div className="panel-heading">
            <div><h2>Recent activity</h2><p>What’s happening in your space</p></div>
            <span className="panel-more"><MoreHorizontal size={18} /></span>
          </div>
          <div className="activity-list">
            <ActivityItem initials="JD" color="blue" action="You created" subject="Product roadmap — 2026" time="Today, 10:42 AM" />
            <ActivityItem initials="ML" color="purple" action="Maya Lee edited" subject="Q4 planning notes" time="Yesterday, 4:18 PM" />
            <ActivityItem initials="AR" color="orange" action="Alex Rivera shared" subject="Customer research synthesis" time="Dec 10, 2026" />
          </div>
          <div className="sample-note">Sample activity · Not connected to a live account</div>
        </section>
      </div>

      <section className="quick-access-section">
        <div className="section-title-row">
          <div><h2>Quick access</h2><p>Your workspace, organized</p></div>
          <Link className="subtle-link" to="/workspace/folders">Browse folders <ArrowRight size={15} /></Link>
        </div>
        <div className="quick-access-grid">
          <QuickAccessCard title="Product" count="5 documents" color="blue" to="/workspace/folders" />
          <QuickAccessCard title="Planning" count="3 documents" color="purple" to="/workspace/folders" />
          <QuickAccessCard title="Research" count="4 documents" color="orange" to="/workspace/folders" />
          <Link to="/workspace/new-document" className="quick-create-card">
            <span><FilePlus2 size={19} /></span><strong>Create a document</strong><small>Start with a blank page</small>
          </Link>
        </div>
      </section>

      <section className="dashboard-empty-hint" aria-label="New workspace empty state preview">
        <div className="empty-hint-icon"><FolderClosed size={18} /></div>
        <div><strong>New workspace empty state</strong><p>When document storage is connected, new workspaces will start here. Cards above are sample content only.</p></div>
        <Link to="/workspace/new-document" aria-label="Create a document"><ArrowRight size={17} /></Link>
      </section>
    </div>
  )
}

function MetricCard({ title, value, detail, icon, trend, trendUp = false }: { title: string; value: string; detail: string; icon: ReactNode; trend: string; trendUp?: boolean }) {
  return (
    <article className="metric-card">
      <div className="metric-top"><span>{title}</span><span className="metric-icon">{icon}</span></div>
      <div className="metric-value">{value}</div>
      <div className="metric-bottom"><span>{detail}</span><span className={`metric-trend${trendUp ? ' trend-positive' : ''}`}>{trendUp ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{trend}</span></div>
    </article>
  )
}

function ActivityItem({ initials, color, action, subject, time }: { initials: string; color: string; action: string; subject: string; time: string }) {
  return (
    <div className="activity-item">
      <span className={`mini-avatar avatar-${color}`}>{initials}</span>
      <div className="activity-copy"><p>{action} <strong>{subject}</strong></p><span>{time}</span></div>
    </div>
  )
}

function QuickAccessCard({ title, count, color, to }: { title: string; count: string; color: string; to: string }) {
  return (
    <Link to={to} className="quick-folder-card">
      <div className="quick-folder-top"><span className={`folder-icon folder-${color}`}><FolderClosed size={19} /></span><MoreHorizontal size={18} className="folder-more" /></div>
      <strong>{title}</strong><small>{count}</small>
    </Link>
  )
}
