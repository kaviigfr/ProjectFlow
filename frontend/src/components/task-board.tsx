"use client";
import { parseMemberPage } from "@/lib/collection-pagination";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { canManageProjects, isUuid, type Project } from "@/lib/projects";
import type { Organization } from "@/lib/dashboard-data";
import { canMoveTask, parseTask, TASK_STATUSES, TASK_STATUS_LABELS, taskError, type Task, type Member, type TaskStatus } from "@/lib/tasks";
import { matchesTaskPage, parseTaskPage, taskQuery, type TaskPage } from "@/lib/task-pagination";
import { SprintPlanning } from "./sprint-planning";
import { TaskDialog } from "./task-dialog";

type Loaded = { kind: "loading" } | { kind: "error"; status: number } | { kind: "ready"; tasks: Task[]; page: TaskPage };
const NO_TASKS: Task[] = [];
function updateWindow(tasks: Task[], task: Task, page: TaskPage) {
  const result = tasks.filter(item => item.id !== task.id);
  if (matchesTaskPage(task, page)) {
    const index = tasks.findIndex(item => item.id === task.id);
    result.splice(index < 0 ? result.length : index, 0, task);
  }
  return result;
}
export function TaskBoard(props: Parameters<typeof TaskBoardView>[0]) {
  return <TaskBoardView key={`${props.organization.id}-${props.project.id}`} {...props} />;
}
function TaskBoardView({ organization, project, currentUserId, onBack, onProjectDetails, initialTaskId }: {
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
  const [pageBusy, setPageBusy] = useState(false);
  const [pageError, setPageError] = useState<number | null>(null);
  const [countsBusy, setCountsBusy] = useState(false);
  const [countsUnavailable, setCountsUnavailable] = useState(false);
  const [taskRevision, setTaskRevision] = useState(0);
  const writeVersion = useRef(0);
  const epoch = useRef(0), readController = useRef<AbortController | null>(null);
  const moreInFlight = useRef(false);
  const [moveError, setMoveError] = useState<number | null>(null);
  const mutation = useRef(false);
  const alive = useRef(true);
  const manager = canManageProjects(organization.membershipRole) && !denied && memberError !== 401;
  const role = denied || memberError === 401 ? null : organization.membershipRole;
  const base = `/api/organizations/${organization.id}/projects/${project.id}/tasks`;
  async function readPage(cursor: string | null = null, signal?: AbortSignal) {
    const url = new URL(filter === "backlog" ? base.replace(/\/tasks$/, "/backlog") : base, window.location.origin);
    if (filter !== "all" && filter !== "backlog") url.searchParams.set("sprint", filter);
    if (cursor) url.searchParams.set("cursor", cursor);
    const response = await fetch(url.pathname + url.search, { cache: "no-store", signal });
    if (!response.ok) throw response.status;
    const query = taskQuery(url.searchParams, filter === "backlog")!;
    const parsed = parseTaskPage(await response.json(), organization.id, project.id, query);
    if (!parsed || (cursor !== null && parsed.nextCursor === cursor)) throw 502;
    return parsed;
  }
  useEffect(() => {
    alive.current = true; const controller = new AbortController(); readController.current = controller;
    const version = ++epoch.current, writes = writeVersion.current;
    async function load() {
      const [tasksResult, membersResult] = await Promise.allSettled([
        readPage(null, controller.signal),
        fetch(`/api/organizations/${organization.id}/members`, { cache: "no-store", signal: controller.signal }).then(async response => {
          if (!response.ok) return { error: response.status, members: null };
          const members = parseMemberPage(await response.json())?.items ?? null; return { error: members ? null : 502, members };
        }),
      ]);
      if (controller.signal.aborted || version !== epoch.current) return;
      if (writes === writeVersion.current) setState(tasksResult.status === "fulfilled" ? { kind: "ready", tasks: tasksResult.value.items, page: tasksResult.value } : { kind: "error", status: typeof tasksResult.reason === "number" ? tasksResult.reason : 502 });
      setMembers(membersResult.status === "fulfilled" ? membersResult.value.members : null);
      setMemberError(membersResult.status === "fulfilled" ? membersResult.value.error : 502);
      setPageBusy(false); moreInFlight.current = false;
      if (writes === writeVersion.current) { setCountsBusy(false); setCountsUnavailable(false); }
    }
    void load();
    return () => { alive.current = false; epoch.current = version + 1; controller.abort(); };
    // readPage is intentionally scoped to these request inputs, not component render identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, organization.id, project.id, attempt, filter]);
  function refresh() { setState({ kind: "loading" }); setPageError(null); setMoveError(null); setDenied(false); setAttempt(value => value + 1); }
  function changeFilter(value: string) { if (value === filter) { refresh(); return; } setState({ kind: "loading" }); setPageError(null); setMoveError(null); setFilter(value); }
  async function loadMore() {
    if (state.kind !== "ready" || !state.page.nextCursor || moreInFlight.current || busy || countsBusy) return;
    moreInFlight.current = true; setPageBusy(true); setPageError(null); const version = epoch.current, writes = writeVersion.current;
    try {
      const page = await readPage(state.page.nextCursor, readController.current?.signal);
      if (!alive.current || version !== epoch.current || writes !== writeVersion.current) return;
      setState(old => old.kind === "ready" ? { kind: "ready", page, tasks: [...old.tasks, ...page.items.filter(t => !old.tasks.some(existing => existing.id === t.id))] } : old);
    } catch (error) { if (alive.current && version === epoch.current && writes === writeVersion.current) setPageError(typeof error === "number" ? error : 502); }
    finally { if (version === epoch.current) { moreInFlight.current = false; setPageBusy(false); } }
  }
  async function changedTask(task: Task) {
    const version = epoch.current; ++writeVersion.current; setTaskRevision(n => n + 1); setCountsBusy(true); setCountsUnavailable(false); setPageError(null);
    setState(old => old.kind === "ready" ? { ...old, tasks: updateWindow(old.tasks, task, old.page) } : old);
    try {
      // One bounded page refreshes aggregate counts; never traverse previous/all pages automatically.
      const fresh = await readPage(null, readController.current?.signal);
      if (!alive.current || version !== epoch.current) return;
      setState(old => {
        if (old.kind !== "ready" || old.page.appliedSprintId !== fresh.appliedSprintId) return { kind: "ready", page: fresh, tasks: fresh.items };
        const tasks = updateWindow(old.tasks, task, fresh);
        return { kind: "ready", tasks, page: { ...fresh, nextCursor: old.page.nextCursor } };
      });
    } catch { if (alive.current && version === epoch.current) { setCountsUnavailable(true); setState(old => old.kind === "loading" ? { kind: "error", status: 502 } : old); } }
    finally { if (alive.current && version === epoch.current) setCountsBusy(false); }
  }
  const appliedSprintId = state.kind === "ready" ? state.page.appliedSprintId : undefined;
  const lastActiveReset = useRef<string | null>(null);
  const activeSprintChanged = useCallback((id: string | null) => {
    if (appliedSprintId === id) lastActiveReset.current = null;
    const pair = `${appliedSprintId}:${id}`;
    if (filter === "active" && appliedSprintId !== undefined && appliedSprintId !== id && lastActiveReset.current !== pair) {
      lastActiveReset.current = pair;
      setState({ kind: "loading" }); setAttempt(n => n + 1); setPageError(null);
    }
  }, [filter, appliedSprintId]);
  function forbidden() { setDenied(true); router.refresh(); }
  function saved(task: Task) {
    if (!alive.current) return;
    void changedTask(task);
    setDialog(null); setNotice(dialog === "new" && filter !== "all" && filter !== "backlog" ? "Task saved to the product backlog. Assign it to a sprint from planning." : "Task saved.");
  }
  async function move(task: Task, status: TaskStatus) {
    if (mutation.current || task.status === status || !canMoveTask(task, role, currentUserId)) return;
    const version = epoch.current;
    mutation.current = true; setBusy(task.id); setMoveError(null); setNotice("Saving task status…");
    try {
      const response = await fetch(`${base}/${task.id}`, { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }), cache: "no-store" });
      if (!alive.current || version !== epoch.current) return;
      if (!response.ok) { setMoveError(response.status); setNotice(""); if (response.status === 403) forbidden(); return; }
      const result = parseTask(await response.json(), organization.id, project.id, task.id);
      if (!alive.current || version !== epoch.current) return;
      if (!result) { setMoveError(502); setNotice(""); return; }
      await changedTask(result);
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
    <SprintPlanning organizationId={organization.id} projectId={project.id} tasks={state.kind === "ready" ? state.tasks : NO_TASKS} totalTasks={state.kind === "ready" && !countsUnavailable && !countsBusy ? Object.values(state.page.counts).reduce((a,b)=>a+b,0) : undefined} revision={attempt + taskRevision} appliedSprintId={appliedSprintId} tasksLoading={state.kind === "loading" || countsBusy} tasksUnavailable={state.kind === "error" || countsUnavailable} members={members} manager={manager} filter={filter} onFilter={changeFilter} onOpenTask={task => setDialog(task.id)} onTaskChanged={task => { void changedTask(task); }} onChanged={message => { setNotice(message); refresh(); }} onActiveSprint={activeSprintChanged} onRefresh={refresh} />
    {state.kind === "ready" && <p className="board-guidance">{manager ? "Create, assign, and move tasks. Drag cards or use the status controls." : "Browse all tasks. Members can move only tasks assigned to them using drag-and-drop or the status controls."} {!organization.membershipRole && "Role unavailable; changes are disabled."}</p>}
    {memberError && <div className="projects-access-note" role="status">{memberError === 401 ? taskError(401) : "The member list couldn’t load. Assignment controls are disabled; task data remains available."}{memberError === 401 && <a className="quiet-link" href="/login">Sign in again</a>}</div>}
    <p className="form-success" role="status" aria-live="polite">{notice}</p>
    {moveError && <div className="project-error" role="alert"><strong>HTTP {moveError} · </strong>{taskError(moveError)}{moveError === 401 && <a className="quiet-link" href="/login">Sign in again</a>}</div>}
    {denied && <p className="projects-access-note">Write access has changed. Refresh the board and workspace before trying again.</p>}
    {state.kind === "loading" && <div className="project-list-skeleton" role="status" aria-busy="true">Loading task board…{TASK_STATUSES.map(status => <div key={status}><i /><i /></div>)}</div>}
    {state.kind === "error" && <div className="project-error" role="alert"><strong>HTTP {state.status}</strong><p>{taskError(state.status)}</p>{state.status === 401 ? <a className="dashboard-button subtle" href="/login">Sign in again</a> : <button className="dashboard-button subtle" onClick={refresh}>Try again</button>}</div>}
    {state.kind === "ready" && <div className="kanban-board" aria-label="Task status columns">{TASK_STATUSES.map(status => {
      const tasks = state.tasks.filter(task => task.status === status);
      return <section className={`kanban-column column-${status.toLowerCase()}`} key={status} aria-label={TASK_STATUS_LABELS[status]} onDragOver={event => { if (event.dataTransfer.types.includes("application/x-projectflow-task")) event.preventDefault(); }} onDrop={event => drop(event, status)}>
        <header><span className="column-dot" /><h3>{TASK_STATUS_LABELS[status]}</h3><span className="column-count">{countsBusy || countsUnavailable ? "—" : state.page.counts[status]}</span></header>
        <div className="kanban-cards">{tasks.length === 0 && <p className="column-empty">{countsBusy ? "Updating counts…" : countsUnavailable ? "Refresh to reload counts." : state.page.counts[status] ? "Tasks in this column are not loaded yet. Use Load more tasks below." : "No tasks here yet."}</p>}{tasks.map(task => {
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
    {state.kind === "ready" && <div className="projects-access-note"><p role="status">{state.tasks.length} tasks loaded{!countsBusy && !countsUnavailable && ` · ${Object.values(state.page.counts).reduce((a,b)=>a+b,0)} total in this view`}. Column counts include unloaded tasks.</p>{countsBusy && <p role="status">Updating counts…</p>}{countsUnavailable && <p role="alert">Task changes saved, but counts could not refresh. Refresh the board to reload authoritative counts.</p>}{pageError && <p role="alert">{taskError(pageError)}{pageError === 401 && <a href="/login">Sign in again</a>}</p>}{state.page.nextCursor && <button type="button" className="dashboard-button subtle" disabled={pageBusy || !!busy || countsBusy} onClick={() => void loadMore()}>{pageBusy ? "Loading more tasks…" : "Load more tasks"}</button>}</div>}
    {dialog && <TaskDialog key={dialog} organizationId={organization.id} projectId={project.id} taskId={dialog === "new" ? undefined : dialog} role={role} userId={currentUserId} members={members} onClose={() => setDialog(null)} onSaved={saved} onForbidden={forbidden} />}
  </section>;
}
