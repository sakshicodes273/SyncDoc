import {
  Activity,
  Bell,
  ChevronDown,
  Clock3,
  FilePlus2,
  Files,
  FolderClosed,
  LayoutDashboard,
  MessageSquareText,
  Settings2,
  Star,
  Trash2,
  Users,
  UserRound,
  FileText,
  Search,
  Sparkles,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'

const sections = [
  {
    label: 'WORKSPACE',
    items: [
      { label: 'Overview', path: '/dashboard', icon: LayoutDashboard },
      { label: 'My documents', path: '/workspace/documents', icon: Files },
      { label: 'Shared with me', path: '/workspace/shared', icon: Users },
      { label: 'Recent documents', path: '/workspace/recent', icon: Clock3 },
      { label: 'Starred documents', path: '/workspace/starred', icon: Star },
      { label: 'Trash', path: '/workspace/trash', icon: Trash2 },
    ],
  },
  {
    label: 'COLLABORATION',
    items: [
      { label: 'Team workspace', path: '/workspace/team', icon: Users },
      { label: 'Comments & mentions', path: '/workspace/comments', icon: MessageSquareText },
      { label: 'Invitations', path: '/workspace/invitations', icon: FilePlus2 },
    ],
  },
  {
    label: 'DOCUMENT MANAGEMENT',
    items: [
      { label: 'Templates', path: '/workspace/templates', icon: FileText },
      { label: 'Folders', path: '/workspace/folders', icon: FolderClosed },
    ],
  },
  {
    label: 'INSIGHTS',
    items: [{ label: 'Activity', path: '/workspace/activity', icon: Activity }],
  },
  {
    label: 'PREFERENCES',
    items: [
      { label: 'Notifications', path: '/workspace/notifications', icon: Bell },
      { label: 'Profile settings', path: '/workspace/profile', icon: UserRound },
      { label: 'Workspace settings', path: '/workspace/settings', icon: Settings2 },
    ],
  },
]

export function DashboardLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  const currentLabel = sections
    .flatMap((section) => section.items)
    .find((item) => item.path === location.pathname)?.label

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <button
          aria-label="Close navigation"
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
        <NavLink className="brand" to="/dashboard" aria-label="SyncDoc home">
          <span className="brand-mark"><FileText size={19} strokeWidth={2.2} /></span>
          <span>sync<span className="brand-accent">doc</span></span>
        </NavLink>

        <button className="workspace-switcher" type="button" onClick={() => navigate('/workspace/team')}>
          <span className="workspace-avatar">S</span>
          <span className="workspace-copy">
            <strong>Studio workspace</strong>
            <small>Free plan · Preview</small>
          </span>
          <ChevronDown className="workspace-chevron" size={16} />
        </button>

        <nav className="sidebar-nav" aria-label="Workspace navigation">
          {sections.map((section) => (
            <div className="nav-section" key={section.label}>
              <p className="nav-section-label">{section.label}</p>
              {section.items.map(({ label, path, icon: Icon }) => (
                <NavLink
                  key={path}
                  to={path}
                  end={path === '/dashboard'}
                  className={({ isActive }) => `nav-link${isActive ? ' nav-link-active' : ''}`}
                  onClick={() => setSidebarOpen(false)}
                >
                  <Icon className="nav-icon" />
                  <span>{label}</span>
                  {label !== 'Overview' && <span className="nav-soon">Soon</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <span className="tip-icon"><Sparkles size={16} /></span>
            <strong>Built for thoughtful collaboration</strong>
            <p>Structured editing and version-aware teamwork are on the roadmap.</p>
          </div>
          <button className="sidebar-profile" type="button" onClick={() => navigate('/workspace/profile')}>
            <span className="profile-avatar">JD</span>
            <span className="profile-copy"><strong>Jordan Davis</strong><small>Preview account</small></span>
            <ChevronDown size={16} />
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <button className="mobile-menu" type="button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
            <span /><span /><span />
          </button>
          <div className="breadcrumbs">
            <span>Studio workspace</span><span className="breadcrumb-divider">/</span>
            <span className="breadcrumb-current">{currentLabel ?? 'Workspace'}</span>
          </div>
          <div className="topbar-actions">
            <label className="search-box">
              <Search size={16} />
              <input aria-label="Search" placeholder="Search" disabled title="Search is planned for a future release" />
              <kbd>⌘ K</kbd>
            </label>
            <button className="icon-button notification-button" type="button" aria-label="Notifications (planned)" title="Notifications are planned">
              <Bell size={18} />
              <span className="notification-dot" />
            </button>
            <button className="topbar-user" type="button" onClick={() => navigate('/workspace/profile')} aria-label="Open profile settings">
              <span className="profile-avatar profile-avatar-small">JD</span>
              <ChevronDown size={15} />
            </button>
          </div>
        </header>
        <main className="page-content"><Outlet /></main>
      </div>
    </div>
  )
}
