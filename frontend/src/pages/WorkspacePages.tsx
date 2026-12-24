import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileText, Plus, Search, Settings2, Users } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import type { DashboardOutletContext } from '../components/layout/DashboardLayout'
import { documentApi, type WorkspaceRole, workspacesQueryKey, workspaceApi } from '../lib/api'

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
  const [workspaceName, setWorkspaceName] = useState<string>()
  const [description, setDescription] = useState<string>()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Exclude<WorkspaceRole, 'OWNER'>>('EDITOR')
  const [notice, setNotice] = useState('')
  const canManage = Boolean(workspace?.members.some((member) => member.userId === user.id && ['OWNER', 'ADMIN'].includes(member.role)))

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workspace-detail', workspaceId] }),
      queryClient.invalidateQueries({ queryKey: workspacesQueryKey }),
    ])
  }
  const saveWorkspace = useMutation({
    mutationFn: () => workspaceApi.update(workspaceId!, {
      workspaceName: workspaceName?.trim(),
      description: description?.trim() ?? workspace?.description,
    }),
    onSuccess: async () => { setWorkspaceName(undefined); setDescription(undefined); setNotice('Workspace settings saved.'); await refresh() },
  })
  const invite = useMutation({
    mutationFn: () => workspaceApi.invite(workspaceId!, { email: email.trim(), role }),
    onSuccess: ({ invitation }) => { setEmail(''); setNotice(`Invitation sent to ${invitation.email}.`) },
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
      <div className="day9-heading"><div><span className="auth-eyebrow">WORKSPACE</span><h1>Workspace management</h1></div></div>
      {query.isPending && <div className="day9-state">Loading workspace…</div>}
      {query.isError && <div className="day9-state day9-error" role="alert"><p>{query.error.message}</p><button type="button" onClick={() => void query.refetch()}>Try again</button></div>}
      {workspace && (
        <>
          <section className="workspace-management-card">
            <div className="workspace-card-heading"><span className="workspace-card-icon"><Settings2 size={18} /></span><div><h2>Workspace details</h2><p>Update the name and description your team sees.</p></div></div>
            {canManage ? (
              <form className="workspace-management-form" onSubmit={submitSettings}>
                <label>Workspace name<input className="workspace-dialog-input" value={workspaceName ?? workspace.workspaceName} maxLength={80} required onChange={(event) => setWorkspaceName(event.target.value)} /></label>
                <label>Description<textarea className="workspace-dialog-input workspace-dialog-textarea" value={description ?? workspace.description} maxLength={500} onChange={(event) => setDescription(event.target.value)} /></label>
                <button className="button button-primary" type="submit" disabled={saveWorkspace.isPending}>{saveWorkspace.isPending ? 'Saving…' : 'Save workspace'}</button>
                {saveWorkspace.isError && <p className="workspace-form-error" role="alert">{saveWorkspace.error.message}</p>}
              </form>
            ) : <p className="workspace-readonly-note">You need workspace admin access to change these settings.</p>}
          </section>

          <section className="workspace-management-card">
            <div className="workspace-card-heading"><span className="workspace-card-icon"><Users size={18} /></span><div><h2>Members <span className="workspace-member-count">{workspace.members.length}</span></h2><p>Manage access to this workspace.</p></div></div>
            <div className="workspace-member-list">
              {workspace.members.map((member) => (
                <div className="workspace-member-row" key={member.userId}>
                  <span className="workspace-member-avatar">{member.userId === user.id ? user.fullName.slice(0, 1).toUpperCase() : <Users size={15} />}</span>
                  <span className="workspace-member-info"><strong>{member.userId === user.id ? `${user.fullName} (you)` : 'Workspace member'}</strong><small>Joined {formatDate(member.joinedAt)}</small></span>
                  {member.role === 'OWNER' || !canManage
                    ? <span className="workspace-role-label">{member.role.toLowerCase()}</span>
                    : (
                      <div className="workspace-member-actions">
                        <select aria-label="Member role" value={member.role} disabled={updateMember.isPending} onChange={(event) => updateMember.mutate({ memberId: member.userId, nextRole: event.target.value as Exclude<WorkspaceRole, 'OWNER'> })}>
                          {memberRoles.map((item) => <option value={item} key={item}>{item.toLowerCase()}</option>)}
                        </select>
                        <button className="workspace-remove-member" type="button" disabled={removeMember.isPending} onClick={() => {
                          if (window.confirm('Remove this member from the workspace?')) removeMember.mutate(member.userId)
                        }}>Remove</button>
                      </div>
                    )}
                </div>
              ))}
            </div>
            {(updateMember.isError || removeMember.isError) && <p className="workspace-form-error" role="alert">{updateMember.error?.message ?? removeMember.error?.message}</p>}
          </section>

          <section className="workspace-management-card">
            <div className="workspace-card-heading"><span className="workspace-card-icon"><Plus size={18} /></span><div><h2>Invite a teammate</h2><p>Send an invitation by email. The recipient must already have a SyncDoc account.</p></div></div>
            {canManage ? (
              <form className="workspace-invite-form" onSubmit={submitInvitation}>
                <label>Email address<input className="workspace-dialog-input" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teammate@example.com" /></label>
                <label>Role<select className="workspace-dialog-input" value={role} onChange={(event) => setRole(event.target.value as typeof role)}>{memberRoles.map((item) => <option key={item} value={item}>{item.toLowerCase()}</option>)}</select></label>
                <button className="button button-primary" type="submit" disabled={invite.isPending}>{invite.isPending ? 'Sending…' : 'Send invitation'}</button>
                {invite.isError && <p className="workspace-form-error" role="alert">{invite.error.message}</p>}
              </form>
            ) : <p className="workspace-readonly-note">You need workspace admin access to invite members.</p>}
            {notice && <p className="workspace-form-success" role="status">{notice}</p>}
          </section>
        </>
      )}
    </div>
  )
}

function WorkspaceRequired() {
  return <div className="day9-empty"><Users size={22} /><h2>Choose a workspace</h2><p>Select a workspace from the sidebar or create one to continue.</p></div>
}
