"use client";
import { useEffect, useId, useRef, useState } from "react";
import { canManageProjects } from "@/lib/projects";
import { buildTaskPatch, canMoveTask, parseTask, TASK_STATUSES, TASK_PRIORITIES, TASK_STATUS_LABELS, taskError, validateTaskInput,
  type Task, type Member, type TaskDraft } from "@/lib/tasks";
import { TaskDiscussion } from "./task-discussion";
import { WorkspaceDialog } from "./workspace-dialog";

type Props = { organizationId: string; projectId: string; taskId?: string; role: unknown; userId: string | null;
  members: Member[] | null; onClose: () => void; onSaved: (task: Task) => void; onForbidden: () => void };
export function TaskDialog(props: Props) {
  const [task, setTask] = useState<Task | null>(null);
  const [loading, setLoading] = useState(!!props.taskId);
  const [error, setError] = useState<number | null>(null);
  const [pending, setPending] = useState(false);
  const [discussionPending, setDiscussionPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!props.taskId) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/organizations/${props.organizationId}/projects/${props.projectId}/tasks/${props.taskId}`, { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!response.ok) { setError(response.status); setLoading(false); return; }
        const task = parseTask(await response.json(), props.organizationId, props.projectId, props.taskId);
        if (!controller.signal.aborted) { setTask(task); setError(task ? null : 502); setLoading(false); }
      } catch { if (!controller.signal.aborted) { setError(502); setLoading(false); } }
    }
    void load(); return () => controller.abort();
  }, [props.organizationId, props.projectId, props.taskId, attempt]);
  return <WorkspaceDialog title={props.taskId ? "Task details" : "New task"} eyebrow="PROJECTFLOW / TASKS" closeLabel="Close task dialog" pending={pending || discussionPending} onClose={props.onClose}>
    {loading ? <p className="project-loading" role="status">Loading task…</p> : error ? <div className="project-error" role="alert">{taskError(error)}{error === 401 ? <a className="quiet-link" href="/login">Sign in again</a> : <button className="dashboard-button subtle" onClick={() => { setError(null); setLoading(true); setAttempt(value => value + 1); }}>Try again</button>}</div> : <><fieldset className="task-detail-fields" disabled={discussionPending}><TaskForm {...props} task={task} onPending={setPending} /></fieldset>{task && <fieldset className="task-detail-fields" disabled={pending}><TaskDiscussion key={task.id} organizationId={props.organizationId} projectId={props.projectId} taskId={task.id} userId={props.userId} members={props.members} onPending={setDiscussionPending} /></fieldset>}</>}
  </WorkspaceDialog>;
}
function TaskForm({ task, onPending, ...props }: Props & { task: Task | null; onPending: (pending: boolean) => void }) {
  const id = useId();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ status?: number; message: string } | null>(null);
  const [denied, setDenied] = useState(false);
  const [draft, setDraft] = useState<TaskDraft>({ title: task?.title || "", description: task?.description || "", status: task?.status || "BACKLOG", priority: task?.priority || "MEDIUM", dueDate: task?.dueDate || "", assigneeId: task?.assigneeId || "" });
  const manager = canManageProjects(props.role) && !denied;
  const canStatus = !denied && (manager || (!!task && canMoveTask(task, props.role, props.userId)));
  const changed = task ? Object.keys(manager ? buildTaskPatch(task, draft) : task.status !== draft.status ? { status: draft.status } : {}).length > 0 : !!draft.title.trim();
  function field<K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) { setDraft(previous => ({ ...previous, [key]: value })); }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (inFlight.current || !canStatus || !changed) return;
    const body = task ? manager ? buildTaskPatch(task, draft) : { status: draft.status }
      : { ...draft, description: draft.description || null, dueDate: draft.dueDate || null, assigneeId: draft.assigneeId || null };
    const input = validateTaskInput(body, !task);
    if (!input) { setError({ message: "Enter a title (1–150 characters), description up to 5,000 characters, and valid task fields." }); return; }
    inFlight.current = true; setPending(true); onPending(true); setError(null);
    try {
      const response = await fetch(`/api/organizations/${props.organizationId}/projects/${props.projectId}/tasks${task ? `/${task.id}` : ""}`, {
        method: task ? "PATCH" : "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), cache: "no-store",
      });
      if (!response.ok) {
        setError({ status: response.status, message: taskError(response.status) });
        if (response.status === 403) { setDenied(true); props.onForbidden(); }
        return;
      }
      const result = parseTask(await response.json(), props.organizationId, props.projectId, task?.id);
      if (!result) { setError({ message: taskError(502) }); return; }
      props.onSaved(result);
    } catch { setError({ message: taskError(502) }); }
    finally { inFlight.current = false; setPending(false); onPending(false); }
  }
  return <form className="project-form task-form" onSubmit={submit} aria-busy={pending}>
    {!manager && <p className="projects-access-note">{canStatus ? "Assigned to you · You can update this task’s status." : "Read-only · Only managers or the assigned member can move this task."}</p>}
    <label htmlFor={`${id}-title`}>Title</label><input id={`${id}-title`} value={draft.title} maxLength={150} required autoFocus disabled={pending || !manager} onChange={event => field("title", event.target.value)} placeholder="What needs to happen?" />
    <label htmlFor={`${id}-description`}>Description <span className="optional-label">Optional</span></label><textarea id={`${id}-description`} rows={4} maxLength={5000} disabled={pending || !manager} value={draft.description} onChange={event => field("description", event.target.value)} placeholder="Add context, outcomes, or useful details" />
    <div className="task-form-grid"><div><label htmlFor={`${id}-status`}>Status</label><select id={`${id}-status`} value={draft.status} disabled={pending || !canStatus} onChange={event => field("status", event.target.value as TaskDraft["status"])}>{TASK_STATUSES.map(status => <option key={status} value={status}>{TASK_STATUS_LABELS[status]}</option>)}</select></div>
      <div><label htmlFor={`${id}-priority`}>Priority</label><select id={`${id}-priority`} value={draft.priority} disabled={pending || !manager} onChange={event => field("priority", event.target.value as TaskDraft["priority"])}>{TASK_PRIORITIES.map(priority => <option key={priority} value={priority}>{priority.charAt(0) + priority.slice(1).toLowerCase()}</option>)}</select></div>
      <div><label htmlFor={`${id}-due`}>Due date <span className="optional-label">Optional</span></label><input type="date" id={`${id}-due`} value={draft.dueDate} min="0001-01-01" max="9999-12-31" disabled={pending || !manager} onChange={event => field("dueDate", event.target.value)} /></div>
      <div><label htmlFor={`${id}-assignee`}>Assignee</label><select id={`${id}-assignee`} value={draft.assigneeId} disabled={pending || !manager || props.members === null} onChange={event => field("assigneeId", event.target.value)}><option value="">Unassigned</option>{props.members?.map(member => <option key={member.id} value={member.id}>{member.fullName}</option>)}{draft.assigneeId && !props.members?.some(member => member.id === draft.assigneeId) && <option value={draft.assigneeId}>Current assignee</option>}</select></div></div>
    {props.members === null && <p className="input-hint">Member list unavailable. Assignment is unchanged; retry loading the board to select a member.</p>}
    {task && <dl className="task-audit"><div><dt>Created</dt><dd>{new Date(task.createdAt).toISOString().replace("T", " ").slice(0, 16)} UTC</dd></div><div><dt>Updated</dt><dd>{new Date(task.updatedAt).toISOString().replace("T", " ").slice(0, 16)} UTC</dd></div></dl>}
    {error && <div className="project-error" role="alert">{error.status && <strong>HTTP {error.status} · </strong>}{error.message}{error.status === 401 && <a href="/login" className="quiet-link">Sign in again</a>}</div>}
    <div className="project-form-footer"><p>Saved to this project only.</p><div className="flex items-center gap-3"><button type="button" className="dashboard-button subtle" disabled={pending} onClick={props.onClose}>{canStatus ? "Cancel" : "Close"}</button>{canStatus && <button className="dashboard-button" disabled={pending || !changed || !draft.title.trim()}>{pending ? "Saving…" : task ? "Save changes" : "Create task"}</button>}</div></div>
  </form>;
}
