"use client";
import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { canManageProjects, parseProject, projectErrorMessage, STATUS_LABELS, type Project } from "@/lib/projects";
import type { Organization } from "@/lib/dashboard-data";
import { DashboardIcon as Icon } from "./dashboard-icon";
import { ProjectForm } from "./project-form";

type Load<T> = { kind: "loading" } | { kind: "ready"; data: T } | { kind: "error"; status: number };
function Status({ project }: { project: Project }) {
  return <span className={`project-status status-${project.status.toLowerCase()}`}><span />{STATUS_LABELS[project.status]}</span>;
}
function date(value: string) { return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value)); }
function ErrorState({ status, retry }: { status: number; retry: () => void }) {
  return <div className="project-error" role="alert"><strong>HTTP {status}</strong><p>{projectErrorMessage(status)}</p>
    {status === 401 ? <a className="dashboard-button subtle" href="/login">Sign in again</a> : <button className="dashboard-button subtle" onClick={retry}>Try again</button>}</div>;
}
function ProjectModal({ title, pending, children, onClose }: { title: string; pending: boolean; children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    dialog?.querySelector<HTMLInputElement>("input")?.focus();
    return () => { dialog?.close(); document.body.style.overflow = overflow; previous?.focus(); };
  }, []);
  return <dialog ref={ref} className="project-dialog" aria-labelledby={id} onClose={event => {
    // StrictMode cleanup queues a native close event before the effect reopens
    // this dialog. Ignore that stale event while the dialog is open again.
    if (!event.currentTarget.open) onClose();
  }} onCancel={event => { if (pending) event.preventDefault(); }}>
    <header className="project-dialog-header"><div><p className="section-overline">PROJECTFLOW / PROJECTS</p><h2 id={id}>{title}</h2></div><button className="dialog-close" type="button" aria-label="Close project dialog" disabled={pending} onClick={() => ref.current?.close()}>×</button></header>
    {children}
  </dialog>;
}
function ProjectDetail({ organizationId, projectId, canEdit, onSaved, onClose, onForbidden }: {
  organizationId: string; projectId: string; canEdit: boolean; onSaved: (project: Project) => void; onClose: () => void; onForbidden: () => void;
}) {
  const [state, setState] = useState<Load<Project>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/organizations/${organizationId}/projects/${projectId}`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) { if (!controller.signal.aborted) setState({ kind: "error", status: response.status }); return; }
        const project = parseProject(await response.json(), organizationId, projectId);
        if (!controller.signal.aborted) setState(project ? { kind: "ready", data: project } : { kind: "error", status: 502 });
      } catch { if (!controller.signal.aborted) setState({ kind: "error", status: 502 }); }
    }
    void load(); return () => controller.abort();
  }, [organizationId, projectId, attempt]);
  const project = state.kind === "ready" ? state.data : null;
  return <ProjectModal title={editing ? "Edit project" : "Project details"} pending={pending} onClose={onClose}>
    {state.kind === "loading" && <div className="project-loading" role="status">Loading project details…</div>}
    {state.kind === "error" && <ErrorState status={state.status} retry={() => { setState({ kind: "loading" }); setAttempt(value => value + 1); }} />}
    {project && (editing && canEdit ? <ProjectForm organizationId={organizationId} project={project} onPending={setPending} onCancel={() => setEditing(false)} onSaved={onSaved} onForbidden={onForbidden} /> : <div className="project-detail">
      <Status project={project} /><h3>{project.name}</h3><p className="project-description">{project.description || "No description added."}</p>
      <dl><div><dt>Created</dt><dd>{date(project.createdAt)} UTC</dd></div><div><dt>Last updated</dt><dd>{date(project.updatedAt)} UTC</dd></div><div><dt>Created by · user ID</dt><dd className="project-identifier">{project.createdBy}</dd></div><div><dt>Project ID</dt><dd className="project-identifier">{project.id}</dd></div></dl>
      {canEdit ? <button className="dashboard-button" onClick={() => setEditing(true)}>Edit project <Icon name="arrow" size={16} /></button> : <p className="muted-copy">Read-only access. An organization OWNER or ADMIN can edit this project.</p>}
    </div>)}
  </ProjectModal>;
}

/** Parent keys this component by organization so lists, dialogs and in-flight results never cross workspaces. */
export function ProjectsPanel({ organization }: { organization: Organization }) {
  const router = useRouter();
  const [state, setState] = useState<Load<Project[]>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<"new" | string | null>(null);
  const [pending, setPending] = useState(false);
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState("");
  const canEdit = canManageProjects(organization.membershipRole) && !denied;
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/organizations/${organization.id}/projects`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) { if (!controller.signal.aborted) setState({ kind: "error", status: response.status }); return; }
        const data: unknown = await response.json();
        const projects = Array.isArray(data) ? data.map(value => parseProject(value, organization.id)) : null;
        if (!controller.signal.aborted) setState(projects && projects.every((value): value is Project => value !== null) ? { kind: "ready", data: projects } : { kind: "error", status: 502 });
      } catch { if (!controller.signal.aborted) setState({ kind: "error", status: 502 }); }
    }
    void load(); return () => controller.abort();
  }, [organization.id, attempt]);
  function reload() { setState({ kind: "loading" }); setNotice(""); setAttempt(value => value + 1); }
  function forbidden() { setDenied(true); router.refresh(); }
  function saved(project: Project) {
    setState(previous => previous.kind === "ready" ? { kind: "ready", data: previous.data.some(item => item.id === project.id)
      ? previous.data.map(item => item.id === project.id ? project : item) : [...previous.data, project] } : previous);
    setNotice(dialog === "new" ? "Project created successfully." : "Project changes saved.");
    setDialog(null);
  }
  return <section className="projects-view" aria-label={`Projects in ${organization.name}`}>
    <div className="projects-toolbar"><div><span className="section-overline">{organization.name}</span><h2>Ideas into momentum.</h2><p>Your workspace projects, all in one place.</p></div>
      {canEdit && state.kind === "ready" && <button className="dashboard-button" onClick={() => setDialog("new")}><span aria-hidden="true">＋</span> New Project</button>}
    </div>
    {!canEdit && <p className="projects-access-note">{denied ? "Your write permission has changed. Refresh to load your current role." : organization.membershipRole ? "Read-only · Organization members can browse projects. OWNER and ADMIN manage them." : "Role information is unavailable. Refresh your workspace to load permissions; editing is disabled."}</p>}
    <p className="form-success" role="status">{notice}</p>
    {state.kind === "loading" && <div className="project-list-skeleton" aria-busy="true"><span role="status">Loading projects…</span>{[0, 1, 2].map(key => <div key={key}><i /><i /></div>)}</div>}
    {state.kind === "error" && <ErrorState status={state.status} retry={reload} />}
    {state.kind === "ready" && (state.data.length === 0 ? <div className="dashboard-card projects-empty"><div className="empty-icon"><Icon name="projects" size={32} /></div><span className="section-overline">A FRESH CANVAS</span><h3>Your next chapter starts here.</h3><p>No projects in this workspace yet. {canEdit ? "Create the first one and give your next idea a place to grow." : "Projects will appear here when an OWNER or ADMIN creates one."}</p>{canEdit && <button className="dashboard-button" onClick={() => setDialog("new")}>Create your first project <Icon name="arrow" size={16} /></button>}</div> : <div className="project-list">
      <div className="project-list-heading"><span>{state.data.length} {state.data.length === 1 ? "project" : "projects"}</span><span>Updated · UTC</span></div>
      {state.data.map(project => <button className="project-row" key={project.id} onClick={() => setDialog(project.id)} aria-label={`Open ${project.name}`}><span className="project-row-icon"><Icon name="projects" size={20} /></span><span className="project-row-main"><strong>{project.name}</strong><span>{project.description || "No description added"}</span></span><Status project={project} /><time dateTime={project.updatedAt}>{date(project.updatedAt)}</time><span className="project-row-arrow"><Icon name="arrow" size={16} /></span></button>)}
    </div>)}
    {dialog === "new" && canEdit && <ProjectModal title="New project" pending={pending} onClose={() => setDialog(null)}><ProjectForm organizationId={organization.id} onPending={setPending} onCancel={() => setDialog(null)} onSaved={saved} onForbidden={forbidden} /></ProjectModal>}
    {dialog && dialog !== "new" && <ProjectDetail key={dialog} organizationId={organization.id} projectId={dialog} canEdit={canEdit} onClose={() => setDialog(null)} onSaved={saved} onForbidden={forbidden} />}
  </section>;
}
