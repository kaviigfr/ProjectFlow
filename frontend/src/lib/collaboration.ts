import { isUuid } from "./projects.ts";
export type Comment = { id: string; organizationId: string; taskId: string; authorId: string | null; authorName: string | null; body: string | null; version: number; createdAt: string; updatedAt: string; deletedAt: string | null };
export const EVENT_TYPES = ["TASK_CREATED", "STATUS_CHANGED", "PRIORITY_CHANGED", "ASSIGNEE_CHANGED", "TASK_EDITED", "COMMENT_CREATED", "COMMENT_EDITED", "COMMENT_DELETED", "SPRINT_CHANGED", "ESTIMATE_CHANGED"] as const;
export type Activity = { id: string; organizationId: string; taskId: string; actorId: string | null; actorName: string | null; eventType: typeof EVENT_TYPES[number]; fieldName: string | null; beforeValue: string | null; afterValue: string | null; commentId: string | null; createdAt: string };
export type Notification = { id: string; organizationId: string; projectId: string | null; taskId: string | null; conversationId?: string; messageId?: string | null; kind: "MENTION" | "TASK_ASSIGNED" | "CHAT_MESSAGE" | "CHAT_MENTION" | "CHAT_REPLY" | "CHANNEL_INVITE"; createdAt: string; readAt: string | null };
export type Page<T> = { items: T[]; nextCursor: string | null };
export const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const date = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const nullable = (v: unknown): v is string | null => v === null || typeof v === "string";
const uuid = (v: unknown): v is string => typeof v === "string" && isUuid(v);
const optionalId = (v: unknown): v is string | null => v === null || uuid(v);
export function parseComment(v: unknown, org: string, task: string, id?: string): Comment | null {
  if (!object(v) || !uuid(v.id) || (id && v.id !== id) || v.organizationId !== org || v.taskId !== task || !optionalId(v.authorId) || !nullable(v.authorName)
      || !nullable(v.body) || (typeof v.body === "string" && v.body.length > 5000) || !Number.isSafeInteger(v.version) || Number(v.version) < 1
      || !date(v.createdAt) || !date(v.updatedAt) || !(v.deletedAt === null || date(v.deletedAt)) || (v.deletedAt === null ? typeof v.body !== "string" || !v.body.trim() : v.body !== null)) return null;
  return { id: v.id, organizationId: org, taskId: task, authorId: v.authorId, authorName: v.authorName, body: v.body, version: Number(v.version), createdAt: v.createdAt, updatedAt: v.updatedAt, deletedAt: v.deletedAt };
}
export function parseActivity(v: unknown, org: string, task: string): Activity | null {
  if (!object(v) || !uuid(v.id) || v.organizationId !== org || v.taskId !== task || !optionalId(v.actorId) || !nullable(v.actorName)
      || !EVENT_TYPES.includes(v.eventType as Activity["eventType"]) || !(v.fieldName === null || ["status", "priority", "assigneeId", "title", "description", "dueDate", "sprintId", "storyPoints"].includes(String(v.fieldName)))
      || !nullable(v.beforeValue) || !nullable(v.afterValue) || !optionalId(v.commentId) || !date(v.createdAt)) return null;
  return { id: v.id, organizationId: org, taskId: task, actorId: v.actorId, actorName: v.actorName, eventType: v.eventType as Activity["eventType"], fieldName: v.fieldName as string | null, beforeValue: v.beforeValue, afterValue: v.afterValue, commentId: v.commentId, createdAt: v.createdAt };
}
export function parseNotification(v: unknown, org: string): Notification | null {
  if (!object(v)||!uuid(v.id)||v.organizationId!==org||!date(v.createdAt)||!(v.readAt===null||date(v.readAt)))return null;
  if (["CHAT_MESSAGE","CHAT_MENTION","CHAT_REPLY","CHANNEL_INVITE"].includes(String(v.kind))) {
    if(v.projectId!==null||v.taskId!==null||!uuid(v.conversationId)||!(v.messageId===null||uuid(v.messageId))||v.kind!=="CHANNEL_INVITE"&&v.messageId===null)return null;
    return {id:v.id,organizationId:org,projectId:null,taskId:null,conversationId:v.conversationId,messageId:v.messageId as string|null,kind:v.kind as Notification["kind"],createdAt:v.createdAt,readAt:v.readAt as string|null};
  }
  if(!uuid(v.projectId)||!uuid(v.taskId)||!["MENTION","TASK_ASSIGNED"].includes(String(v.kind)))return null;
  return {id:v.id,organizationId:org,projectId:v.projectId,taskId:v.taskId,kind:v.kind as Notification["kind"],createdAt:v.createdAt,readAt:v.readAt as string|null};
}
export function parsePage<T>(raw: unknown, parse: (v: unknown) => T | null): Page<T> | null {
  if (!object(raw) || !Array.isArray(raw.items) || raw.items.length > 50 || !(raw.nextCursor === null || (typeof raw.nextCursor === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(raw.nextCursor)))) return null;
  const items = raw.items.map(parse); if (items.some(v => v === null)) return null;
  return { items: items as T[], nextCursor: raw.nextCursor as string | null };
}
export function collaborationError(status: number) {
  if (status === 401) return "Your session expired. Sign in again to continue.";
  if (status === 403) return "Only the comment’s author can edit or delete it. Refresh to check your access.";
  if (status === 404) return "This workspace, task, or item is unavailable, or your access has changed.";
  if (status === 409) return "This comment changed or the request key was already used. Refresh before retrying.";
  if (status === 410) return "This comment has been deleted. Refresh to see the latest discussion.";
  if (status === 400) return "Use 1–5,000 characters and mention only current workspace members (up to 20).";
  return "The request could not complete. Refresh before retrying; changes may have succeeded.";
}
export function activityLabel(a: Activity) {
  const labels = { TASK_CREATED: "created the task", STATUS_CHANGED: "changed status", PRIORITY_CHANGED: "changed priority", ASSIGNEE_CHANGED: "changed the assignee", TASK_EDITED: `updated ${a.fieldName || "the task"}`, COMMENT_CREATED: "added a comment", COMMENT_EDITED: "edited a comment", COMMENT_DELETED: "deleted a comment", SPRINT_CHANGED: "changed sprint assignment", ESTIMATE_CHANGED: "changed the story point estimate" };
  return labels[a.eventType];
}
export function validateCommentInput(raw: unknown, create: boolean) {
  if (!object(raw) || Object.keys(raw).sort().join(",") !== (create ? "body,requestId" : "body,version") || typeof raw.body !== "string" || !raw.body.trim() || raw.body.length > 5000) return null;
  if (create) return uuid(raw.requestId) ? { body: raw.body, requestId: raw.requestId } : null;
  return Number.isSafeInteger(raw.version) && Number(raw.version) > 0 && Number(raw.version) <= 2147483647 ? { body: raw.body, version: raw.version } : null;
}
