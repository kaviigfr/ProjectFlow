"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { Organization } from "@/lib/dashboard-data";
import { type Member } from "@/lib/tasks";
import { invitationState, parseInvitation, ROLES, teamMessage, type Invitation, type Role } from "@/lib/team";
import { WorkspaceDialog } from "./workspace-dialog";
import { parseCollection, parseMemberPage } from "@/lib/collection-pagination";
import { useCollectionPages } from "./use-collection-pages";
import { CollectionControls } from "./collection-controls";
type Action = { kind: "remove" | "role"; member: Member } | { kind: "revoke"; invitation: Invitation };
export function TeamPanel({ organization, currentUserId }: { organization: Organization; currentUserId: string | null }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [nextRole, setNextRole] = useState<Role>("MEMBER");
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("MEMBER");
  const [developmentLink, setDevelopmentLink] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const alive = useRef(true), inFlight = useRef(false);
  const owner = organization.membershipRole === "OWNER" && !denied;
  const manager = (owner || organization.membershipRole === "ADMIN") && !denied;
  const base = `/api/organizations/${organization.id}`;
  const memberPages = useCollectionPages(`${base}/members?q=${encodeURIComponent(search.trim().toLowerCase())}`, parseMemberPage, attempt);
  const invitePages = useCollectionPages(`${base}/invitations`, v => parseCollection(v, item => parseInvitation(item, organization.id)), attempt, manager);
  const members = memberPages.data?.items ?? null, invitations = invitePages.data?.items ?? null;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  function refresh() { setDenied(false); setError(""); setAttempt(n => n + 1); router.refresh(); }
  async function mutate(path: string, method: string, body?: object) {
    if (inFlight.current) return;
    inFlight.current = true; setPending(true); setError(""); setNotice(""); setDevelopmentLink(null);
    try {
      const response = await fetch(`${base}/${path}`, { method, cache: "no-store", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
      const data = response.status === 204 ? null : await response.json();
      if (!alive.current) return;
      if (!response.ok) { setError(typeof data?.code === "string" ? data.code : "UNAVAILABLE"); if (response.status === 403 || response.status === 404) { setDenied(true); setAction(null); router.refresh(); } return; }
      if (method === "POST") { setEmail(""); setDevelopmentLink(typeof data?.developmentLink === "string" ? data.developmentLink : null); }
      setAction(null); setNotice(method === "POST" ? (data?.developmentLink ? "Development invitation created. No email was sent." : "Invitation created and queued for delivery.") : "Team changes saved.");
      setAttempt(n => n + 1); router.refresh();
    } catch { if (alive.current) setError("UNAVAILABLE"); }
    finally { inFlight.current = false; if (alive.current) setPending(false); }
  }
  function confirm(event: React.FormEvent) {
    event.preventDefault(); if (!action) return;
    if (action.kind === "revoke") void mutate(`invitations/${action.invitation.id}`, "DELETE");
    else void mutate(`members/${action.member.id}`, action.kind === "remove" ? "DELETE" : "PATCH", action.kind === "role" ? { role: nextRole } : undefined);
  }
  const errorView = error && <div className="project-error" role="alert">{teamMessage(error)}{error === "UNAUTHORIZED" && <a className="quiet-link" href="/login">Sign in again</a>}</div>;
  return <section className="team-view" aria-label={`Team in ${organization.name}`}>
    <div className="projects-toolbar"><div><span className="section-overline">{organization.name}</span><h2>Good work happens together.</h2><p>People, permissions, and a place to belong.</p></div><button className="dashboard-button subtle" disabled={pending} onClick={refresh}>Refresh team</button></div>
    {!action && errorView}<p className="form-success" role="status">{notice}</p>
    {developmentLink && <div className="projects-access-note"><strong>Development only · No email sent</strong><p>This secret link is shown once. Share it privately with the invited person.</p><label htmlFor="development-invite">Development invitation link</label><input id="development-invite" readOnly value={developmentLink} onFocus={event => event.target.select()} /><button className="quiet-link" onClick={() => setDevelopmentLink(null)}>Hide link</button></div>}
    {manager && <section className="dashboard-card"><h3>Invite a teammate</h3><form className="onboarding-form team-invite-form" onSubmit={event => { event.preventDefault(); void mutate("invitations", "POST", { email: email.trim(), role: inviteRole }); }}><div><label htmlFor="invite-email">Email address</label><input id="invite-email" type="email" required maxLength={254} autoComplete="off" value={email} disabled={pending} onChange={event => setEmail(event.target.value)} /></div><div><label htmlFor="invite-role">Role</label><select id="invite-role" value={inviteRole} disabled={pending} onChange={event => setInviteRole(event.target.value)}><option value="MEMBER">MEMBER</option>{owner && <option value="ADMIN">ADMIN</option>}</select></div><button className="dashboard-button" disabled={pending || !email.trim()}>{pending ? "Saving…" : "Create invitation"}</button></form><p className="input-hint">Invitations expire after seven days. Only OWNERs can promote existing members to OWNER.</p></section>}
    <section className="dashboard-card team-members"><label htmlFor="team-search">Search members</label><input id="team-search" type="search" maxLength={100} value={search} onChange={e => setSearch(e.target.value)} /><h3>Members {members && <span className="coming-badge">{memberPages.data?.memberCount}</span>}</h3>
      {!members ? <p role="status" className="muted-copy">{error ? "Members could not load. Refresh to try again." : "Loading members…"}</p> : members.length === 0 ? <p className="muted-copy">No members available.</p> : <ul className="team-list">{members.map(member => {
        const lastOwner = member.role === "OWNER" && (memberPages.data?.ownerCount ?? 0) <= 1;
        const removable = manager && !lastOwner && (owner || member.role === "MEMBER");
        return <li key={member.id}><div><strong>{member.fullName} {member.id === currentUserId && <span className="assigned-to-you">You</span>}</strong><span className="project-status">{member.role}{lastOwner ? " · Last owner" : ""}</span></div><div className="team-row-actions">{owner && <button className="dashboard-button subtle" disabled={pending} onClick={() => { setNextRole(member.role); setAction({ kind: "role", member }); }}>Change role<span className="sr-only"> for {member.fullName}</span></button>}{removable && <button className="dashboard-button subtle" disabled={pending} onClick={() => setAction({ kind: "remove", member })}>Remove<span className="sr-only"> {member.fullName}</span></button>}</div></li>;
      })}</ul>}
      <CollectionControls page={memberPages} label="members" />
    </section>
    {manager && <section className="dashboard-card"><h3>Invitations</h3>{!invitations ? <p className="muted-copy" role="status">{error ? "Invitations could not load." : "Loading invitations…"}</p> : invitations.length === 0 ? <p className="muted-copy">No invitations yet. Invite someone to get started.</p> : <ul className="team-list">{invitations.map(invitation => <li key={invitation.id}><div><strong>{invitation.email}</strong><span className="input-hint">{invitation.role} · {invitationState(invitation)} · Expires {new Date(invitation.expiresAt).toISOString().slice(0, 10)} UTC</span></div>{invitationState(invitation) === "Pending" && (owner || invitation.role === "MEMBER") && <button className="dashboard-button subtle" disabled={pending} onClick={() => setAction({ kind: "revoke", invitation })}>Revoke<span className="sr-only"> invitation for {invitation.email}</span></button>}</li>)}</ul>}<CollectionControls page={invitePages} label="invitations" /></section>}
    {!manager && <p className="projects-access-note">Members can view the team. Invitations and membership changes require a manager.</p>}
    {action && <WorkspaceDialog title={action.kind === "role" ? "Change member role" : action.kind === "remove" ? "Remove member?" : "Revoke invitation?"} eyebrow="PROJECTFLOW / TEAM" closeLabel="Close team dialog" pending={pending} onClose={() => { setAction(null); setError(""); }}><form onSubmit={confirm} className="project-form"><p className="muted-copy">{action.kind === "revoke" ? `Revoke the invitation for ${action.invitation.email}? The link will stop working.` : action.kind === "remove" ? `Remove ${action.member.fullName} from this workspace? Their assigned tasks will become unassigned. They can rejoin only with a new invitation.` : `Change access for ${action.member.fullName}. OWNER can manage all workspace membership.`}</p>{action.kind === "role" && <><label htmlFor="member-role">New role</label><select id="member-role" value={nextRole} disabled={pending} onChange={event => setNextRole(event.target.value as Role)}>{ROLES.map(role => <option key={role}>{role}</option>)}</select></>}{errorView}<div className="project-form-footer"><button type="button" className="dashboard-button subtle" disabled={pending} onClick={() => setAction(null)}>Cancel</button><button className="dashboard-button" disabled={pending || (action.kind === "role" && action.member.role === nextRole)}>{pending ? "Saving…" : "Confirm"}</button></div></form></WorkspaceDialog>}
  </section>;
}
