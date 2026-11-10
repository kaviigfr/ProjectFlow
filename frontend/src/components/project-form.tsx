"use client";
import { useId, useRef, useState } from "react";
import { buildProjectPatch, parseProject, PROJECT_STATUSES, projectErrorMessage, STATUS_LABELS, validateProjectInput,
  type Project, type ProjectDraft } from "@/lib/projects";

export function ProjectForm({ organizationId, project, onSaved, onPending, onForbidden, onCancel }: {
  organizationId: string; project?: Project; onSaved: (project: Project) => void;
  onPending: (pending: boolean) => void; onForbidden: () => void; onCancel: () => void;
}) {
  const id = useId();
  const inFlight = useRef(false);
  const [draft, setDraft] = useState<ProjectDraft>({ name: project?.name || "", description: project?.description || "", status: project?.status || "PLANNED" });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ status?: number; message: string } | null>(null);
  const patch = project ? buildProjectPatch(project, draft) : null;
  const changed = !patch || Object.keys(patch).length > 0;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const body = project ? buildProjectPatch(project, draft) : { ...draft, description: draft.description || null };
    const input = validateProjectInput(body, project ? "patch" : "create");
    if (!input) { setError({ message: "Enter a project name (1–150 characters), a description up to 5,000 characters, and a valid status." }); return; }
    inFlight.current = true; setPending(true); onPending(true); setError(null);
    try {
      const response = await fetch(`/api/organizations/${organizationId}/projects${project ? `/${project.id}` : ""}`, {
        method: project ? "PATCH" : "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input), cache: "no-store",
      });
      if (!response.ok) {
        setError({ status: response.status, message: projectErrorMessage(response.status) });
        if (response.status === 403) onForbidden();
        return;
      }
      const result = parseProject(await response.json(), organizationId, project?.id);
      if (!result) { setError({ status: 502, message: projectErrorMessage(502) }); return; }
      onSaved(result);
    } catch { setError({ message: projectErrorMessage(502) }); }
    finally { inFlight.current = false; setPending(false); onPending(false); }
  }
  return <form onSubmit={submit} className="project-form" aria-busy={pending}>
    <label htmlFor={`${id}-name`}>Project name <span aria-hidden="true">*</span></label>
    <input id={`${id}-name`} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} autoFocus required maxLength={150} placeholder="Give your next idea a name" disabled={pending} />
    <label htmlFor={`${id}-description`}>Description <span className="optional-label">Optional</span></label>
    <textarea id={`${id}-description`} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} maxLength={5000} rows={5} placeholder="What are we working towards?" disabled={pending} aria-describedby={`${id}-description-hint`} />
    <p id={`${id}-description-hint`} className="input-hint">{draft.description.length.toLocaleString()} / 5,000 characters{project ? " · Leave empty to clear the description." : ""}</p>
    <label htmlFor={`${id}-status`}>Status</label>
    <select id={`${id}-status`} value={draft.status} disabled={pending} onChange={event => setDraft({ ...draft, status: event.target.value as ProjectDraft["status"] })}>
      {PROJECT_STATUSES.map(status => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
    </select>
    {error && <div className="project-error" role="alert">{error.status && <strong>HTTP {error.status} · </strong>}{error.message}{error.status === 401 && <a href="/login" className="quiet-link">Sign in again →</a>}</div>}
    <div className="project-form-footer"><p>Changes are saved to this workspace only.</p><div className="flex items-center gap-3"><button className="dashboard-button subtle" type="button" disabled={pending} onClick={onCancel}>Cancel</button><button className="dashboard-button" type="submit" disabled={pending || !changed || !draft.name.trim()}>{pending ? "Saving…" : project ? "Save changes" : "Create project"}</button></div></div>
  </form>;
}
