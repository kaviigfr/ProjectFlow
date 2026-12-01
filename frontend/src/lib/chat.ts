import { isUuid } from "./projects.ts";
import { object } from "./collection-pagination.ts";
export type Conversation = { id: string; organizationId: string; kind: "DIRECT" | "ORGANIZATION" | "PROJECT"; name: string | null; createdAt: string; displayName?: string; preview?: string; lastActivity?: string; unreadCount?: number; visibility?: "PUBLIC" | "PRIVATE" | null; description?: string; archived?: boolean; joined?: boolean; canManage?: boolean; revision?: number };
export type ChatMessage = { id: string; conversationId: string; senderId: string; body: string | null; createdAt: string; senderName?: string; editedAt?: string | null; deletedAt?: string | null; version?: number; replyTo?: string | null; replyBody?: string | null; replySenderName?: string | null; reactions?: { emoji: string; count: number; mine: boolean }[]; mentions?: string[] };
const date = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
export function parseConversation(v: unknown, organizationId: string): Conversation | null {
  if (!object(v) || typeof v.id !== "string" || !isUuid(v.id) || v.organizationId !== organizationId
    || (v.kind !== "DIRECT" && v.kind !== "ORGANIZATION" && v.kind !== "PROJECT") || !(v.name === null || typeof v.name === "string" && v.name.length <= 150)
    || (v.kind === "DIRECT" ? v.name !== null : typeof v.name !== "string" || !v.name.trim())
    || !date(v.createdAt)) return null;
  const base: Conversation = { id: v.id, organizationId, kind: v.kind, name: v.name, createdAt: v.createdAt };
  if (v.displayName === undefined) return base;
  if (typeof v.displayName !== "string" || !v.displayName.trim() || v.displayName.length > 150 || typeof v.preview !== "string" || v.preview.length > 160
    || !date(v.lastActivity) || !Number.isSafeInteger(v.unreadCount) || Number(v.unreadCount)<0
    || ![null,"PUBLIC","PRIVATE"].includes(v.visibility as string | null) || typeof v.description !== "string" || v.description.length>1000
    || typeof v.archived!=="boolean" || typeof v.joined!=="boolean" || typeof v.canManage!=="boolean" || !Number.isSafeInteger(v.revision) || Number(v.revision)<0) return null;
  return {...base,displayName:v.displayName,preview:v.preview,lastActivity:v.lastActivity,unreadCount:Number(v.unreadCount),visibility:v.visibility as Conversation["visibility"],description:v.description,archived:v.archived,joined:v.joined,canManage:v.canManage,revision:Number(v.revision)};
}
export function parseMessage(v: unknown, conversationId: string): ChatMessage | null {
  if (!object(v) || typeof v.id!=="string" || !isUuid(v.id) || v.conversationId!==conversationId || typeof v.senderId!=="string" || !isUuid(v.senderId) || !date(v.createdAt)) return null;
  const deleted = v.deletedAt !== undefined && v.deletedAt !== null;
  if (deleted ? !date(v.deletedAt) || v.body!==null : typeof v.body!=="string" || !v.body.trim() || v.body.length>4000) return null;
  const base: ChatMessage={id:v.id,conversationId,senderId:v.senderId,body:v.body as string|null,createdAt:v.createdAt};
  if(v.senderName===undefined) return deleted ? null : base;
  if(typeof v.senderName!=="string" || !v.senderName.trim() || v.senderName.length>150 || !(v.editedAt===null||date(v.editedAt)) || !(v.deletedAt===null||date(v.deletedAt))
    || !Number.isSafeInteger(v.version)||Number(v.version)<1 || !(v.replyTo===null||typeof v.replyTo==="string"&&isUuid(v.replyTo))
    || !(v.replyBody===null||typeof v.replyBody==="string"&&v.replyBody.length<=4000) || !(v.replySenderName===null||typeof v.replySenderName==="string"&&v.replySenderName.length<=150)
    || !Array.isArray(v.reactions)||v.reactions.length>6 || !v.reactions.every(r=>object(r)&&["👍","❤️","😂","🎉","👀","✅"].includes(String(r.emoji))&&Number.isSafeInteger(r.count)&&Number(r.count)>0&&typeof r.mine==="boolean")
    || new Set(v.reactions.map(r=>r.emoji)).size!==v.reactions.length || !Array.isArray(v.mentions)||v.mentions.length>20||!v.mentions.every(x=>typeof x==="string"&&isUuid(x))||new Set(v.mentions).size!==v.mentions.length) return null;
  return {...base,senderName:v.senderName,editedAt:v.editedAt as string|null,deletedAt:v.deletedAt as string|null,version:Number(v.version),replyTo:v.replyTo as string|null,replyBody:v.replyBody as string|null,replySenderName:v.replySenderName as string|null,reactions:v.reactions.map(r=>({emoji:r.emoji,count:r.count,mine:r.mine})),mentions:v.mentions};
}
function list<T extends { id: string }>(raw: unknown, limit: number, parse: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw) || raw.length > limit) return null;
  const values: T[] = [];
  for (const item of raw) { const value = parse(item); if (!value) return null; values.push(value); }
  return new Set(values.map(v => v.id)).size === values.length ? values : null;
}
export const parseConversations = (v: unknown, org: string) => list(v, 100, item => parseConversation(item, org));
export const parseMessages = (v: unknown, conversation: string) => list(v, 50, item => parseMessage(item, conversation));
export function chronological(messages: ChatMessage[]) {
  // Backend order is message_seq DESC (legacy servers use created_at DESC, id DESC).
  // Reverse the wire order instead of truncating timestamp precision through Date.parse.
  return [...messages].reverse();
}
export function chatError(status: number, mutation = false) {
  if (status === 401) return "Your session could not be verified. Sign in again.";
  if (status === 403 || status === 404) return "This conversation, member or workspace is unavailable, or your access has changed.";
  if (status === 409) return "This item changed, the channel is archived, or the retry key has different content. Refresh before trying again.";
  if (status === 410) return "This message has been deleted. Refresh the conversation.";
  if (status === 429) return "Messaging is busy. Wait a moment, then try again.";
  if (status === 400 || status === 415) return "Choose another member, or enter a message of 1–4000 characters.";
  return mutation ? "The result could not be confirmed. Refresh before trying again; the request may have completed." : "Messages could not load. Refresh to try again.";
}
