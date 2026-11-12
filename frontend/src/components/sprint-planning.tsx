"use client";
import { parseCollection } from "@/lib/collection-pagination";
import { useCollectionPages } from "./use-collection-pages";
import { CollectionControls } from "./collection-controls";
import { useEffect, useId, useRef, useState } from "react";
import type { Task, Member } from "@/lib/tasks";
import { parseTask, TASK_STATUS_LABELS } from "@/lib/tasks";
import { parseHistory, parseSprint, record, STORY_POINTS, sprintError, validateSprintInput, type Sprint } from "@/lib/sprints";
import { isUuid } from "@/lib/projects";
import { useSelectedSprint, useSprintPages } from "./use-sprint-pages";
import { WorkspaceDialog } from "./workspace-dialog";
type Dialog = { kind: "new" } | { kind: "edit" | "start" | "complete" | "history"; sprint: Sprint };
export function SprintPlanning({ organizationId, projectId, tasks, totalTasks, appliedSprintId, revision = 0, tasksLoading = false, tasksUnavailable = false, members, manager, filter, onFilter, onOpenTask, onChanged, onTaskChanged, onActiveSprint, onRefresh }: {
  organizationId: string; projectId: string; tasks: Task[]; totalTasks?: number; appliedSprintId?: string | null; revision?: number; tasksLoading?: boolean; tasksUnavailable?: boolean; members: Member[] | null; manager: boolean; filter: string;
  onRefresh?: () => void; onActiveSprint: (id: string | null) => void; onFilter: (filter: string) => void; onOpenTask: (task: Task) => void; onChanged: (message: string) => void; onTaskChanged: (task: Task) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false), alive = useRef(true);
  const base = `/api/organizations/${organizationId}/projects/${projectId}`;
  const version = revision + attempt;
  const pages = useSprintPages(organizationId, projectId, "", version);
  const sprints = pages.data?.items ?? null;
  const selectedId = filter === "active" ? (appliedSprintId !== undefined ? appliedSprintId : pages.data?.activeSprintId) : isUuid(filter) ? filter : null;
  const detail = useSelectedSprint(organizationId, projectId, selectedId, version);
  const mismatch = filter === "active" && ((!!pages.data && appliedSprintId !== undefined && appliedSprintId !== pages.data.activeSprintId) || (!!detail.data && detail.data.status !== "ACTIVE"));
  const selected = !mismatch && !detail.error && (filter !== "active" || detail.data?.status === "ACTIVE") ? detail.data : null;
  const choices = useSprintPages(organizationId, projectId, "PLANNED,ACTIVE", version, manager && (filter === "backlog" || !!selected && selected.status !== "COMPLETED"));
  const planningOptions = [...(choices.data?.items || []), ...(selected && selected.status !== "COMPLETED" && !choices.data?.items.some(s=>s.id===selected.id) ? [selected] : [])];
  const browseOptions = [...(sprints || []), ...(selected && !sprints?.some(s=>s.id===selected.id) ? [selected] : [])];
  const shown = filter === "backlog" ? tasks.filter(t => !t.sprintId) : selected ? tasks.filter(t => t.sprintId === selected.id) : [];
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, [base]);
  useEffect(() => {
    if (pages.data && pages.error === null) onActiveSprint(pages.data.activeSprintId);
  }, [pages.data, pages.error, onActiveSprint]);
  const lastLifecycleRefresh = useRef<string | null>(null);
  useEffect(() => {
    if (filter !== "active" || detail.data?.status === "ACTIVE") lastLifecycleRefresh.current = null;
    if (filter === "active" && detail.data && detail.data.status !== "ACTIVE" && lastLifecycleRefresh.current !== detail.data.id) {
      lastLifecycleRefresh.current = detail.data.id;
      onRefresh?.();
    }
  }, [filter, detail.data, onRefresh]);
  async function mutate(path: string, method: "POST" | "PATCH", input?: object) {
    if (busy.current) return false;
    busy.current = true; setPending(true); setError("");
    try {
      const response = await fetch(`${base}/${path}`, { method, cache: "no-store", ...(input ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) } : {}) });
      const raw: unknown = await response.json(); if (!alive.current) return false;
      if (!response.ok) { setError(sprintError(response.status, record(raw) && typeof raw.code === "string" ? raw.code : undefined)); return false; }
      if (path.startsWith("tasks/")) {
        const taskId = path.split("/")[1]; const task = parseTask(raw, organizationId, projectId, taskId); if (!task) throw 502;
        onTaskChanged(task); setAttempt(n => n + 1);
      } else {
        const sprint = parseSprint(raw, organizationId, projectId, path.startsWith("sprints/") ? path.split("/")[1] : undefined); if (!sprint) throw 502;
        setDialog(null); onFilter(sprint.id); onChanged(sprint.status === "COMPLETED" ? "Sprint completed. The original progress snapshot has been saved." : "Sprint changes saved.");
      }
      return true;
    } catch { if (alive.current) setError(sprintError(502)); return false; }
    finally { busy.current = false; if (alive.current) setPending(false); }
  }
  async function open(kind: "edit" | "start" | "complete", sprint: Sprint) {
    if (busy.current) return;
    // Reload before confirmation; completion still rechecks membership, state, and unfinished work atomically.
    busy.current = true; setPending(true); setError("");
    try {
      const response = await fetch(`${base}/sprints/${sprint.id}`, { cache: "no-store" }); if (!response.ok) throw response.status;
      const latest = parseSprint(await response.json(), organizationId, projectId, sprint.id); if (!latest) throw 502;
      if (alive.current) setDialog({ kind, sprint: latest });
    } catch (status) { if (alive.current) setError(sprintError(typeof status === "number" ? status : 502)); }
    finally { busy.current = false; if (alive.current) setPending(false); }
  }
  function refresh() { setError(""); if (onRefresh) { onRefresh(); return; } setAttempt(n => n + 1); }
  const feedback = (error || pages.error || detail.error) && <p className="sprint-feedback" role="alert">{error || sprintError(pages.error || detail.error || 502)}</p>;
  return <section className="sprint-planning dashboard-card" aria-label="Sprint planning">
    <div className="discussion-heading"><div><span className="section-overline">PLAN YOUR NEXT CHAPTER</span><h3>Backlog & sprints</h3></div><div className="comment-actions"><button type="button" className="quiet-link" disabled={pending} onClick={refresh}>Refresh planning</button>{manager && sprints && <button type="button" className="dashboard-button" disabled={pending} onClick={() => { setError(""); setDialog({ kind: "new" }); }}>New sprint</button>}</div></div>
    {!dialog && feedback}
    {!sprints ? <><p className="muted-copy" role="status">{error || pages.error ? "Sprint planning could not load. The all-tasks board remains available." : "Loading sprint planning…"}</p>{(error || pages.error) && <button type="button" className="quiet-link" onClick={() => onFilter("all")}>Show all tasks</button>}</> : <>
      <label className="sprint-filter">Board view<select aria-label="Board view" value={filter} disabled={pending} onChange={event => onFilter(event.target.value)}><option value="all">All tasks</option><option value="backlog">Product backlog</option><option value="active">Active sprint</option>{isUuid(filter) && !browseOptions.some(s=>s.id===filter) && <option value={filter}>Selected sprint · {detail.error ? "unavailable" : "loading…"}</option>}{browseOptions.map(s => <option key={s.id} value={s.id}>{s.name} · {s.status}</option>)}</select></label>
      {pages.data?.nextCursor && <button type="button" className="quiet-link" disabled={pending || pages.more} onClick={() => void pages.loadMore()}>{pages.more ? "Loading sprints…" : "Load more sprints"}</button>}
      {mismatch && <p role="status">The active sprint changed. Refreshing the task view; refresh planning if the views remain out of date.</p>}
      {selectedId && !selected && !mismatch && !detail.error && <p role="status">Loading selected sprint…</p>}
      {filter === "active" && selectedId === null && !mismatch && !pages.error && <p className="muted-copy">No active sprint. Start a planned sprint when your team is ready.</p>}
      {sprints.length === 0 && !pages.data?.nextCursor && !selected && <p className="muted-copy">No sprints yet. Unscheduled tasks belong to the product backlog.</p>}
      {selected && <div className="sprint-summary"><div className="discussion-heading"><h4>{selected.name} <span className="project-status">{selected.status}</span></h4><div className="comment-actions">{manager && selected.status === "PLANNED" && <><button type="button" className="quiet-link" disabled={pending} onClick={() => void open("edit", selected)}>Edit sprint</button><button type="button" className="dashboard-button subtle" disabled={pending || pages.error !== null || !pages.data || pages.data.activeSprintId !== null} onClick={() => void open("start", selected)}>Start sprint</button></>}{manager && selected.status === "ACTIVE" && <button type="button" className="dashboard-button" disabled={pending} onClick={() => void open("complete", selected)}>Complete sprint</button>}<button type="button" className="quiet-link" disabled={pending} onClick={() => { setError(""); setDialog({ kind: "history", sprint: selected }); }}>Sprint history</button></div></div><p>{selected.goal || "No sprint goal added."}</p><p className="input-hint">{selected.startDate} → {selected.endDate}</p><SprintProgress sprint={selected} />{selected.status === "COMPLETED" && <p className="projects-access-note">Historical snapshot at completion, before unfinished work moved out. Completed task associations and estimates are locked.</p>}</div>}
      {(filter === "backlog" || selected) && <section aria-label="Planning tasks"><h4>{filter === "backlog" ? "Product backlog" : "Sprint tasks"} · {tasksUnavailable || tasksLoading ? "—" : totalTasks ?? shown.length} <span className="input-hint">({shown.length} loaded)</span></h4>{tasksUnavailable ? <p role="alert">Task counts could not load. Refresh planning to retry.</p> : tasksLoading ? <p role="status">Loading planning tasks and counts…</p> : shown.length === 0 ? <p className="muted-copy">No tasks here yet.</p> : <ul className="planning-task-list">{shown.map(task => <li key={task.id}><div><button type="button" className="task-title-button" disabled={pending} onClick={() => onOpenTask(task)}>{task.title}</button><p className="input-hint">{TASK_STATUS_LABELS[task.status]} · {task.priority} · {members?.find(m => m.id === task.assigneeId)?.fullName || (task.assigneeId ? "Assigned member" : "Unassigned")} · {task.storyPoints ?? "Unestimated"}{task.storyPoints != null ? " points" : ""}</p></div>{manager && selected?.status !== "COMPLETED" && <PlanningFields key={`${task.id}-${task.updatedAt}`} task={task} sprints={planningOptions} pending={pending || !choices.data || choices.error !== null} save={input => mutate(`tasks/${task.id}/planning`, "PATCH", input)} />}</li>)}</ul>}</section>}
      {manager && (filter === "backlog" || selected && selected.status !== "COMPLETED") && <div className="input-hint">{choices.error && <p role="alert">{sprintError(choices.error)} Refresh planning to retry destination lookup.</p>}{!choices.data && !choices.error && <p role="status">Loading planning destinations…</p>}{choices.data?.nextCursor && <button type="button" className="quiet-link" disabled={pending || choices.more} onClick={() => void choices.loadMore()}>{choices.more ? "Loading planning destinations…" : "Load more planning destinations"}</button>}</div>}
      {!manager && <p className="input-hint">Planning and estimates require OWNER or ADMIN. Assigned members retain their task status controls below.</p>}
    </>}
    {dialog?.kind === "history" && <SprintHistoryDialog base={base} sprint={dialog.sprint} sprints={sprints || []} onClose={() => setDialog(null)} />}
    {dialog && dialog.kind !== "history" && <WorkspaceDialog title={dialog.kind === "new" ? "New sprint" : dialog.kind === "edit" ? "Edit planned sprint" : dialog.kind === "start" ? "Start sprint?" : "Complete sprint?"} eyebrow="PROJECTFLOW / SPRINTS" closeLabel="Close sprint dialog" pending={pending} onClose={() => { setDialog(null); setError(""); }}>
      {feedback}{dialog.kind === "new" || dialog.kind === "edit" ? <SprintForm key={dialog.kind === "edit" ? dialog.sprint.id : "new"} sprint={dialog.kind === "edit" ? dialog.sprint : undefined} pending={pending} save={input => mutate(dialog.kind === "edit" ? `sprints/${dialog.sprint.id}` : "sprints", dialog.kind === "edit" ? "PATCH" : "POST", input)} /> : <LifecycleForm key={dialog.sprint.id} organizationId={organizationId} projectId={projectId} sprint={dialog.sprint} completing={dialog.kind === "complete"} sprints={sprints || []} pending={pending} save={input => mutate(`sprints/${dialog.sprint.id}/${dialog.kind}`, "POST", input)} />}
    </WorkspaceDialog>}
  </section>;
}
export function SprintProgress({ sprint }: { sprint: Sprint }) {
  const p = sprint.progress;
  return <div className="sprint-progress"><p>{p.completedTasks} / {p.totalTasks} tasks completed · {p.completedStoryPoints} / {p.totalStoryPoints} story points completed</p><progress aria-label="Sprint completion" max={100} value={p.completionPercentage} /><span>{p.completionPercentage}% complete</span><p className="input-hint">{p.remainingTasks} unfinished tasks · {p.remainingStoryPoints} remaining points. Percentage is task-based; unestimated tasks contribute zero points.</p></div>;
}
function SprintForm({ sprint, pending, save }: { sprint?: Sprint; pending: boolean; save: (input: object) => Promise<boolean> }) {
  const id = useId(); const [name, setName] = useState(sprint?.name || ""), [goal, setGoal] = useState(sprint?.goal || ""), [start, setStart] = useState(sprint?.startDate || ""), [end, setEnd] = useState(sprint?.endDate || "");
  const fields = { name, goal: goal || null, startDate: start, endDate: end };
  const input = sprint ? Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== sprint[key as keyof Sprint])) : fields;
  return <form className="project-form" onSubmit={event => { event.preventDefault(); if (validateSprintInput(input, sprint ? "edit" : "create")) void save(input); }}><label htmlFor={`${id}-name`}>Sprint name</label><input id={`${id}-name`} required maxLength={150} value={name} disabled={pending} onChange={event => setName(event.target.value)} /><label htmlFor={`${id}-goal`}>Sprint goal <span className="optional-label">Optional</span></label><textarea id={`${id}-goal`} maxLength={2000} value={goal} disabled={pending} onChange={event => setGoal(event.target.value)} /><div className="task-form-grid"><div><label htmlFor={`${id}-start`}>Start date</label><input type="date" id={`${id}-start`} required min="0001-01-01" max="9999-12-31" value={start} disabled={pending} onChange={event => setStart(event.target.value)} /></div><div><label htmlFor={`${id}-end`}>End date</label><input type="date" id={`${id}-end`} required min={start || "0001-01-01"} max="9999-12-31" value={end} disabled={pending} onChange={event => setEnd(event.target.value)} /></div></div><div className="project-form-footer"><p>New sprints begin as planned.</p><button className="dashboard-button" disabled={pending || !validateSprintInput(input, sprint ? "edit" : "create")}>{pending ? "Saving…" : "Save sprint"}</button></div></form>;
}
function PlanningFields({ task, sprints, pending, save }: { task: Task; sprints: Sprint[]; pending: boolean; save: (input: object) => Promise<boolean> }) {
  const id = useId(), [sprintId, setSprintId] = useState(task.sprintId || ""), [points, setPoints] = useState(task.storyPoints?.toString() || "");
  const input = { ...(sprintId !== (task.sprintId || "") ? { sprintId: sprintId || null } : {}), ...(points !== (task.storyPoints?.toString() || "") ? { storyPoints: points ? Number(points) : null } : {}) };
  return <form className="planning-fields" aria-label={`Plan ${task.title}`} onSubmit={event => { event.preventDefault(); if (validateSprintInput(input, "planning")) void save(input); }}><div><label htmlFor={`${id}-sprint`}>Sprint</label><select id={`${id}-sprint`} value={sprintId} disabled={pending} onChange={event => setSprintId(event.target.value)}><option value="">Product backlog</option>{sprints.filter(s => s.status !== "COMPLETED").map(s => <option key={s.id} value={s.id}>{s.name} · {s.status}</option>)}</select></div><div><label htmlFor={`${id}-points`}>Story points</label><select id={`${id}-points`} value={points} disabled={pending} onChange={event => setPoints(event.target.value)}><option value="">Unestimated</option>{STORY_POINTS.map(n => <option key={n} value={n}>{n}</option>)}</select></div><button className="dashboard-button subtle" disabled={pending || !Object.keys(input).length}>Save plan</button></form>;
}
function LifecycleForm({ organizationId, projectId, sprint, completing, pending, save }: { organizationId: string; projectId: string; sprint: Sprint; completing: boolean; sprints: Sprint[]; pending: boolean; save: (input?: object) => Promise<boolean> }) {
  const id = useId(), [choice, setChoice] = useState(""), [destination, setDestination] = useState("");
  const unfinished = sprint.progress.remainingTasks;
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Sprint | null>(null);
  const destinations = useSprintPages(organizationId, projectId, "PLANNED", attempt, completing && unfinished > 0 && choice === "SPRINT");
  const options = [...(destinations.data?.items || []), ...(picked && !destinations.data?.items.some(s=>s.id===picked.id) ? [picked] : [])];
  return <form className="project-form" onSubmit={event => { event.preventDefault(); void save(completing ? { ...(choice ? { unfinishedAction: choice } : {}), ...(choice === "SPRINT" ? { destinationSprintId: destination } : {}) } : undefined); }}><h3>{sprint.name}</h3><SprintProgress sprint={sprint} />{completing ? <><p className="muted-copy">Completing saves the original results. DONE tasks stay in this sprint; unfinished tasks keep their status, assignee, estimates, and discussion.</p>{unfinished > 0 && <><label htmlFor={`${id}-choice`}>Move {unfinished} unfinished tasks</label><select id={`${id}-choice`} value={choice} required disabled={pending} onChange={event => { setChoice(event.target.value); setDestination(""); }}><option value="">Choose what happens next</option><option value="BACKLOG">Return to product backlog</option><option value="SPRINT">Move to another planned sprint</option></select>{choice === "SPRINT" && <><label htmlFor={`${id}-destination`}>Destination sprint</label><select id={`${id}-destination`} value={destination} required disabled={pending} onChange={event => { setDestination(event.target.value); setPicked(options.find(s=>s.id===event.target.value) || null); }}><option value="">Choose a planned sprint</option>{options.filter(s => s.status === "PLANNED" && s.id !== sprint.id).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{destinations.error && <p role="alert">{sprintError(destinations.error)}</p>}{!destinations.data && !destinations.error && <p role="status">Loading completion destinations…</p>}{destinations.data?.nextCursor && <button type="button" className="quiet-link" disabled={pending || destinations.more} onClick={() => void destinations.loadMore()}>Load more completion destinations</button>}{destinations.error && <button type="button" className="quiet-link" onClick={() => setAttempt(n=>n+1)}>Retry completion destinations</button>}</>}</>}</> : <p className="muted-copy">Start this sprint now? Only one sprint in this project can be active.</p>}<div className="project-form-footer"><p>Confirm to apply this change.</p><button className="dashboard-button" disabled={pending || (completing && unfinished > 0 && (!choice || (choice === "SPRINT" && (!destination || !destinations.data || destinations.error !== null))))}>{pending ? "Saving…" : completing ? "Confirm completion" : "Confirm start"}</button></div></form>;
}
function SprintHistoryDialog({ base, sprint, sprints, onClose }: { base: string; sprint: Sprint; sprints: Sprint[]; onClose: () => void }) {
  const pages = useCollectionPages(`${base}/sprints/${sprint.id}/history`, v => parseCollection(v, item => parseHistory([item], sprint.id)?.[0] ?? null));
  const items = pages.data?.items ?? null;
  const destinationId = items?.find(item => item.destinationSprintId)?.destinationSprintId;
  const destination = useSelectedSprint(sprint.organizationId, sprint.projectId, destinationId, 0);
  return <WorkspaceDialog title={`${sprint.name} history`} eyebrow="PROJECTFLOW / SPRINTS" closeLabel="Close sprint history" pending={false} onClose={onClose}><SprintProgress sprint={sprint} />{!items ? <p role="status">{pages.error ? "History unavailable." : "Loading sprint history…"}</p> : <ol className="activity-timeline">{items.map(item => <li key={item.id}><p>{item.action}{item.unfinishedAction && <> · {item.movedTasks} tasks · {item.unfinishedAction === "SPRINT" ? `Moved to ${sprints.find(s => s.id === item.destinationSprintId)?.name || (destination.data?.id === item.destinationSprintId ? destination.data.name : "planned sprint")}` : item.unfinishedAction === "BACKLOG" ? "Returned to backlog" : "No unfinished work"}</>}</p><time dateTime={item.createdAt}>{new Date(item.createdAt).toISOString().replace("T", " ").slice(0, 16)} UTC</time></li>)}</ol>}<CollectionControls page={pages} label="history" /></WorkspaceDialog>;
}
