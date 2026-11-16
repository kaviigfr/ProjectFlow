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
import { AppearanceSetting } from "./appearance-setting";
import { ProjectsPanel } from "./projects-panel";
import { TopbarClock } from "./topbar-clock";

const navigation = [
  { id: "overview", label: "Overview", icon: "overview" },
  { id: "projects", label: "Projects", icon: "projects" },
  { id: "tasks", label: "My Tasks", icon: "tasks" },
  { id: "team", label: "Team", icon: "team" },
  { id: "settings", label: "Settings", icon: "settings" },
];
const descriptions: Record<string, string> = {
  tasks: "A little more focus, a little less noise. Your assigned work will live here when task management arrives.",
  team: "Good work happens together. A member directory and team invitations are coming in a future phase.",
};

type Props = { data: DashboardData; email: string; suggestedName: string; expired: boolean; view: string; initialOrganizationId?: string; initialProjectId?: string; initialTaskId?: string };
export function DashboardShell({ data, email, suggestedName, expired, view, initialOrganizationId = "", initialProjectId, initialTaskId }: Props) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [selectedId, setSelectedId] = useState(initialOrganizationId);
  const [projectsVersion, setProjectsVersion] = useState(0);
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const switcherId = useId();
  const { pages: orgPages, organizations, options, error: orgError } = useOrganizationPages(data.organizations, selectedId, projectsVersion);
  const selected = options.find(item => item.id === selectedId) || (!selectedId ? organizations[0] : undefined);
  const current = navigation.find(item => item.id === view) || navigation[0];
  const profile = data.profile.status === "ready" ? data.profile.data : null;
  const name = profile?.fullName || "Your workspace";
  const initials = (profile?.fullName || email).split(/\s+/).map(part => part[0]).slice(0, 2).join("").toUpperCase();
  const hasError = data.profile.status === "error" || data.organizations.status === "error";
  function refresh() { setProjectsVersion(value => value + 1); startRefresh(() => router.refresh()); }

  const workspace = <div className="workspace-switcher">
    <span className="workspace-avatar"><Icon name="workspace" /></span>
    <div><label htmlFor={switcherId}>WORKSPACE</label>
      {options.length > 0 ? <select id={switcherId} value={selected?.id || selectedId || ""} onChange={event => setSelectedId(event.target.value)}>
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

  return <div className="dashboard">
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
        <div className="topbar-actions"><TopbarClock />{selected && !expired && <NotificationBell key={`${selected.id}-${profile?.id || "unknown"}`} organizationId={selected.id} />}<span className="private-badge"><span className="status-dot" />Authenticated</span><LogoutButton /></div>
      </header>
      <main id="workspace-main" className="dashboard-main" tabIndex={-1}>
        <div className="mobile-workspace">{/* Native select remains keyboard accessible on mobile. */}
          <label htmlFor={`${switcherId}-mobile`}>Workspace</label>
          <select id={`${switcherId}-mobile`} value={selected?.id || selectedId || ""} disabled={!options.length} onChange={event => setSelectedId(event.target.value)}>
            {!options.length && <option value="">{data.organizations.status === "ready" ? "No workspace yet" : "Workspace unavailable"}</option>}
            {selectedId && !options.some(o => o.id === selectedId) && <option value={selectedId}>{orgError ? "Selected workspace unavailable" : "Loading selected workspace…"}</option>}
        {options.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="page-heading"><div><p className="dashboard-eyebrow">YOUR SPACE TO MOVE FORWARD</p><h1>{current.label}</h1><p>{current.id === "overview" ? "The essentials, without the noise. Make room for what comes next." : `Your ${current.label.toLowerCase()}, thoughtfully organized.`}</p></div>
          <button className="dashboard-button subtle" onClick={refresh} disabled={refreshing} aria-label="Refresh workspace data">{refreshing ? "Refreshing…" : "↻ Refresh"}</button>
        </div>
        {expired ? <section className="dashboard-alert" role="alert"><h2>Your session needs a refresh</h2><p>Your session could not be verified. Sign in again to load your profile and workspaces.</p><Link className="dashboard-button" href="/login">Sign in again <Icon name="arrow" size={16} /></Link></section> : <>
          {hasError && <section className="dashboard-alert" role="alert"><h2>Some workspace details couldn’t load</h2><p>Your profile or organization list is temporarily unavailable. Check your connection and refresh to try again.</p></section>}
          {onboarding}
          {current.id === "overview" ? <>
            <section className="overview-welcome">
              <div className="welcome-content"><span className="welcome-tag"><Icon name="spark" size={14} />A little clarity goes a long way</span>
                <h2>Good work starts<br />with a clear space.</h2>
                <p>{profile ? `Welcome, ${name}.` : "Welcome to ProjectFlow."} {selected ? `You're in ${selected.name}.` : "Set up your profile and workspace to make yourself at home."}</p>
                <Link className="dashboard-button" href="/dashboard?view=projects">Explore your workspace <Icon name="arrow" size={16} /></Link>
              </div>
              <div className="welcome-art" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" /><div className="art-core"><Icon name="spark" size={40} /></div><span className="art-star star-one">✦</span><span className="art-star star-two">✦</span><span className="art-dot" /></div>
            </section>
            <div className="overview-columns"><section className="dashboard-card projects-card"><div className="card-heading"><div><span className="section-overline">THE BIG PICTURE</span><h2>Projects</h2></div><span className="coming-badge">Workspace projects</span></div>
              <div className="dashboard-empty"><div className="empty-icon"><Icon name="projects" size={28} /></div><h3>A place for ideas to move forward.</h3><p>Browse your workspace projects, follow their status, and keep the important details in one place.</p><Link href="/dashboard?view=projects" className="quiet-link">Open projects <Icon name="arrow" size={15} /></Link></div>
              <div className="card-footer"><span className="status-dot muted" />Projects are scoped to your selected workspace.</div>
            </section>
            <section className="dashboard-card workspace-card"><div className="card-heading"><div><span className="section-overline">CONNECTED TO YOU</span><h2>Your workspace</h2></div><Icon name="workspace" /></div>
              <div className="workspace-identity"><span className="large-workspace-avatar"><Icon name="workspace" size={25} /></span><h3>{selected?.name || (data.organizations.status === "error" ? "Unable to load workspace" : "A fresh start")}</h3><p>{selected ? selected.slug : "Your organization will appear here after setup."}</p></div>
              <dl className="workspace-facts"><div><dt>Application profile</dt><dd>{profile ? <><span className="status-dot" />Ready</> : data.profile.status === "missing" ? "Not created" : "Unavailable"}</dd></div><div><dt>Organizations</dt><dd>{orgPages.data ? orgPages.data.totalCount : "Unavailable"}</dd></div>{selected && <div><dt>Membership</dt><dd>{selected.membershipRole || "Verified"}</dd></div>}</dl>
              <Link href="/dashboard?view=settings" className="quiet-link">Workspace settings <Icon name="arrow" size={15} /></Link>
            </section></div>
            <section className="dashboard-card focus-card"><div className="focus-icon"><Icon name="tasks" size={23} /></div><div><h2>A calmer way to focus.</h2><p>Assigned tasks and personal priorities will have a home here.</p></div><span className="coming-badge">Coming soon</span></section>
          </> : current.id === "projects" ? (selected ? <ProjectsPanel key={`${selected.id}-${projectsVersion}`} organization={selected} currentUserId={profile?.id || null} initialProjectId={selected.id === initialOrganizationId ? initialProjectId : undefined} initialTaskId={selected.id === initialOrganizationId ? initialTaskId : undefined} /> : <section className="dashboard-card feature-placeholder"><div className="empty-icon"><Icon name="projects" size={32} /></div><h2>{data.organizations.status === "error" ? "Workspace unavailable" : "Choose a home for your projects."}</h2><p>{data.organizations.status === "error" ? "Refresh your workspace to try again." : "Create an organization using the setup form above. Your projects will live inside it."}</p></section>) : current.id === "team" ? (selected ? <TeamPanel key={selected.id} organization={selected} currentUserId={profile?.id || null} /> : <section className="dashboard-card"><h2>Choose a workspace</h2><p className="muted-copy">Create or join an organization to see your team.</p></section>) : current.id === "settings" ? <div className="settings-grid"><AppearanceSetting />
            <section className="dashboard-card"><span className="section-overline">PERSONAL</span><h2>Your profile</h2><dl className="settings-facts"><div><dt>Full name</dt><dd>{profile?.fullName || (data.profile.status === "missing" ? "Not created yet" : "Unavailable")}</dd></div><div><dt>Email</dt><dd>{email}</dd></div></dl><p className="muted-copy">Profile editing is coming in a future phase.</p></section>
            {profile && data.organizations.status === "ready" && organizations.length > 0 && <CreateOrganizationButton />}
            <section className="dashboard-card"><span className="section-overline">WORKSPACE</span><h2>Built on membership</h2><p className="muted-copy">Only organizations you belong to appear in your workspace list. Manage members and invitations from Team.</p></section>
          </div> : <section className="dashboard-card feature-placeholder"><span className="coming-badge">Coming soon</span><div className="empty-icon"><Icon name={current.icon} size={32} /></div><h2>{current.id === "projects" ? "Give your ideas a place to grow." : current.id === "tasks" ? "Your next step, in focus." : "A space for your people."}</h2><p>{descriptions[current.id]}</p><Link className="dashboard-button subtle" href="/dashboard">Back to overview <Icon name="arrow" size={16} /></Link></section>}
        </>}
        <footer className="dashboard-footer"><span>ProjectFlow <span aria-hidden="true">/</span> A little more clarity.</span><span>A space for what comes next.</span></footer>
      </main>
    </div>
  </div>;
}
