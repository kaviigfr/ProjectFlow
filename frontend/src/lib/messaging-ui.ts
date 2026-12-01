import type { Member } from "./tasks.ts";
import type { ChatMessage } from "./chat.ts";
export const normalizeMemberSearch=(s:string)=>s.trim().replace(/\s+/g,' ').toLowerCase();
export const conversationLabel=(c:{displayName?:string;name:string|null;kind:string})=>c.displayName?.trim()||c.name?.trim()||(c.kind==='DIRECT'?'Direct conversation':'Channel');
export const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(v=>v[0]).join('').toUpperCase()||'?';
export function sameMessageGroup(previous:ChatMessage|undefined,current:ChatMessage){
 const gap=previous?Date.parse(current.createdAt)-Date.parse(previous.createdAt):-1;
 return !!previous&&previous.senderId===current.senderId&&!previous.deletedAt&&!current.deletedAt&&gap>=0&&gap<300000;
}
export function memberLabel(m:Member){
 // A roster display reference, never an authentication/authorization credential.
 let hash=2166136261;for(const ch of m.id)hash=Math.imul(hash^ch.charCodeAt(0),16777619);
 return `${m.fullName} · ${m.role} · Ref ${(hash>>>0).toString(36).toUpperCase()}`;
}
