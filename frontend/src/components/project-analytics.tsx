"use client";
import { useCollectionPages } from "./use-collection-pages";
import { CollectionControls } from "./collection-controls";
import { useEffect, useState } from "react";
import { analyticsError, parseOverview, parseSprintAnalytics, parseWorkload, type Overview, type SprintAnalytics, type Workload } from "@/lib/analytics";
type Data = { overview: Overview; sprints: SprintAnalytics; workload: Workload };
type Summary = Omit<Data, "workload">;
type State = { kind: "loading" } | { kind: "error"; status: number } | { kind: "ready"; data: Summary };
const points = (value: number | null) => value === null ? "No estimates" : `${value} points`;
function Bar({ label, value, max, detail }: { label: string; value: number; max: number; detail: string }) {
  return <li className="analytics-bar"><div><span>{label}</span><strong>{detail}</strong></div><div className="analytics-track" aria-hidden="true"><span style={{ width: `${max ? value * 100 / max : 0}%` }} /></div></li>;
}
export function ProjectAnalytics({ organizationId, projectId, projectName }: { organizationId: string; projectId: string; projectName: string }) {
  // Keying the inner view also clears old data synchronously when the scope changes.
  return <AnalyticsView key={`${organizationId}-${projectId}`} organizationId={organizationId} projectId={projectId} projectName={projectName} />;
}
function AnalyticsView({ organizationId, projectId, projectName }: { organizationId: string; projectId: string; projectName: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const workloadPages = useCollectionPages(`/api/organizations/${organizationId}/projects/${projectId}/analytics/workload`, v => parseWorkload(v, organizationId, projectId), attempt);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const responses = await Promise.all(["overview", "sprints"].map(kind => fetch(`/api/organizations/${organizationId}/projects/${projectId}/analytics/${kind}`, { cache: "no-store", signal: controller.signal })));
        if (controller.signal.aborted) return;
        const failed = responses.find(r => r.status === 401) || responses.find(r => !r.ok);
        if (failed) { setState({ kind: "error", status: failed.status }); return; }
        const raw: unknown[] = await Promise.all(responses.map(r => r.json()));
        const overview = parseOverview(raw[0], organizationId, projectId), sprints = parseSprintAnalytics(raw[1], organizationId, projectId);
        if (!controller.signal.aborted) setState(overview && sprints ? { kind: "ready", data: { overview, sprints } } : { kind: "error", status: 502 });
      } catch { if (!controller.signal.aborted) setState({ kind: "error", status: 502 }); }
    }
    void load(); return () => controller.abort();
  }, [organizationId, projectId, attempt]);
  function reload() { setState({ kind: "loading" }); setAttempt(v => v + 1); }
  return <section className="analytics-view" aria-label={`Analytics for ${projectName}`}>
    <div className="projects-toolbar"><div><span className="section-overline">PROJECT INSIGHTS</span><h2>{projectName}</h2><p>Progress, sprint history, and current allocation.</p></div><button className="dashboard-button subtle" disabled={state.kind === "loading"} onClick={reload}>Refresh analytics</button></div>
    {state.kind === "loading" && <p role="status" className="dashboard-card analytics-loading">Loading project analytics…</p>}
    {state.kind === "error" && <div role="alert" className="project-error"><p>{analyticsError(state.status)}</p>{state.status === 401 ? <a className="dashboard-button" href="/login">Sign in again</a> : <button className="dashboard-button subtle" onClick={reload}>Try again</button>}</div>}
    {state.kind === "ready" && workloadPages.data && <AnalyticsContent {...state.data} workload={workloadPages.data} />}
    {state.kind === "ready" && !workloadPages.data && <p role="status">{workloadPages.error ? "Workload unavailable." : "Loading workload…"}</p>}
    <CollectionControls page={workloadPages} label="workload" />
  </section>;
}
function AnalyticsContent({ overview: o, sprints: s, workload: w }: Data) {
  const open = o.totalTasks - o.completedTasks;
  const metrics = [["Total tasks", o.totalTasks], ["Completed tasks", o.completedTasks], ["In progress", o.inProgressTasks], ["To do", o.todoTasks], ["Overdue tasks", o.overdueTasks], ["Completion", `${o.completionPercentage}%`], ["Estimated effort", points(o.totalStoryPoints)], ["Completed sprints", s.completedSprints]];
  const status = [["Backlog", o.backlogTasks], ["To do", o.todoTasks], ["In progress", o.inProgressTasks], ["In review", o.inReviewTasks], ["Done", o.completedTasks]] as const;
  const maxWorkload = Math.max(1, ...w.items.map(m => m.activeTasks));
  const maxPoints = Math.max(1, ...s.recentSprints.map(v => v.scopeStoryPoints || 0));
  return <>
    {o.totalTasks === 0 && <p className="projects-access-note">No tasks yet. Task metrics are zero; estimates are unavailable until work is estimated.</p>}
    <dl className="analytics-metrics">{metrics.map(([label, value]) => <div className="dashboard-card" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <p className="muted-copy analytics-note">Overdue means unfinished and due before {o.asOfDate} (UTC). Estimates cover {o.estimatedTasks} of {o.totalTasks} tasks; unestimated work is excluded from point totals.</p>
    <div className="analytics-grid">
      <section className="dashboard-card analytics-card" aria-labelledby="analytics-health"><h3 id="analytics-health">Project health</h3><p className="analytics-health">{o.totalTasks === 0 ? "No work to assess" : o.overdueTasks || o.unassignedOpenTasks ? "Needs attention" : "No current flags"}</p>
        <p>{open} outstanding · {o.overdueTasks} overdue · {o.unassignedOpenTasks} unassigned outstanding tasks.</p><p className="muted-copy">Attention flags are overdue or unassigned outstanding work. This is not a forecast or a performance score.</p>
        <h4>Active sprint</h4>{s.activeSprint ? <><p>{s.activeSprint.name} · {s.activeSprint.completedTasks} / {s.activeSprint.totalTasks} tasks completed ({s.activeSprint.completionPercentage}%).</p><progress aria-label="Active sprint completion" max={100} value={s.activeSprint.completionPercentage} /></> : <p className="muted-copy">No active sprint.</p>}
      </section>
      <section className="dashboard-card analytics-card" aria-labelledby="analytics-status"><h3 id="analytics-status">Task status distribution</h3><ul className="analytics-bars">{status.map(([label, value]) => <Bar key={label} label={label} value={value} max={o.totalTasks} detail={`${value} tasks`} />)}</ul></section>
      <section className="dashboard-card analytics-card analytics-wide" aria-labelledby="analytics-velocity"><h3 id="analytics-velocity">Sprint velocity &amp; completion trends</h3><p>Average velocity: <strong>{s.averageVelocity === null ? "No estimated sprint history" : `${s.averageVelocity} completed points / sprint`}</strong></p><p className="muted-copy">Latest six completed sprints, oldest first. Average uses {s.velocitySampleSize} sprints with estimates. Bars compare scope at completion with completed effort.</p>
        {s.recentSprints.length === 0 ? <p>No completed sprints yet. Completion snapshots will appear here.</p> : <><ul className="analytics-bars">{s.recentSprints.map(v => <li className="analytics-sprint" key={v.id}><strong>{v.name}</strong><span>{v.completedStoryPoints === null ? "No estimates" : `${v.completedStoryPoints} completed / ${v.scopeStoryPoints} scope points`}</span><div className="analytics-track analytics-scope" aria-hidden="true"><span style={{ width: `${(v.scopeStoryPoints || 0) * 100 / maxPoints}%` }} /><i style={{ width: `${(v.completedStoryPoints || 0) * 100 / maxPoints}%` }} /></div><span>{v.completedTasks} / {v.totalTasks} tasks completed · {v.completionPercentage}%</span><progress aria-label={`${v.name} task completion`} value={v.completionPercentage} max={100} /></li>)}</ul><div className="analytics-table-wrap"><table><caption>Persisted sprint completion snapshots</caption><thead><tr><th scope="col">Sprint</th><th scope="col">Completed · UTC</th><th scope="col">Completed tasks</th><th scope="col">Completion</th><th scope="col">Scope points</th><th scope="col">Completed points</th></tr></thead><tbody>{s.recentSprints.map(v => <tr key={v.id}><th scope="row">{v.name}</th><td>{new Date(v.completedAt).toISOString().slice(0, 10)}</td><td>{v.completedTasks} / {v.totalTasks}</td><td>{v.completionPercentage}%</td><td>{v.scopeStoryPoints ?? "Unavailable"}</td><td>{v.completedStoryPoints ?? "Unavailable"}</td></tr>)}</tbody></table></div></>}
        <p className="muted-copy">Original sprint commitments and burndown history were not recorded. Scope is captured at completion, before unfinished work moves. Later task edits do not rewrite these snapshots.</p>
      </section>
      <section className="dashboard-card analytics-card analytics-wide" aria-labelledby="analytics-workload"><h3 id="analytics-workload">Team workload</h3><p className="input-hint">Showing {w.items.length} of {w.totalCount} members. Bars compare loaded members.</p><p>{w.unassignedTasks} unassigned tasks · {w.unassignedOpenTasks} outstanding.</p><p className="muted-copy">Current assignments to organization members in this project, ordered by name. Active means any unfinished status. These are allocation counts, not employee productivity rankings.</p>
        {w.items.length === 0 ? <p>No assigned tasks in this project.</p> : <><ul className="analytics-bars">{w.items.map(m => <Bar key={m.userId} label={m.fullName || `Member ${m.userId}`} value={m.activeTasks} max={maxWorkload} detail={`${m.activeTasks} active · ${m.completedTasks} completed`} />)}</ul><div className="analytics-table-wrap"><table><caption>Current task allocation and estimate coverage</caption><thead><tr><th scope="col">Member</th><th scope="col">Assigned</th><th scope="col">Completed</th><th scope="col">Active</th><th scope="col">Remaining effort</th><th scope="col">Estimated active tasks</th></tr></thead><tbody>{w.items.map(m => <tr key={m.userId}><th scope="row">{m.fullName || `Member ${m.userId}`}</th><td>{m.totalTasks}</td><td>{m.completedTasks}</td><td>{m.activeTasks}</td><td>{points(m.remainingStoryPoints)}</td><td>{m.estimatedActiveTasks} / {m.activeTasks}</td></tr>)}</tbody></table></div></>}
      </section>
    </div>
  </>;
}
