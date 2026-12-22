import {
  Activity,
  Bell,
  ChevronDown,
  Clock3,
  FilePlus2,
  Files,
  FileText,
  FolderClosed,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Users,
  UserRound,
  X,
} from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { io } from 'socket.io-client'
import { ApiError, authApi, authQueryKey, notificationApi, type AuthUser, type Workspace, workspacesQueryKey, workspaceApi } from '../../lib/api'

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
    items: [
      { label: 'Activity', path: '/workspace/activity', icon: Activity },
      { label: 'Audit logs', path: '/workspace/audit', icon: ShieldCheck },
    ],
  },
  {
    label: 'PREFERENCES',
    items: [
      { label: 'Notifications', path: '/workspace/notifications', icon: Bell },
      { label: 'Notification settings', path: '/workspace/settings/notifications', icon: Settings2 },
      { label: 'Profile settings', path: '/workspace/profile', icon: UserRound },
      { label: 'Workspace settings', path: '/workspace/settings', icon: Settings2 },
    ],
  },
]

export interface DashboardOutletContext {
  user: AuthUser
  currentWorkspace?: Workspace
}

function initials(name: string): string {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase()
}

export function DashboardLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false)
  const [workspaceDialogOpen, setWorkspaceDialogOpen] = useState(false)
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>()
  const [workspaceName, setWorkspaceName] = useState('')
  const [workspaceDescription, setWorkspaceDescription] = useState('')
  const [formError, setFormError] = useState('')
  const [logoutError, setLogoutError] = useState('')
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const authQuery = useQuery({
    queryKey: authQueryKey,
    queryFn: authApi.me,
    retry: false,
    staleTime: 5 * 60 * 1000,
  })

  const workspacesQuery = useQuery({
    queryKey: workspacesQueryKey,
    queryFn: workspaceApi.list,
    enabled: Boolean(authQuery.data?.user),
  })
  const unreadQuery = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: notificationApi.unreadCount,
    enabled: Boolean(authQuery.data?.user),
  })

  useEffect(() => {
    if (!authQuery.data?.user) return
    const socket = io({ withCredentials: true })
    socket.on('notification:unread-count', ({ unreadCount }) => {
      queryClient.setQueryData(['notifications', 'unread-count'], { unreadCount })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    })
    return () => {
      socket.off('notification:unread-count')
      socket.disconnect()
    }
  }, [authQuery.data?.user, queryClient])

  const createWorkspace = useMutation({
    mutationFn: workspaceApi.create,
    onSuccess: async ({ workspace }) => {
      await queryClient.invalidateQueries({ queryKey: workspacesQueryKey })
      setSelectedWorkspaceId(workspace.id)
      setWorkspaceDialogOpen(false)
      setWorkspaceMenuOpen(false)
      setWorkspaceName('')
      setWorkspaceDescription('')
    },
  })

  const currentLabel = sections
    .flatMap((section) => section.items)
    .find((item) => item.path === location.pathname)?.label

  if (authQuery.isPending) {
    return <div className="auth-loading" role="status">Loading your SyncDoc session…</div>
  }
  if (authQuery.isError) {
    if (authQuery.error instanceof ApiError && authQuery.error.status === 401) {
      return <Navigate to="/login" replace state={{ from: location.pathname }} />
    }
    return (
      <div className="auth-loading" role="alert">
        <p>Unable to verify your session. {authQuery.error.message}</p>
        <button className="button button-secondary" type="button" onClick={() => void authQuery.refetch()}>Try again</button>
      </div>
    )
  }

  const user = authQuery.data.user
  const workspaces = workspacesQuery.data?.workspaces ?? []
  const currentWorkspace = workspaces.find((workspace) => workspace.id === selectedWorkspaceId) ?? workspaces[0]

  async function handleCreateWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')
    try {
      await createWorkspace.mutateAsync({ workspaceName, description: workspaceDescription })
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Unable to create the workspace. Please try again.')
    }
  }

  async function handleLogout() {
    setLogoutError('')
    try {
      await authApi.logout()
      queryClient.clear()
      navigate('/login', { replace: true })
    } catch (error) {
      setLogoutError(error instanceof ApiError ? error.message : 'Unable to sign out. Please try again.')
    }
  }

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
        <Link className="brand" to="/dashboard" aria-label="SyncDoc home">
          <span className="brand-mark"><FileText size={19} strokeWidth={2.2} /></span>
          <span>sync<span className="brand-accent">doc</span></span>
        </Link>

        <div className="workspace-picker">
          <button className="workspace-switcher" type="button" onClick={() => setWorkspaceMenuOpen((open) => !open)} aria-expanded={workspaceMenuOpen}>
            <span className="workspace-avatar">{currentWorkspace?.workspaceName[0]?.toUpperCase() ?? '+'}</span>
            <span className="workspace-copy">
              <strong>{currentWorkspace?.workspaceName ?? 'No workspace yet'}</strong>
              <small>{currentWorkspace ? 'Workspace' : 'Create your first workspace'}</small>
            </span>
            <ChevronDown className="workspace-chevron" size={16} />
          </button>
          {workspaceMenuOpen && (
            <div className="workspace-menu">
              {workspaces.map((workspace) => (
                <button
                  type="button"
                  className={`workspace-menu-item${workspace.id === currentWorkspace?.id ? ' workspace-menu-item-active' : ''}`}
                  key={workspace.id}
                  onClick={() => {
                    setSelectedWorkspaceId(workspace.id)
                    setWorkspaceMenuOpen(false)
                  }}
                >
                  <span className="workspace-avatar">{workspace.workspaceName[0]?.toUpperCase()}</span>
                  <span>{workspace.workspaceName}</span>
                </button>
              ))}
              <button className="workspace-create-link" type="button" onClick={() => {
                setWorkspaceDialogOpen(true)
                setWorkspaceMenuOpen(false)
              }}>
                <FilePlus2 size={15} /> Create workspace
              </button>
            </div>
          )}
        </div>

        {workspacesQuery.isError && <p className="sidebar-error" role="alert">Could not load workspaces.</p>}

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
                  {['Activity', 'Notifications', 'Audit logs'].includes(label) && <span className="nav-live">Live</span>}
                  {!['Activity', 'Notifications', 'Audit logs'].includes(label) && label !== 'Overview' && <span className="nav-soon">Soon</span>}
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
          {logoutError && <p className="sidebar-error" role="alert">{logoutError}</p>}
          <div className="sidebar-profile">
            <span className="profile-avatar">{initials(user.fullName)}</span>
            <span className="profile-copy"><strong>{user.fullName}</strong><small>{user.email}</small></span>
          </div>
          <button className="sign-out-button" type="button" onClick={() => void handleLogout()}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <button className="mobile-menu" type="button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
            <span /><span /><span />
          </button>
          <div className="breadcrumbs">
            <span>{currentWorkspace?.workspaceName ?? 'Your workspaces'}</span><span className="breadcrumb-divider">/</span>
            <span className="breadcrumb-current">{currentLabel ?? 'Workspace'}</span>
          </div>
          <div className="topbar-actions">
            <label className="search-box">
              <Search size={16} />
              <input aria-label="Search" placeholder="Search" disabled title="Search is planned for a future release" />
              <kbd>⌘ K</kbd>
            </label>
            <button className="icon-button notification-button" type="button" aria-label="Notifications" title="Notifications" onClick={() => navigate('/workspace/notifications')}>
              <Bell size={18} />
              {(unreadQuery.data?.unreadCount ?? 0) > 0 && (
                <span className="notification-dot">{unreadQuery.data?.unreadCount}</span>
              )}
            </button>
            <span className="topbar-user-avatar" title={user.fullName}>{initials(user.fullName)}</span>
          </div>
        </header>
        <main className="page-content">
          {workspacesQuery.isLoading
            ? <div className="workspace-loading" role="status">Loading workspaces…</div>
            : <Outlet context={{ user, currentWorkspace } satisfies DashboardOutletContext} />}
        </main>
      </div>

      {workspaceDialogOpen && (
        <div className="workspace-dialog-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setWorkspaceDialogOpen(false)
        }}>
          <section className="workspace-dialog" role="dialog" aria-modal="true" aria-labelledby="workspace-dialog-title">
            <div className="workspace-dialog-heading">
              <div><span className="auth-eyebrow">GET ORGANIZED</span><h2 id="workspace-dialog-title">Create a workspace</h2></div>
              <button className="icon-button" type="button" aria-label="Close dialog" onClick={() => setWorkspaceDialogOpen(false)}><X size={17} /></button>
            </div>
            <p>Workspaces keep your team’s future documents and members organized.</p>
            <form onSubmit={(event) => void handleCreateWorkspace(event)}>
              <label className="workspace-dialog-label" htmlFor="workspace-name">Workspace name</label>
              <input id="workspace-name" className="workspace-dialog-input" value={workspaceName} maxLength={80} required onChange={(event) => setWorkspaceName(event.target.value)} placeholder="e.g. Product team" />
              <label className="workspace-dialog-label" htmlFor="workspace-description">Description <span>Optional</span></label>
              <textarea id="workspace-description" className="workspace-dialog-input workspace-dialog-textarea" value={workspaceDescription} maxLength={500} onChange={(event) => setWorkspaceDescription(event.target.value)} placeholder="What is this workspace for?" />
              {formError && <p className="workspace-dialog-error" role="alert">{formError}</p>}
              <div className="workspace-dialog-actions">
                <button className="button button-secondary" type="button" onClick={() => setWorkspaceDialogOpen(false)}>Cancel</button>
                <button className="button button-primary" type="submit" disabled={createWorkspace.isPending}>{createWorkspace.isPending ? 'Creating…' : 'Create workspace'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
