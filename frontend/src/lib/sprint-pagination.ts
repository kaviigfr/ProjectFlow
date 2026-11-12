import { isUuid } from "./projects.ts";
import { parseSprint, record, type Sprint } from "./sprints.ts";
import { validTaskCursor } from "./task-pagination.ts";
export const ALL_SPRINT_STATUSES = ["ACTIVE", "COMPLETED", "PLANNED"] as const;
export type SprintQuery = { limit: number; statuses: string[]; cursor: string | null };
export type SprintPage = { organizationId: string; projectId: string; statuses: string[]; items: Sprint[]; nextCursor: string | null; activeSprintId: string | null };
export function sprintQuery(params: URLSearchParams): SprintQuery | null {
  if ([...params.keys()].some(k => !["limit", "cursor", "status"].includes(k) || params.getAll(k).length !== 1)) return null;
  const limit = params.get("limit"), cursor = params.get("cursor"), raw = params.get("status");
  const statuses = raw === null ? [...ALL_SPRINT_STATUSES] : raw.split(",").sort();
  if (!statuses.length || statuses.length > 3 || new Set(statuses).size !== statuses.length || statuses.some(s => !ALL_SPRINT_STATUSES.some(allowed => allowed === s))) return null;
  if (limit !== null && (!/^[1-9][0-9]?$/.test(limit) || Number(limit) > 50)) return null;
  if (cursor !== null && !validTaskCursor(cursor)) return null;
  return { limit: limit === null ? 20 : Number(limit), cursor, statuses };
}
export function parseSprintPage(raw: unknown, org: string, project: string, query: SprintQuery): SprintPage | null {
  if (!record(raw) || raw.organizationId !== org || raw.projectId !== project || !Array.isArray(raw.statuses) || raw.statuses.length !== query.statuses.length || raw.statuses.some((value, index) => value !== query.statuses[index]) || !Array.isArray(raw.items) || raw.items.length > query.limit || !(raw.nextCursor === null || validTaskCursor(raw.nextCursor)) || (raw.items.length === 0 && raw.nextCursor !== null) || !(raw.activeSprintId === null || typeof raw.activeSprintId === "string" && isUuid(raw.activeSprintId))) return null;
  const items: Sprint[] = [];
  for (const value of raw.items) {
    const item = parseSprint(value, org, project);
    if (!item || !query.statuses.includes(item.status) || (item.status === "ACTIVE" && item.id !== raw.activeSprintId) || (item.id === raw.activeSprintId && item.status !== "ACTIVE")) return null;
    items.push(item);
  }
  if (new Set(items.map(item => item.id)).size !== items.length) return null;
  return { organizationId: org, projectId: project, statuses: [...query.statuses], items, nextCursor: raw.nextCursor, activeSprintId: raw.activeSprintId };
}
