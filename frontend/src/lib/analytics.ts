import { parseCollection } from "./collection-pagination.ts";
import { isUuid } from "./projects.ts";
export type Overview = { organizationId: string; projectId: string; asOfDate: string; totalTasks: number; completedTasks: number; inProgressTasks: number; todoTasks: number; backlogTasks: number; inReviewTasks: number; overdueTasks: number; unassignedOpenTasks: number; estimatedTasks: number; totalStoryPoints: number | null; completionPercentage: number };
export type SprintResult = { id: string; name: string; completedAt: string; totalTasks: number; completedTasks: number; scopeStoryPoints: number | null; completedStoryPoints: number | null; completionPercentage: number };
export type ActiveSprint = { id: string; name: string; totalTasks: number; completedTasks: number; completionPercentage: number };
export type SprintAnalytics = { organizationId: string; projectId: string; completedSprints: number; activeSprint: ActiveSprint | null; recentSprints: SprintResult[]; averageVelocity: number | null; velocitySampleSize: number };
export type WorkloadMember = { userId: string; fullName: string | null; totalTasks: number; completedTasks: number; activeTasks: number; estimatedActiveTasks: number; remainingStoryPoints: number | null };
export type Workload = { organizationId: string; projectId: string; unassignedTasks: number; unassignedOpenTasks: number; items: WorkloadMember[]; nextCursor: string | null; totalCount: number };
export type AnalyticsKind = "overview" | "sprints" | "workload";
function record(v: unknown): v is Record<string, unknown> { return typeof v === "object" && v !== null && !Array.isArray(v); }
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const decimal = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
const nullableCount = (v: unknown): v is number | null => v === null || count(v);
const percent = (done: number, total: number) => total ? Math.round(done * 10000 / total) / 100 : 0;
function progress(v: Record<string, unknown>) { return count(v.totalTasks) && count(v.completedTasks) && v.completedTasks <= v.totalTasks && v.completionPercentage === percent(v.completedTasks, v.totalTasks); }
export function parseOverview(v: unknown, org: string, project: string): Overview | null {
  if (!record(v) || v.organizationId !== org || v.projectId !== project || typeof v.asOfDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v.asOfDate) || (!Number.isFinite(Date.parse(v.asOfDate)) || v.asOfDate.startsWith("0000") || new Date(v.asOfDate).toISOString().slice(0, 10) !== v.asOfDate) || !progress(v)) return null;
  const keys = ["totalTasks", "completedTasks", "inProgressTasks", "todoTasks", "backlogTasks", "inReviewTasks", "overdueTasks", "unassignedOpenTasks", "estimatedTasks"] as const;
  if (!keys.every(k => count(v[k])) || !nullableCount(v.totalStoryPoints)) return null;
  const counts = Object.fromEntries(keys.map(k => [k, v[k]])) as Pick<Overview, typeof keys[number]>;
  if (counts.completedTasks + counts.inProgressTasks + counts.todoTasks + counts.backlogTasks + counts.inReviewTasks !== counts.totalTasks || counts.overdueTasks > counts.totalTasks - counts.completedTasks || counts.unassignedOpenTasks > counts.totalTasks - counts.completedTasks || counts.estimatedTasks > counts.totalTasks || (counts.estimatedTasks === 0 ? v.totalStoryPoints !== null : !count(v.totalStoryPoints) || v.totalStoryPoints < counts.estimatedTasks)) return null;
  return { organizationId: org, projectId: project, asOfDate: v.asOfDate, ...counts, totalStoryPoints: v.totalStoryPoints, completionPercentage: v.completionPercentage as number };
}
function parseActive(v: unknown): ActiveSprint | null {
  if (!record(v) || (typeof v.id !== "string" || !isUuid(v.id)) || typeof v.name !== "string" || !v.name.trim() || v.name.length > 150 || !progress(v)) return null;
  return { id: v.id, name: v.name, totalTasks: v.totalTasks as number, completedTasks: v.completedTasks as number, completionPercentage: v.completionPercentage as number };
}
export function parseSprintAnalytics(v: unknown, org: string, project: string): SprintAnalytics | null {
  if (!record(v) || v.organizationId !== org || v.projectId !== project || !count(v.completedSprints) || !count(v.velocitySampleSize) || !(v.averageVelocity === null || decimal(v.averageVelocity)) || !Array.isArray(v.recentSprints) || v.recentSprints.length > 6 || v.recentSprints.length !== Math.min(v.completedSprints, 6)) return null;
  const active = v.activeSprint === null ? null : parseActive(v.activeSprint); if (v.activeSprint !== null && !active) return null;
  const recent: SprintResult[] = [];
  for (const raw of v.recentSprints) {
    const base = parseActive(raw);
    if (!base || !record(raw) || typeof raw.completedAt !== "string" || !Number.isFinite(Date.parse(raw.completedAt)) || !nullableCount(raw.scopeStoryPoints) || !nullableCount(raw.completedStoryPoints) || (raw.scopeStoryPoints === null ? raw.completedStoryPoints !== null : raw.scopeStoryPoints === 0 || raw.completedStoryPoints === null || raw.completedStoryPoints > raw.scopeStoryPoints)) return null;
    recent.push({ ...base, completedAt: raw.completedAt, scopeStoryPoints: raw.scopeStoryPoints, completedStoryPoints: raw.completedStoryPoints });
  }
  if (new Set(recent.map(s => s.id)).size !== recent.length || recent.some((s, i) => i > 0 && Date.parse(s.completedAt) < Date.parse(recent[i-1].completedAt)) || (active && recent.some(s => s.id === active.id))) return null;
  const known = recent.filter(s => s.completedStoryPoints !== null);
  const average = known.length ? Math.round(known.reduce((sum, s) => sum + s.completedStoryPoints!, 0) * 100 / known.length) / 100 : null;
  if (v.velocitySampleSize !== known.length || v.averageVelocity !== average) return null;
  return { organizationId: org, projectId: project, completedSprints: v.completedSprints, activeSprint: active, recentSprints: recent, averageVelocity: average, velocitySampleSize: v.velocitySampleSize };
}
export function parseWorkload(v: unknown, org: string, project: string): Workload | null {
  if (!record(v) || v.organizationId !== org || v.projectId !== project || !count(v.unassignedTasks) || !count(v.unassignedOpenTasks) || v.unassignedOpenTasks > v.unassignedTasks || !Array.isArray(v.items)) return null;
  const members: WorkloadMember[] = [];
  for (const raw of v.items) {
    if (!record(raw) || (typeof raw.userId !== "string" || !isUuid(raw.userId)) || !(raw.fullName === null || typeof raw.fullName === "string" && raw.fullName.length <= 255) || !count(raw.totalTasks) || !count(raw.completedTasks) || !count(raw.activeTasks) || raw.totalTasks === 0 || raw.completedTasks + raw.activeTasks !== raw.totalTasks || !count(raw.estimatedActiveTasks) || raw.estimatedActiveTasks > raw.activeTasks || !nullableCount(raw.remainingStoryPoints) || (raw.estimatedActiveTasks === 0 ? raw.remainingStoryPoints !== null : raw.remainingStoryPoints === null || raw.remainingStoryPoints < raw.estimatedActiveTasks)) return null;
    members.push({ userId: raw.userId, fullName: raw.fullName, totalTasks: raw.totalTasks, completedTasks: raw.completedTasks, activeTasks: raw.activeTasks, estimatedActiveTasks: raw.estimatedActiveTasks, remainingStoryPoints: raw.remainingStoryPoints });
  }
  if (new Set(members.map(m => m.userId)).size !== members.length) return null;
  const page = parseCollection(v, item => members.find(m => record(item) && m.userId === item.userId) ?? null);
  return page ? { organizationId: org, projectId: project, unassignedTasks: v.unassignedTasks, unassignedOpenTasks: v.unassignedOpenTasks, ...page } : null;
}
export const analyticsParsers = { overview: parseOverview, sprints: parseSprintAnalytics, workload: parseWorkload };
export function analyticsError(status: number) { return status === 401 ? "Your session has expired. Sign in to view analytics." : status === 403 || status === 404 ? "This project is unavailable or you no longer have access." : "Analytics could not be loaded. Please try again."; }
