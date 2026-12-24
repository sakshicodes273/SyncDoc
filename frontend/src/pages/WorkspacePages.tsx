import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, Building2, FileText, LockKeyhole, Plus, Search, ShieldCheck, UserPlus, Users } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ActivityEventIcon } from '../components/common/ActivityEventIcon'
import type { DashboardOutletContext } from '../components/layout/DashboardLayout'
import {
  activityApi,
  documentApi,
  type WorkspaceRole,
  workspacesQueryKey,
  workspaceApi,
} from '../lib/api'

const memberRoles: Array<Exclude<WorkspaceRole, 'OWNER'>> = ['ADMIN', 'EDITOR', 'VIEWER']

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export function DocumentsPage() {
  const { currentWorkspace } = useOutletContext<DashboardOutletContext>()
  const [search, setSearch] = useState('')
  const workspaceId = currentWorkspace?.id
  const query = useQuery({
    queryKey: ['workspace-documents', workspaceId],
    queryFn: () => documentApi.list(workspaceId!),
    enabled: Boolean(workspaceId),
  })
  const documents = useMemo(() => (query.data?.documents ?? []).filter((document) =>
    document.title.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  ), [query.data?.documents, search])

  return (
    <div className="day9-page">
      <div className="day9-heading">
        <div><span className="auth-eyebrow">YOUR WORKSPACE</span><h1>Documents</h1></div>
        {workspaceId && <Link className="button button-primary" to="/workspace/new-document"><Plus size={16} /> New document</Link>}
      </div>
      {!workspaceId ? <WorkspaceRequired /> : (
        <>
          <div className="day9-toolbar day9-toolbar-wide">
            <label><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a document" /></label>
            <span className="workspace-result-count">{documents.length} document{documents.length === 1 ? '' : 's'}</span>
          </div>
          {query.isPending && <div className="day9-state">Loading documents…</div>}
          {query.isError && <div className="day9-state day9-error" role="alert"><p>{query.error.message}</p><button type="button" onClick={() => void query.refetch()}>Try again</button></div>}
          {query.isSuccess && documents.length === 0 && (
            <div className="day9-empty"><FileText size={22} /><h2>{search ? 'No matching documents' : 'No documents yet'}</h2><p>{search ? 'Try another title.' : 'Create your first document to get started.'}</p></div>
          )}
          {documents.length > 0 && (
            <div className="workspace-document-list">
              {documents.map((document) => (
                <Link className="workspace-document-row" to={`/workspace/documents/${document.id}`} key={document.id}>
                  <span className="document-file-icon file-blue"><FileText size={18} /></span>
                  <span className="workspace-document-copy"><strong>{document.title}</strong><small>Revision {document.revision} · Updated {formatDate(document.updatedAt)}</small></span>
                  <span className="workspace-document-open">Open document</span>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function WorkspaceManagementPage() {
  const { user, currentWorkspace } = useOutletContext<DashboardOutletContext>()
  const queryClient = useQueryClient()
  const workspaceId = currentWorkspace?.id
  const query = useQuery({
    queryKey: ['workspace-detail', workspaceId],
    queryFn: () => workspaceApi.get(workspaceId!),
    enabled: Boolean(workspaceId),
  })
  const workspace = query.data?.workspace ?? currentWorkspace
  const actorRole = workspace?.members.find((member) => member.userId === user.id)?.role
  const canManage = actorRole === 'OWNER' || actorRole === 'ADMIN'
  const invitationsQuery = useQuery({
    queryKey: ['workspace-invitations', workspaceId],
    queryFn: () => workspaceApi.invitations(workspaceId!),
    enabled: Boolean(workspaceId && canManage),
  })
  const activityQuery = useQuery({
    queryKey: ['workspace-activities', workspaceId, 'management'],
    queryFn: () => activityApi.workspace(workspaceId!, { page: 1, limit: 6 }),
    enabled: Boolean(workspaceId),
  })
  const [workspaceName, setWorkspaceName] = useState<string>()
  const [companyName, setCompanyName] = useState<string>()
  const [industry, setIndustry] = useState<string>()
  const [description, setDescription] = useState<string>()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Exclude<WorkspaceRole, 'OWNER'>>('EDITOR')
  const [notice, setNotice] = useState('')

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
      queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] }),
    ])
  }
  const saveWorkspace = useMutation({
    mutationFn: () => workspaceApi.update(workspaceId!, {
      workspaceName: workspaceName?.trim(),
      companyName: companyName?.trim(),
      industry: industry?.trim(),
      description: description?.trim() ?? workspace?.description,
    }),
    onSuccess: async () => {
      setWorkspaceName(undefined)
      setCompanyName(undefined)
      setIndustry(undefined)
      setDescription(undefined)
      setNotice('Workspace settings saved.')
      await refresh()
    },
  })
  const invite = useMutation({
    mutationFn: () => workspaceApi.invite(workspaceId!, { email: email.trim(), role }),
    onSuccess: async ({ invitation }) => {
      setEmail('')
      setNotice(`Invitation recorded for ${invitation.email}.`)
      await queryClient.invalidateQueries({ queryKey: ['workspace-invitations', workspaceId] })
      await queryClient.invalidateQueries({ queryKey: ['workspace-activities', workspaceId] })
    },
  })
  const updateMember = useMutation({
    mutationFn: ({ memberId, nextRole }: { memberId: string; nextRole: Exclude<WorkspaceRole, 'OWNER'> }) =>
      workspaceApi.updateMember(workspaceId!, memberId, nextRole),
    onSuccess: refresh,
  })
  const removeMember = useMutation({
    mutationFn: (memberId: string) => workspaceApi.removeMember(workspaceId!, memberId),
    onSuccess: refresh,
  })

  function submitSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNotice('')
    saveWorkspace.mutate()
  }

  function submitInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setNotice('')
    invite.mutate()
  }

  if (!workspaceId) {
    return <div className="day9-page"><WorkspaceRequired /></div>
  }

  return (
    <div className="day9-page">
      <div className="day9-heading">
        <div>
          <span className="auth-eyebrow">COMPANY WORKSPACE</span>
          <h1>Workspace management</h1>
          <p className="workspace-page-subtitle">Manage {workspace?.companyName || workspace?.workspaceName || 'workspace'} details, people, and access.</p>
        </div>
      </div>
      {query.isPending && <div className="day9-state">Loading workspace…</div>}
      {query.isError && <div className="day9-state day9-error" role="alert"><p>{query.error.message}</p><button type="button" onClick={() => void query.refetch()}>Try again</button></div>}
      {workspace && (
        <>
          <section className="workspace-management-card">
            <div className="workspace-card-heading">
              <span className="workspace-card-icon"><Building2 size={18} /></span>
              <div><h2>Company and workspace information</h2><p>Keep your organization profile and workspace details up to date.</p></div>
            </div>
            {canManage ? (
              <form className="workspace-management-form" onSubmit={submitSettings}>
                <div className="workspace-fields-grid">
                  <label>Company name<input className="workspace-dialog-input" value={companyName ?? workspace.companyName} maxLength={120} required onChange={(event) => setCompanyName(event.target.value)} /></label>
                  <label>Workspace name<input className="workspace-dialog-input" value={workspaceName ?? workspace.workspaceName} maxLength={80} required onChange={(event) => setWorkspaceName(event.target.value)} /></label>
                  <label>Industry<input className="workspace-dialog-input" value={industry ?? workspace.industry} maxLength={120} onChange={(event) => setIndustry(event.target.value)} /></label>
                  <div className="workspace-value-field">
                    <span>Type</span>
                    <strong>{workspace.workspaceType === 'PERSONAL' ? 'Personal' : 'Company / Team'}</strong>
                  </div>
                  <div className="workspace-value-field">
                    <span>Visibility</span>
                    <strong><LockKeyhole size={14} /> {workspace.visibility === 'PRIVATE' ? 'Private' : workspace.visibility}</strong>
                  </div>
                </div>
                <label>Description<textarea className="workspace-dialog-input workspace-dialog-textarea" value={description ?? workspace.description} maxLength={500} onChange={(event) => setDescription(event.target.value)} /></label>
                <button className="button button-primary" type="submit" disabled={saveWorkspace.isPending}>{saveWorkspace.isPending ? 'Saving…' : 'Save workspace'}</button>
                {saveWorkspace.isError && <p className="workspace-form-error" role="alert">{saveWorkspace.error.message}</p>}
              </form>
            ) : <p className="workspace-readonly-note">You need workspace admin access to change these settings.</p>}
          </section>

          <section className="workspace-management-card">
            <div className="workspace-card-heading">
              <span className="workspace-card-icon"><Users size={18} /></span>
              <div><h2>Team members <span className="workspace-member-count">{workspace.members.length}</span></h2><p>Members and roles loaded from this workspace.</p></div>
            </div>
            <div className="workspace-member-list">
              {workspace.members.map((member) => {
                const canManageMember = canManage
                  && member.role !== 'OWNER'
                  && !(actorRole === 'ADMIN' && member.role === 'ADMIN')
                return (
                  <div className="workspace-member-row" key={member.userId}>
                    <span className={`workspace-member-avatar workspace-member-avatar-${member.role.toLowerCase()}`}>{(member.fullName ?? '?').split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase()}</span>
                    <span className="workspace-member-info">
                      <strong>{member.fullName ? `${member.fullName}${member.userId === user.id ? ' (you)' : ''}` : 'Account profile unavailable'}</strong>
                      <small>{member.email ?? 'No account email available'} · Joined {formatDate(member.joinedAt)}</small>
                    </span>
                    {!canManageMember
                      ? <span className={`workspace-role-label workspace-role-${member.role.toLowerCase()}`}>{member.role.toLowerCase()}</span>
                      : (
                        <div className="workspace-member-actions">
                          <select aria-label={`Role for ${member.fullName ?? 'workspace member'}`} value={member.role} disabled={updateMember.isPending} onChange={(event) => updateMember.mutate({ memberId: member.userId, nextRole: event.target.value as Exclude<WorkspaceRole, 'OWNER'> })}>
                            {memberRoles.map((item) => <option value={item} key={item}>{item.toLowerCase()}</option>)}
                          </select>
                          <button className="workspace-remove-member" type="button" disabled={removeMember.isPending} onClick={() => {
                            if (window.confirm('Remove this member from the workspace?')) removeMember.mutate(member.userId)
                          }}>Remove</button>
                        </div>
                      )}
                  </div>
                )
              })}
            </div>
            {(updateMember.isError || removeMember.isError) && <p className="workspace-form-error" role="alert">{updateMember.error?.message ?? removeMember.error?.message}</p>}
          </section>

          <section className="workspace-management-card">
            <div className="workspace-card-heading">
              <span className="workspace-card-icon"><UserPlus size={18} /></span>
              <div><h2>Invite members</h2><p>Record an invitation by email. Members appear in the roster after accepting it.</p></div>
            </div>
            {canManage ? (
              <>
                <form className="workspace-invite-form" onSubmit={submitInvitation}>
                  <label>Email address<input className="workspace-dialog-input" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teammate@company.com" /></label>
                  <label>Role<select className="workspace-dialog-input" value={role} onChange={(event) => setRole(event.target.value as typeof role)}>{memberRoles.map((item) => <option key={item} value={item}>{item.toLowerCase()}</option>)}</select></label>
                  <button className="button button-primary" type="submit" disabled={invite.isPending}>{invite.isPending ? 'Recording…' : 'Invite member'}</button>
                  {invite.isError && <p className="workspace-form-error" role="alert">{invite.error.message}</p>}
                </form>
                <div className="workspace-pending-invitations">
                  <h3>Pending invitations</h3>
                  {invitationsQuery.isPending && <p className="workspace-inline-state">Loading invitations…</p>}
                  {invitationsQuery.isError && <p className="workspace-form-error" role="alert">{invitationsQuery.error.message}</p>}
                  {invitationsQuery.isSuccess && invitationsQuery.data.invitations.length === 0 && <p className="workspace-inline-state">No pending invitations.</p>}
                  {invitationsQuery.data?.invitations.map((invitation) => (
                    <div className="workspace-invitation-row" key={`${invitation.email}-${invitation.createdAt}`}>
                      <span className="workspace-member-avatar workspace-member-avatar-invited">{invitation.email[0]?.toUpperCase() ?? '?'}</span>
                      <span className="workspace-member-info"><strong>{invitation.email}</strong><small>Invitation pending · {invitation.role.toLowerCase()}</small></span>
                      <span className="workspace-invitation-status">{invitation.status}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : <p className="workspace-readonly-note">You need workspace admin access to invite members.</p>}
            {notice && <p className="workspace-form-success" role="status">{notice}</p>}
          </section>

          <section className="workspace-management-card">
            <div className="workspace-card-heading">
              <span className="workspace-card-icon"><ShieldCheck size={18} /></span>
              <div><h2>Roles and permissions</h2><p>Access is enforced by the workspace role policy.</p></div>
            </div>
            <div className="workspace-permission-grid">
              <div><strong>Owner</strong><span>Manage workspace, members, and documents.</span></div>
              <div><strong>Admin</strong><span>Manage workspace, members, and documents.</span></div>
              <div><strong>Editor</strong><span>Read and edit workspace documents.</span></div>
              <div><strong>Viewer</strong><span>Read workspace documents.</span></div>
            </div>
            <p className="workspace-readonly-note">Change an eligible member’s role in the team list above.</p>
          </section>

          <section className="workspace-management-card">
            <div className="workspace-card-heading">
              <span className="workspace-card-icon"><Activity size={18} /></span>
              <div><h2>Activity log</h2><p>Recent changes recorded for this workspace.</p></div>
              <Link className="subtle-link" to="/workspace/activity">View all</Link>
            </div>
            {activityQuery.isPending && <p className="workspace-inline-state">Loading activity…</p>}
            {activityQuery.isError && <p className="workspace-form-error" role="alert">{activityQuery.error.message}</p>}
            {activityQuery.isSuccess && activityQuery.data.activities.length === 0 && <p className="workspace-inline-state">No activity recorded yet.</p>}
            {activityQuery.isSuccess && activityQuery.data.activities.length > 0 && (
              <div className="workspace-activity-list">
                {activityQuery.data.activities.map((activity) => {
                  const actor = workspace.members.find((member) => member.userId === activity.actorId)?.fullName ?? 'Workspace member'
                  const title = typeof activity.metadata.title === 'string' ? activity.metadata.title : ''
                  return (
                    <article className="workspace-activity-row" key={activity.id}>
                      <ActivityEventIcon action={activity.action} className="workspace-activity-icon" size={15} />
                      <div><strong>{actor} {activity.action.replaceAll('_', ' ').toLowerCase()}</strong><small>{title ? `${title} · ` : ''}{formatDate(activity.createdAt)}</small></div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

function WorkspaceRequired() {
  return <div className="day9-empty"><Users size={22} /><h2>Choose a workspace</h2><p>Select a workspace from the sidebar or create one to continue.</p></div>
}
