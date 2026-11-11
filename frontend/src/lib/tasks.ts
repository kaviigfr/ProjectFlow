import { isUuid, canManageProjects } from "./projects.ts";
export const TASK_STATUSES = ["BACKLOG", "TODO", "IN_PROGRESS", "IN_REVIEW", "DONE"] as const;
export const TASK_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type TaskStatus = typeof TASK_STATUSES[number];
export type TaskPriority = typeof TASK_PRIORITIES[number];
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = { BACKLOG: "Backlog", TODO: "To Do", IN_PROGRESS: "In Progress", IN_REVIEW: "In Review", DONE: "Done" };
export type Task = { id: string; organizationId: string; projectId: string; title: string; description: string | null;
  status: TaskStatus; priority: TaskPriority; dueDate: string | null; assigneeId: string | null;
  createdBy: string; createdAt: string; updatedAt: string; sprintId?: string | null; storyPoints?: number | null };
export type Member = { id: string; fullName: string; role: "OWNER" | "ADMIN" | "MEMBER" };
export type TaskDraft = { title: string; description: string; status: TaskStatus; priority: TaskPriority; dueDate: string; assigneeId: string };
export type TaskInput = Partial<{ title: string; description: string | null; status: TaskStatus; priority: TaskPriority; dueDate: string | null; assigneeId: string | null }>;
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export const validTaskDate = (value: unknown): value is string => typeof value === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && value.slice(0, 4) !== "0000" && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
export function validateTaskInput(value: unknown, create = false): TaskInput | null {
  if (!object(value) || !Object.keys(value).length || Object.keys(value).some(key => !["title", "description", "status", "priority", "dueDate", "assigneeId"].includes(key))) return null;
  const input: TaskInput = {};
  if ("title" in value) { if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 150) return null; input.title = value.title.trim(); }
  else if (create) return null;
  if ("description" in value) { if (value.description !== null && (typeof value.description !== "string" || value.description.length > 5000)) return null; input.description = value.description as string | null; }
  if ("status" in value) { if (!TASK_STATUSES.some(status => status === value.status)) return null; input.status = value.status as TaskStatus; }
  else if (create) input.status = "BACKLOG";
  if ("priority" in value) { if (!TASK_PRIORITIES.some(priority => priority === value.priority)) return null; input.priority = value.priority as TaskPriority; }
  else if (create) input.priority = "MEDIUM";
  if ("dueDate" in value) { if (value.dueDate !== null && !validTaskDate(value.dueDate)) return null; input.dueDate = value.dueDate as string | null; }
  if ("assigneeId" in value) { if (value.assigneeId !== null && (typeof value.assigneeId !== "string" || !isUuid(value.assigneeId))) return null; input.assigneeId = value.assigneeId as string | null; }
  return input;
}
export function parseTask(value: unknown, organizationId: string, projectId: string, taskId?: string): Task | null {
  if (!object(value) || typeof value.id !== "string" || !isUuid(value.id) || (taskId && value.id !== taskId) || value.organizationId !== organizationId || value.projectId !== projectId
    || typeof value.title !== "string" || !value.title.trim() || (value.description !== null && typeof value.description !== "string")
    || !TASK_STATUSES.some(status => status === value.status) || !TASK_PRIORITIES.some(priority => priority === value.priority)
    || (value.dueDate !== null && !validTaskDate(value.dueDate)) || (value.assigneeId !== null && (typeof value.assigneeId !== "string" || !isUuid(value.assigneeId)))
    || typeof value.createdBy !== "string" || !isUuid(value.createdBy) || typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))
    || typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt))) return null;
  if (("sprintId" in value && value.sprintId !== null && (typeof value.sprintId !== "string" || !isUuid(value.sprintId))) || ("storyPoints" in value && value.storyPoints !== null && ![1, 2, 3, 5, 8, 13, 21].includes(Number(value.storyPoints))) || ("storyPoints" in value && value.storyPoints !== null && typeof value.storyPoints !== "number")) return null;
  return { ...("sprintId" in value ? { sprintId: value.sprintId as string | null } : {}), ...("storyPoints" in value ? { storyPoints: value.storyPoints as number | null } : {}), id: value.id, organizationId, projectId, title: value.title, description: value.description as string | null, status: value.status as TaskStatus,
    priority: value.priority as TaskPriority, dueDate: value.dueDate as string | null, assigneeId: value.assigneeId as string | null,
    createdBy: value.createdBy, createdAt: value.createdAt, updatedAt: value.updatedAt };
}
export function parseMembers(value: unknown): Member[] | null {
  if (!Array.isArray(value)) return null;
  const members: Member[] = [];
  for (const item of value) {
    if (!object(item) || typeof item.id !== "string" || !isUuid(item.id) || typeof item.fullName !== "string" || !item.fullName.trim() || !["OWNER", "ADMIN", "MEMBER"].includes(String(item.role))) return null;
    members.push({ id: item.id, fullName: item.fullName, role: item.role as Member["role"] });
  }
  return members;
}
export const canMoveTask = (task: Task, role: unknown, userId: string | null) => canManageProjects(role) || (role === "MEMBER" && !!userId && task.assigneeId === userId);
export function buildTaskPatch(task: Task, draft: TaskDraft): TaskInput {
  const patch: TaskInput = {};
  if (draft.title.trim() !== task.title) patch.title = draft.title.trim();
  if (draft.description !== (task.description ?? "")) patch.description = draft.description || null;
  if (draft.status !== task.status) patch.status = draft.status;
  if (draft.priority !== task.priority) patch.priority = draft.priority;
  if ((draft.dueDate || null) !== task.dueDate) patch.dueDate = draft.dueDate || null;
  if ((draft.assigneeId || null) !== task.assigneeId) patch.assigneeId = draft.assigneeId || null;
  return patch;
}
export function taskError(status: number) {
  if (status === 401) return "Your session has expired or could not be verified. Please sign in again.";
  if (status === 403) return "Permission denied. Members may change only the status of tasks assigned to them. Refresh to check your access.";
  if (status === 404) return "This task, project, or workspace is unavailable, or your access has changed.";
  if (status === 400) return "Check the task fields and assignee. Assignees must be current organization members.";
  if (status === 409) return "The task conflicts with current data. Refresh before trying again.";
  return "The request could not complete. Changes may have succeeded; refresh before retrying.";
}
