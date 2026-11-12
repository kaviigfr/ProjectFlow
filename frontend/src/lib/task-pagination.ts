import { isUuid } from "./projects.ts";
import { parseTask, TASK_STATUSES, type Task, type TaskStatus } from "./tasks.ts";
export type TaskQuery = { limit: number; cursor: string | null; status: TaskStatus | null; sprint: string };
export type TaskPage = { organizationId: string; projectId: string; sprint: string; appliedSprintId: string | null; status: TaskStatus | null; items: Task[]; nextCursor: string | null; counts: Record<TaskStatus, number> };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const validTaskCursor = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 1024 && /^[A-Za-z0-9_-]+$/.test(v) && v.length % 4 !== 1;
export function taskQuery(params: URLSearchParams, backlog = false): TaskQuery | null {
  const allowed = backlog ? ["limit", "cursor", "status"] : ["limit", "cursor", "status", "sprint"];
  if ([...params.keys()].some(k => !allowed.includes(k) || params.getAll(k).length !== 1)) return null;
  const limit = params.get("limit"), cursor = params.get("cursor"), status = params.get("status");
  let sprint = backlog ? "backlog" : params.get("sprint") ?? "all";
  if (limit !== null && (!/^[1-9][0-9]?$/.test(limit) || Number(limit) > 50)) return null;
  if (cursor !== null && !validTaskCursor(cursor)) return null;
  if (status !== null && !TASK_STATUSES.includes(status as TaskStatus)) return null;
  if (!["all", "backlog", "active"].includes(sprint)) { if (!isUuid(sprint)) return null; sprint = sprint.toLowerCase(); }
  return { limit: limit === null ? 20 : Number(limit), cursor, status: status as TaskStatus | null, sprint };
}
export function parseTaskPage(raw: unknown, org: string, project: string, query: TaskQuery): TaskPage | null {
  if (!object(raw) || raw.organizationId !== org || raw.projectId !== project || raw.sprint !== query.sprint || raw.status !== query.status || !object(raw.counts) || !Array.isArray(raw.items) || raw.items.length > query.limit || !(raw.nextCursor === null || validTaskCursor(raw.nextCursor)) || (raw.items.length === 0 && raw.nextCursor !== null)) return null;
  const applied = raw.appliedSprintId;
  if (!(applied === null || typeof applied === "string" && isUuid(applied))) return null;
  if ((["all", "backlog"].includes(query.sprint) && applied !== null) || (isUuid(query.sprint) && applied !== query.sprint)) return null;
  const counts = {} as Record<TaskStatus, number>;
  for (const status of TASK_STATUSES) {
    const n = raw.counts[status]; if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || (query.status !== null && status !== query.status && n !== 0)) return null;
    counts[status] = n;
  }
  if (!Number.isSafeInteger(Object.values(counts).reduce((a, b) => a + b, 0))) return null;
  const items: Task[] = [];
  for (const value of raw.items) {
    const task = parseTask(value, org, project);
    if (!task || task.sprintId === undefined || task.storyPoints === undefined || (query.status && task.status !== query.status) || (query.sprint === "backlog" && task.sprintId !== null) || (query.sprint !== "all" && query.sprint !== "backlog" && (applied === null || task.sprintId !== applied))) return null;
    items.push(task);
  }
  if (new Set(items.map(t => t.id)).size !== items.length || TASK_STATUSES.some(status => items.filter(t => t.status === status).length > counts[status]) || (query.sprint === "active" && applied === null && Object.values(counts).some(n => n !== 0))) return null;
  return { organizationId: org, projectId: project, sprint: query.sprint, appliedSprintId: applied, status: query.status, items, nextCursor: raw.nextCursor, counts };
}
export function matchesTaskPage(task: Task, page: TaskPage) {
  return (!page.status || page.status === task.status) && (page.sprint === "all" || (page.sprint === "backlog" ? task.sprintId === null : page.appliedSprintId !== null && task.sprintId === page.appliedSprintId));
}
