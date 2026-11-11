"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { canManageProjects, isUuid, type Project } from "@/lib/projects";
import type { Organization } from "@/lib/dashboard-data";
import { canMoveTask, parseTask, parseMembers, TASK_STATUSES, TASK_STATUS_LABELS, taskError, type Task, type Member, type TaskStatus } from "@/lib/tasks";
import { SprintPlanning } from "./sprint-planning";
import { TaskDialog } from "./task-dialog";

type Loaded = { kind: "loading" } | { kind: "error"; status: number } | { kind: "ready"; tasks: Task[] };
export function TaskBoard({ organization, project, currentUserId, onBack, onProjectDetails, initialTaskId }: {
  organization: Organization; project: Project; currentUserId: string | null; onBack: () => void; onProjectDetails: () => void; initialTaskId?: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<Loaded>({ kind: "loading" });
  const [members, setMembers] = useState<Member[] | null>(null);
  const [memberError, setMemberError] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<string | null>(initialTaskId && isUuid(initialTaskId) ? initialTaskId : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("all");
  const [activeSprintId, setActiveSprintId] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<number | null>(null);
  const mutation = useRef(false);
  const alive = useRef(true);
  const manager = canManageProjects(organization.membershipRole) && !denied && memberError !== 401;
  const role = denied || memberError === 401 ? null : organization.membershipRole;
  const base = `/api/organizations/${organization.id}/projects/${project.id}/tasks`;
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    async function load() {
      const [tasksResult, membersResult] = await Promise.allSettled([
        fetch(base, { cache: "no-store", signal: controller.signal }).then(async response => {
          if (!response.ok) return { kind: "error" as const, status: response.status };
          const data: unknown = await response.json();
          const tasks = Array.isArray(data) ? data.map(value => parseTask(value, organization.id, project.id)) : null;
          return tasks && tasks.every((task): task is Task => task !== null) ? { kind: "ready" as const, tasks } : { kind: "error" as const, status: 502 };
        }),
        fetch(`/api/organizations/${organization.id}/members`, { cache: "no-store", signal: controller.signal }).then(async response => {
          if (!response.ok) return { error: response.status, members: null };
          const members = parseMembers(await response.json()); return { error: members ? null : 502, members };
        }),
      ]);
      if (controller.signal.aborted) return;
      setState(tasksResult.status === "fulfilled" ? tasksResult.value : { kind: "error", status: 502 });
      setMembers(membersResult.status === "fulfilled" ? membersResult.value.members : null);
      setMemberError(membersResult.status === "fulfilled" ? membersResult.value.error : 502);
    }
    void load();
    return () => { alive.current = false; controller.abort(); };
  }, [base, organization.id, project.id, attempt]);
  function refresh() { setState({ kind: "loading" }); setDialog(null); setMoveError(null); setDenied(false); setAttempt(value => value + 1); }
  function forbidden() { setDenied(true); router.refresh(); }
  function saved(task: Task) {
    if (!alive.current) return;
    setState(previous => previous.kind === "ready" ? { kind: "ready", tasks: previous.tasks.some(item => item.id === task.id)
      ? previous.tasks.map(item => item.id === task.id ? task : item) : [...previous.tasks, task] } : previous);
    setDialog(null); setNotice(dialog === "new" && filter !== "all" && filter !== "backlog" ? "Task saved to the product backlog. Assign it to a sprint from planning." : "Task saved.");
  }
  async function move(task: Task, status: TaskStatus) {
    if (mutation.current || task.status === status || !canMoveTask(task, role, currentUserId)) return;
    mutation.current = true; setBusy(task.id); setMoveError(null); setNotice("Saving task status…");
    try {
      const response = await fetch(`${base}/${task.id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }), cache: "no-store" });
      if (!alive.current) return;
      if (!response.ok) { setMoveError(response.status); setNotice(""); if (response.status === 403) forbidden(); return; }
      const result = parseTask(await response.json(), organization.id, project.id, task.id);
      if (!alive.current) return;
      if (!result) { setMoveError(502); setNotice(""); return; }
      setState(previous => previous.kind === "ready" ? { kind: "ready", tasks: previous.tasks.map(item => item.id === result.id ? result : item) } : previous);
      setNotice(`Task moved to ${TASK_STATUS_LABELS[result.status]}.`);
    } catch { if (alive.current) { setMoveError(502); setNotice(""); } }
    finally { mutation.current = false; if (alive.current) setBusy(null); }
  }
  function drop(event: React.DragEvent, status: TaskStatus) {
    event.preventDefault();
    try {
      const payload = JSON.parse(event.dataTransfer.getData("application/x-projectflow-task"));
      if (payload.organizationId !== organization.id || payload.projectId !== project.id || state.kind !== "ready") return;
      const task = state.tasks.find(task => task.id === payload.taskId); if (task) void move(task, status);
    } catch { /* Ignore unrelated or malformed drags. */ }
  }
  return <section className="task-board-view" aria-label={`Task board for ${project.name}`}>
    <button className="quiet-link" onClick={onBack}>← All projects</button>
    <div className="projects-toolbar task-board-toolbar"><div><span className="section-overline">{organization.name} / PROJECT</span><h2>{project.name}</h2><p>{project.description || "A clear view of your project’s next steps."}</p></div><div className="board-actions"><button className="dashboard-button subtle" onClick={onProjectDetails}>Project details</button><button className="dashboard-button subtle" onClick={refresh} disabled={!!busy}>Refresh board</button>{manager && state.kind === "ready" && <button className="dashboard-button" onClick={() => setDialog("new")}>＋ New Task</button>}</div></div>
    {state.kind === "ready" && <SprintPlanning organizationId={organization.id} projectId={project.id} tasks={state.tasks} members={members} manager={manager} filter={filter} onFilter={setFilter} onOpenTask={task => setDialog(task.id)} onTaskChanged={task => setState(old => old.kind === "ready" ? { kind: "ready", tasks: old.tasks.map(item => item.id === task.id ? task : item) } : old)} onChanged={message => { setNotice(message); setState({ kind: "loading" }); setAttempt(n => n + 1); }} onActiveSprint={setActiveSprintId} onRefresh={refresh} />}
    {state.kind === "ready" && <p className="board-guidance">{manager ? "Create, assign, and move tasks. Drag cards or use the status controls." : "Browse all tasks. Members can move only tasks assigned to them using drag-and-drop or the status controls."} {!organization.membershipRole && "Role unavailable; changes are disabled."}</p>}
    {memberError && <div className="projects-access-note" role="status">{memberError === 401 ? taskError(401) : "The member list couldn’t load. Assignment controls are disabled; task data remains available."}{memberError === 401 && <a className="quiet-link" href="/login">Sign in again</a>}</div>}
    <p className="form-success" role="status" aria-live="polite">{notice}</p>
    {moveError && <div className="project-error" role="alert"><strong>HTTP {moveError} · </strong>{taskError(moveError)}{moveError === 401 && <a className="quiet-link" href="/login">Sign in again</a>}</div>}
    {denied && <p className="projects-access-note">Write access has changed. Refresh the board and workspace before trying again.</p>}
    {state.kind === "loading" && <div className="project-list-skeleton" role="status" aria-busy="true">Loading task board…{TASK_STATUSES.map(status => <div key={status}><i /><i /></div>)}</div>}
    {state.kind === "error" && <div className="project-error" role="alert"><strong>HTTP {state.status}</strong><p>{taskError(state.status)}</p>{state.status === 401 ? <a className="dashboard-button subtle" href="/login">Sign in again</a> : <button className="dashboard-button subtle" onClick={refresh}>Try again</button>}</div>}
    {state.kind === "ready" && <div className="kanban-board" aria-label="Task status columns">{TASK_STATUSES.map(status => {
      const tasks = state.tasks.filter(task => task.status === status && (filter === "all" || (filter === "backlog" ? !task.sprintId : (filter === "active" ? activeSprintId !== null && task.sprintId === activeSprintId : task.sprintId === filter))));
      return <section className={`kanban-column column-${status.toLowerCase()}`} key={status} aria-label={TASK_STATUS_LABELS[status]} onDragOver={event => { if (event.dataTransfer.types.includes("application/x-projectflow-task")) event.preventDefault(); }} onDrop={event => drop(event, status)}>
        <header><span className="column-dot" /><h3>{TASK_STATUS_LABELS[status]}</h3><span className="column-count">{tasks.length}</span></header>
        <div className="kanban-cards">{tasks.length === 0 && <p className="column-empty">No tasks here yet.</p>}{tasks.map(task => {
          const movable = canMoveTask(task, role, currentUserId);
          const assignee = members?.find(member => member.id === task.assigneeId);
          return <article key={task.id} className={`task-card priority-${task.priority.toLowerCase()}`} draggable={movable && !busy} onDragStart={event => {
            if (!movable || busy) { event.preventDefault(); return; }
            event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("application/x-projectflow-task", JSON.stringify({ organizationId: organization.id, projectId: project.id, taskId: task.id }));
          }}>
            <div className="task-card-meta"><span className="task-priority">{task.priority.charAt(0) + task.priority.slice(1).toLowerCase()}</span>{task.storyPoints != null && <span className="task-priority">{task.storyPoints} pts</span>}{task.assigneeId === currentUserId && <span className="assigned-to-you">Yours</span>}</div>
            <button className="task-title-button" onClick={() => setDialog(task.id)} aria-label={`View task ${task.title}`}>{task.title}</button>
            {task.description && <p className="task-card-description">{task.description}</p>}
            <div className="task-card-foot"><span title={task.assigneeId || undefined}>{assignee?.fullName || (task.assigneeId ? "Assigned member" : "Unassigned")}</span>{task.dueDate && <time dateTime={task.dueDate} title="Due date">{task.dueDate}</time>}</div>
            <label className="task-status-label">Status<select aria-label={`Move ${task.title}`} value={task.status} disabled={!movable || !!busy} onChange={event => void move(task, event.target.value as TaskStatus)}>{TASK_STATUSES.map(value => <option value={value} key={value}>{TASK_STATUS_LABELS[value]}</option>)}</select></label>
            {busy === task.id && <span className="input-hint" role="status">Saving…</span>}
          </article>;
        })}</div>
      </section>;
    })}</div>}
    {dialog && <TaskDialog key={dialog} organizationId={organization.id} projectId={project.id} taskId={dialog === "new" ? undefined : dialog} role={role} userId={currentUserId} members={members} onClose={() => setDialog(null)} onSaved={saved} onForbidden={forbidden} />}
  </section>;
}
