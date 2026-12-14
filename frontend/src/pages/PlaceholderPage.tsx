import { ArrowLeft, Construction, FileText } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

const labels: Record<string, string> = {
  documents: 'My documents',
  shared: 'Shared with me',
  recent: 'Recent documents',
  starred: 'Starred documents',
  trash: 'Trash',
  team: 'Team workspace',
  comments: 'Comments & mentions',
  invitations: 'Invitations',
  templates: 'Templates',
  folders: 'Folders',
  activity: 'Activity',
  notifications: 'Notifications',
  profile: 'Profile settings',
  settings: 'Workspace settings',
  'new-document': 'New document',
}

export function PlaceholderPage({ notFound = false }: { notFound?: boolean }) {
  const { section } = useParams()
  const title = notFound ? 'Page not found' : labels[section ?? ''] ?? 'Workspace module'

  return (
    <div className="placeholder-page">
      <div className="placeholder-card">
        <div className="placeholder-icon"><Construction size={23} /></div>
        <span className="auth-eyebrow">PLANNED FOR A FUTURE RELEASE</span>
        <h1>{title}</h1>
        <p>This part of SyncDoc is not implemented yet. No documents, settings, or account actions are being simulated.</p>
        <Link className="button button-secondary" to="/dashboard"><ArrowLeft size={16} /> Back to overview</Link>
        <div className="placeholder-footnote"><FileText size={14} /> Your workspace preview is clearly labeled sample content.</div>
      </div>
    </div>
  )
}
