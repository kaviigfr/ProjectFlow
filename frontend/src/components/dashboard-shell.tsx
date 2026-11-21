"use client";

import { useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOrganizationPages } from "./use-organization-pages";
import { CollectionControls } from "./collection-controls";
import type { DashboardData } from "@/lib/dashboard-data";
import { DashboardIcon as Icon } from "./dashboard-icon";
import { LogoutButton } from "./logout-button";
import { CreateProfileButton } from "./create-profile-button";
import { CreateOrganizationButton } from "./create-organization-button";
import { NotificationBell } from "./notification-bell";
import { TeamPanel } from "./team-panel";
import { MessagesPanel } from "./messages-panel";
import { AppearanceSetting } from "./appearance-setting";
import { ProjectsPanel } from "./projects-panel";
import { MyTasksPanel } from "./my-tasks-panel";
import { WorkspaceHeader, WorkspaceSectionNavigation } from "./workspace-layout";
import { WorkspaceOverview } from "./workspace-overview";
import { TopbarClock } from "./topbar-clock";

const navigation = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "projects", label: "Projects", icon: "projects" },
  { id: "tasks", label: "My Tasks", icon: "tasks" },
  { id: "team", label: "Team", icon: "team" },
  { id: "messages", label: "Messages", icon: "messages" },
  { id: "settings", label: "Settings", icon: "settings" },
];
const descriptions: Record<string, string> = {
  team: "Good work happens together. A member directory and team invitations are coming in a future phase.",
};

type Props = { sessionUserId?: string; data: DashboardData; email: string; suggestedName: string; expired: boolean; view: string; initialOrganizationId?: string; initialProjectId?: string; initialTaskId?: string };
export function DashboardShell({ sessionUserId, data, email, suggestedName, expired, view, initialOrganizationId = "", initialProjectId, initialTaskId }: Props) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [selectedId, setSelectedId] = useState(initialOrganizationId);
  const [routeOrganization, setRouteOrganization] = useState(initialOrganizationId);
  if (view === "messages" && routeOrganization !== initialOrganizationId) {
    setRouteOrganization(initialOrganizationId); setSelectedId(initialOrganizationId);
  }
  function selectWorkspace(id: string) {
    setSelectedId(id);
    if (view === "messages") router.replace(`/dashboard?view=messages&organizationId=${id}`, { scroll: false });
  }
  const [projectsVersion, setProjectsVersion] = useState(0);
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const switcherId = useId();
  const { pages: orgPages, organizations, options, error: orgError } = useOrganizationPages(data.organizations, selectedId, projectsVersion);
  const selected = options.find(item => item.id === selectedId) || (!selectedId ? organizations[0] : undefined);
  const current = navigation.find(item => item.id === view) || navigation[0];
  const profile = data.profile.status === "ready" ? data.profile.data : null;
  const initials = (profile?.fullName || email).split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase();
  const hasError = data.profile.status === "error" || data.organizations.status === "error";
  function refresh() { setProjectsVersion(value => value + 1); startRefresh(() => router.refresh()); }

  const workspace = <div className="workspace-switcher">
    <span className="workspace-avatar"><Icon name="workspace" /></span>
    <div><label htmlFor={switcherId}>WORKSPACE</label>
      {options.length > 0 ? <select id={switcherId} value={selected?.id || selectedId || ""} onChange={event => selectWorkspace(event.target.value)}>
        {selectedId && !options.some(o => o.id === selectedId) && <option value={selectedId}>{orgError ? "Selected workspace unavailable" : "Loading selected workspace…"}</option>}
        {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select> : <span className="workspace-name">{data.organizations.status === "ready" ? "No workspace yet" : "Workspace unavailable"}</span>}
    </div>
  </div>;
  const nav = <nav aria-label="Workspace navigation" className="dashboard-nav">
    <p className="nav-caption">WORKSPACE</p>
    {navigation.map(item => <Link key={item.id} href={`/dashboard?view=${item.id}${selected ? `&organizationId=${selected.id}` : ""}`}
      aria-current={current.id === item.id ? "page" : undefined}
      onClick={() => { if (mobileMenu.current) mobileMenu.current.open = false; }}>
      <Icon name={item.icon} /><span>{item.label}</span>{["tasks"].includes(item.id) && <span className="nav-dot" title="Coming soon" />}
    </Link>)}
  </nav>;
  const onboarding = !expired && <>
    {data.profile.status === "missing" && <CreateProfileButton initialName={suggestedName} />}
    <CollectionControls page={orgPages} label="organizations" />
    {orgError && <p role="alert">The linked workspace is unavailable. Refresh to try again.</p>}
    {profile && orgPages.data?.totalCount === 0 && <CreateOrganizationButton />}
  </>;

  return <div className={current.id === "messages" ? "dashboard dashboard--workspace dashboard--messages" : "dashboard dashboard--workspace"}>
    <a className="dashboard-skip" href="#workspace-main">Skip to content</a>
    <aside className="dashboard-sidebar">
      <Link className="dashboard-brand" href="/dashboard"><span className="brand-symbol" aria-hidden="true">P</span>ProjectFlow<span className="brand-beta">BETA</span></Link>
      {workspace}{nav}
      <div className="sidebar-bottom"><div className="sidebar-note"><span className="status-dot" />A clearer place to make progress.</div>
        <div className="sidebar-account"><span className="account-avatar">{initials}</span><div><strong>{profile?.fullName || "Your account"}</strong><span>{email}</span></div></div>
      </div>
    </aside>
    <div className="dashboard-workspace">
      <header className="dashboard-topbar">
        <details className="mobile-navigation" ref={mobileMenu} onKeyDown={event => { if (event.key === "Escape" && mobileMenu.current) { mobileMenu.current.open = false; mobileMenu.current.querySelector("summary")?.focus(); } }}>
          <summary aria-label="Toggle workspace navigation"><Icon name="menu" /></summary><div className="mobile-navigation-panel">{nav}</div>
        </details>
        <div className="dashboard-breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{current.label}</strong></div>
        <div className="topbar-actions"><TopbarClock />{selected && !expired && <NotificationBell key={`${selected.id}-${profile?.id || "unknown"}`} organizationId={selected.id} currentUserId={profile?.id||undefined} />}<span className="private-badge"><span className="status-dot" />Authenticated</span><LogoutButton /></div>
      </header>
      <main id="workspace-main" className="dashboard-main" tabIndex={-1}>
        <div className="mobile-workspace">{/* Native select remains keyboard accessible on mobile. */}
          <label htmlFor={`${switcherId}-mobile`}>Workspace</label>
          <select id={`${switcherId}-mobile`} value={selected?.id || selectedId || ""} disabled={!options.length} onChange={event => selectWorkspace(event.target.value)}>
            {!options.length && <option value="">{data.organizations.status === "ready" ? "No workspace yet" : "Workspace unavailable"}</option>}
            {selectedId && !options.some(o => o.id === selectedId) && <option value={selectedId}>{orgError ? "Selected workspace unavailable" : "Loading selected workspace…"}</option>}
        {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        {current.id !== "messages" && <WorkspaceHeader title={current.label} context={selected?.name||"Your workspace"} actions={current.id === "team"&&selected?undefined:<button className="dashboard-button subtle" onClick={refresh} disabled={refreshing} aria-label="Refresh workspace data">{refreshing?"Refreshing…":"↻ Refresh"}</button>}/>}
        <div className={current.id === "messages" ? "workspace-route-body workspace-route-body--messages" : "workspace-route-body"}>
        {expired ? <section className="dashboard-alert" role="alert"><h2>Your session needs a refresh</h2><p>Your session could not be verified. Sign in again to load your profile and workspaces.</p><Link className="dashboard-button" href="/login">Sign in again <Icon name="arrow" size={16} /></Link></section> : <>
          {hasError && <section className="dashboard-alert" role="alert"><h2>Some workspace details couldn’t load</h2><p>Your profile or organization list is temporarily unavailable. Check your connection and refresh to try again.</p></section>}
          {onboarding}
          {current.id === "overview" ? <WorkspaceOverview organization={selected} organizationCount={orgPages.data?.totalCount??null} revision={projectsVersion}/> : current.id === "projects" ? (selected ? <ProjectsPanel key={`${selected.id}-${projectsVersion}`} organization={selected} currentUserId={profile?.id || null} initialProjectId={selected.id === initialOrganizationId ? initialProjectId : undefined} initialTaskId={selected.id === initialOrganizationId ? initialTaskId : undefined} /> : <section className="dashboard-card feature-placeholder"><div className="empty-icon"><Icon name="projects" size={32} /></div><h2>{data.organizations.status === "error" ? "Workspace unavailable" : "Choose a home for your projects."}</h2><p>{data.organizations.status === "error" ? "Refresh your workspace to try again." : "Create an organization using the setup form above. Your projects will live inside it."}</p></section>) : current.id === "messages" ? (selected ? <MessagesPanel key={`${selected.id}-${projectsVersion}`} organization={selected} currentUserId={sessionUserId || profile?.id || null} /> : <section className="dashboard-card"><h2>Choose a workspace</h2><p className="muted-copy">Create or join an organization to use messages.</p></section>) : current.id === "team" ? (selected ? <TeamPanel key={selected.id} organization={selected} currentUserId={profile?.id || null} /> : <section className="dashboard-card"><h2>Choose a workspace</h2><p className="muted-copy">Create or join an organization to see your team.</p></section>) : current.id === "tasks" ? (selected ? <MyTasksPanel organization={selected} userId={sessionUserId || profile?.id || null} refreshVersion={projectsVersion}/> : <section className="workspace-empty"><h2>Choose a workspace</h2><p>Select an organization to see your assigned tasks.</p></section>) : current.id === "settings" ? <><WorkspaceSectionNavigation items={[{id:"appearance",label:"Appearance"},{id:"profile-settings",label:"Profile"},{id:"workspace-settings",label:"Workspace"}]}/><div className="settings-grid"><AppearanceSetting />
            <section id="profile-settings" className="dashboard-card"><span className="section-overline">PERSONAL</span><h2>Your profile</h2><dl className="settings-facts"><div><dt>Full name</dt><dd>{profile?.fullName || (data.profile.status === "missing" ? "Not created yet" : "Unavailable")}</dd></div><div><dt>Email</dt><dd>{email}</dd></div></dl><p className="muted-copy">Profile editing is coming in a future phase.</p></section>
            {profile && data.organizations.status === "ready" && organizations.length > 0 && <CreateOrganizationButton />}
            <section id="workspace-settings" className="dashboard-card"><span className="section-overline">WORKSPACE</span><h2>Built on membership</h2><p className="muted-copy">Only organizations you belong to appear in your workspace list. Manage members and invitations from Team.</p></section>
          </div></> : <section className="dashboard-card feature-placeholder workspace-task-placeholder"><span className="coming-badge">Coming soon</span><div className="empty-icon"><Icon name={current.icon} size={32} /></div><h2>A space for your work.</h2><p>{descriptions[current.id]}</p><Link className="dashboard-button subtle" href="/dashboard">Back to overview <Icon name="arrow" size={16} /></Link></section>}
        </>}
        </div>
      </main>
    </div>
  </div>;
}
