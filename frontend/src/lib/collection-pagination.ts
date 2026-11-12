import { isUuid } from "./projects.ts";
import { parseMembers } from "./tasks.ts";
export type CollectionPage<T> = { items: T[]; nextCursor: string | null; totalCount: number };
export function collectionQuery(params: URLSearchParams, searchable = false): URLSearchParams | null {
  const allowed = searchable ? ["limit", "cursor", "q"] : ["limit", "cursor"];
  for (const key of params.keys()) if (!allowed.includes(key) || params.getAll(key).length !== 1) return null;
  const limit = params.get("limit");
  if (limit !== null && (!/^[1-9][0-9]?$/.test(limit) || Number(limit) > 50)) return null;
  const cursor = params.get("cursor");
  if (cursor !== null && (!/^[A-Za-z0-9_-]+$/.test(cursor) || cursor.length > 1024)) return null;
  const q = params.get("q");
  if (q !== null && (q.length > 100 || /[\x00-\x1f\x7f-\x9f]/.test(q))) return null;
  return new URLSearchParams(params);
}
export const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
export const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export function parseCollection<T>(raw: unknown, parse: (item: unknown) => T | null): CollectionPage<T> | null {
  if (!object(raw) || !Array.isArray(raw.items) || raw.items.length > 50 || !count(raw.totalCount) || raw.totalCount < raw.items.length
    || !(raw.nextCursor === null || (typeof raw.nextCursor === "string" && /^[A-Za-z0-9_-]+$/.test(raw.nextCursor) && raw.nextCursor.length <= 1024 && raw.items.length > 0))) return null;
  const items: T[] = [];
  for (const item of raw.items) { const value = parse(item); if (value === null) return null; items.push(value); }
  const ids = items.map(v => object(v) ? v.id ?? v.userId : undefined).filter(v => v !== undefined);
  if (new Set(ids).size !== ids.length) return null;
  return { items, nextCursor: raw.nextCursor, totalCount: raw.totalCount };
}
export type OrganizationItem = { id: string; name: string; slug: string; membershipRole: "OWNER" | "ADMIN" | "MEMBER" | null };
export function parseOrganization(v: unknown): OrganizationItem | null {
  if (!object(v) || (typeof v.id !== "string" || !isUuid(v.id)) || typeof v.name !== "string" || !v.name.trim() || typeof v.slug !== "string") return null;
  return { id: v.id, name: v.name, slug: v.slug, membershipRole: v.membershipRole === "OWNER" || v.membershipRole === "ADMIN" || v.membershipRole === "MEMBER" ? v.membershipRole : null };
}
export function parseMemberPage(raw: unknown) {
  const page = parseCollection(raw, v => parseMembers([v])?.[0] ?? null);
  if (!page || !object(raw) || !count(raw.memberCount) || !count(raw.ownerCount) || raw.ownerCount > raw.memberCount || !count(raw.totalCount) || raw.totalCount > raw.memberCount || typeof raw.q !== "string" || raw.q.length > 100) return null;
  return { ...page, memberCount: raw.memberCount, ownerCount: raw.ownerCount, q: raw.q };
}
