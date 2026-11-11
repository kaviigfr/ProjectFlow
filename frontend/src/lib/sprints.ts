import { isUuid } from "./projects.ts";
import { validTaskDate } from "./tasks.ts";
export const STORY_POINTS = [1, 2, 3, 5, 8, 13, 21] as const;
export const SPRINT_STATUSES = ["PLANNED", "ACTIVE", "COMPLETED"] as const;
export type Progress = { totalTasks: number; completedTasks: number; remainingTasks: number; totalStoryPoints: number; completedStoryPoints: number; remainingStoryPoints: number; completionPercentage: number };
export type Sprint = { id: string; organizationId: string; projectId: string; name: string; goal: string | null; startDate: string; endDate: string; status: typeof SPRINT_STATUSES[number]; createdBy: string | null; createdAt: string; updatedAt: string; startedAt: string | null; completedAt: string | null; progress: Progress };
export type SprintHistory = { id: string; sprintId: string; actorId: string | null; action: "CREATED" | "UPDATED" | "STARTED" | "COMPLETED"; unfinishedAction: "NONE" | "BACKLOG" | "SPRINT" | null; destinationSprintId: string | null; movedTasks: number; createdAt: string };
export const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const dateTime = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const optionalDate = (v: unknown): v is string | null => v === null || dateTime(v);
const optionalId = (v: unknown): v is string | null => v === null || (typeof v === "string" && isUuid(v));
export function parseProgress(v: unknown): Progress | null {
  if (!record(v)) return null;
  const fields = ["totalTasks", "completedTasks", "remainingTasks", "totalStoryPoints", "completedStoryPoints", "remainingStoryPoints"];
  if (fields.some(k => !Number.isSafeInteger(v[k]) || Number(v[k]) < 0) || typeof v.completionPercentage !== "number" || !Number.isFinite(v.completionPercentage) || v.completionPercentage < 0 || v.completionPercentage > 100
    || Number(v.completedTasks) + Number(v.remainingTasks) !== v.totalTasks || Number(v.completedStoryPoints) + Number(v.remainingStoryPoints) !== v.totalStoryPoints) return null;
  const expected = Number(v.totalTasks) === 0 ? 0 : Math.round(Number(v.completedTasks) * 10000 / Number(v.totalTasks)) / 100;
  if (v.completionPercentage !== expected) return null;
  return { totalTasks: Number(v.totalTasks), completedTasks: Number(v.completedTasks), remainingTasks: Number(v.remainingTasks), totalStoryPoints: Number(v.totalStoryPoints), completedStoryPoints: Number(v.completedStoryPoints), remainingStoryPoints: Number(v.remainingStoryPoints), completionPercentage: v.completionPercentage };
}
export function parseSprint(v: unknown, org: string, project: string, id?: string): Sprint | null {
  if (!record(v) || typeof v.id !== "string" || !isUuid(v.id) || (id && v.id !== id) || v.organizationId !== org || v.projectId !== project || typeof v.name !== "string" || !v.name.trim() || v.name.length > 150 || !(v.goal === null || (typeof v.goal === "string" && v.goal.length <= 2000)) || !validTaskDate(v.startDate) || !validTaskDate(v.endDate) || v.endDate < v.startDate || !SPRINT_STATUSES.includes(v.status as Sprint["status"]) || !optionalId(v.createdBy) || !dateTime(v.createdAt) || !dateTime(v.updatedAt) || !optionalDate(v.startedAt) || !optionalDate(v.completedAt)) return null;
  const progress = parseProgress(v.progress); if (!progress) return null;
  if ((v.status === "PLANNED" && (v.startedAt !== null || v.completedAt !== null)) || (v.status === "ACTIVE" && (v.startedAt === null || v.completedAt !== null)) || (v.status === "COMPLETED" && (v.startedAt === null || v.completedAt === null))) return null;
  return { id: v.id, organizationId: org, projectId: project, name: v.name, goal: v.goal as string | null, startDate: v.startDate, endDate: v.endDate, status: v.status as Sprint["status"], createdBy: v.createdBy, createdAt: v.createdAt, updatedAt: v.updatedAt, startedAt: v.startedAt, completedAt: v.completedAt, progress };
}
export function parseHistory(v: unknown, id: string): SprintHistory[] | null {
  if (!Array.isArray(v)) return null;
  const items: SprintHistory[] = [];
  for (const item of v) {
    if (!record(item) || typeof item.id !== "string" || !isUuid(item.id) || item.sprintId !== id || !optionalId(item.actorId) || !["CREATED", "UPDATED", "STARTED", "COMPLETED"].includes(String(item.action)) || !(item.unfinishedAction === null || ["NONE", "BACKLOG", "SPRINT"].includes(String(item.unfinishedAction))) || !optionalId(item.destinationSprintId) || !Number.isSafeInteger(item.movedTasks) || Number(item.movedTasks) < 0 || !dateTime(item.createdAt)) return null;
    items.push({ id: item.id, sprintId: id, actorId: item.actorId, action: item.action as SprintHistory["action"], unfinishedAction: item.unfinishedAction as SprintHistory["unfinishedAction"], destinationSprintId: item.destinationSprintId, movedTasks: Number(item.movedTasks), createdAt: item.createdAt });
  }
  return items;
}
export function validateSprintInput(value: unknown, kind: "create" | "edit" | "planning" | "complete") {
  if (!record(value)) return null;
  const keys = Object.keys(value);
  if (kind === "planning") {
    if (!keys.length || keys.some(k => !["sprintId", "storyPoints"].includes(k)) || ("sprintId" in value && !optionalId(value.sprintId)) || ("storyPoints" in value && value.storyPoints !== null && !STORY_POINTS.some(p => p === value.storyPoints))) return null;
    return { ...("sprintId" in value ? { sprintId: value.sprintId } : {}), ...("storyPoints" in value ? { storyPoints: value.storyPoints } : {}) };
  }
  if (kind === "complete") {
    if (keys.some(k => !["unfinishedAction", "destinationSprintId"].includes(k))) return null;
    const choice = value.unfinishedAction, destination = value.destinationSprintId;
    if (!(choice === undefined || choice === null || ["NONE", "BACKLOG", "SPRINT"].includes(String(choice))) || !(destination === undefined || optionalId(destination)) || ((choice === "SPRINT") !== !!destination)) return null;
    return { ...(choice ? { unfinishedAction: choice } : {}), ...(destination ? { destinationSprintId: destination } : {}) };
  }
  if (!keys.length || keys.some(k => !["name", "goal", "startDate", "endDate"].includes(k))) return null;
  if (kind === "create" && ["name", "startDate", "endDate"].some(k => !(k in value))) return null;
  if (("name" in value && (typeof value.name !== "string" || !value.name.trim() || value.name.length > 150)) || ("goal" in value && value.goal !== null && (typeof value.goal !== "string" || value.goal.length > 2000)) || ("startDate" in value && !validTaskDate(value.startDate)) || ("endDate" in value && !validTaskDate(value.endDate)) || (typeof value.startDate === "string" && typeof value.endDate === "string" && value.endDate < value.startDate)) return null;
  return { ...("name" in value ? { name: String(value.name).trim() } : {}), ...("goal" in value ? { goal: value.goal } : {}), ...("startDate" in value ? { startDate: value.startDate } : {}), ...("endDate" in value ? { endDate: value.endDate } : {}) };
}
export function sprintError(status: number, code?: string) {
  const codes: Record<string, string> = { ACTIVE_SPRINT_EXISTS: "This project already has an active sprint. Complete it before starting another.", UNFINISHED_CHOICE_REQUIRED: "Choose what should happen to unfinished tasks before completing this sprint.", DESTINATION_NOT_PLANNED: "Choose another planned sprint in this project. Refresh to check its current state.", SPRINT_COMPLETED: "Completed sprint assignments and estimates are locked. Their progress is a historical snapshot.", SPRINT_NOT_PLANNED: "This sprint is no longer planned. Refresh before trying again.", SPRINT_NOT_ACTIVE: "Only an active sprint can be completed. Refresh before trying again.", INVALID_COMPLETION_CHOICE: "Choose backlog or another planned sprint for unfinished work." };
  if (code && Object.hasOwn(codes, code)) return codes[code];
  if (status === 401) return "Your session expired. Sign in again to continue.";
  if (status === 403) return "Only workspace OWNERs and ADMINs can plan sprints and estimates. Refresh to check your access.";
  if (status === 404) return "This workspace, project, sprint, or task is unavailable, or your access changed.";
  if (status === 400) return "Check the sprint name, goal, date range, completion choice, and story points.";
  if (status === 409) return "Planning changed or conflicts with current data. Refresh before retrying.";
  return "The request could not complete. Refresh before retrying; changes may have succeeded.";
}
