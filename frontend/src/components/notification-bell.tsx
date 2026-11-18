"use client";

// Includes Feather-style icon geometry; conservative upstream attribution is in
// THIRD_PARTY_NOTICES.md and licenses/Feather-MIT.txt.

import { useEffect, useRef, useState } from "react";
import { collaborationError, object, parseNotification, parsePage, type Notification, type Page } from "@/lib/collaboration";
import { WorkspaceDialog } from "./workspace-dialog";
export function NotificationBell({ organizationId }: { organizationId: string }) {
  const [count, setCount] = useState<number | null>(null);
  const [page, setPage] = useState<Page<Notification> | null>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const alive = useRef(true), busy = useRef(false);
  const base = `/api/organizations/${organizationId}/notifications`;
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${base}/unread-count`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw response.status;
        const data: unknown = await response.json();
        if (!object(data) || !Number.isSafeInteger(data.count) || Number(data.count) < 0) throw 502;
        if (!controller.signal.aborted) setCount(Number(data.count));
      } catch (status) { if (!controller.signal.aborted) setError(typeof status === "number" ? status : 502); }
    }
    void load();
    const focus = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", focus);
    return () => { alive.current = false; controller.abort(); window.removeEventListener("focus", focus); };
  }, [base, attempt]);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${base}?limit=20`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw response.status;
        const parsed = parsePage(await response.json(), v => parseNotification(v, organizationId)); if (!parsed) throw 502;
        if (!controller.signal.aborted) setPage(parsed);
      } catch (status) { if (!controller.signal.aborted) setError(typeof status === "number" ? status : 502); }
    }
    void load(); return () => controller.abort();
  }, [base, organizationId, open, attempt]);
  async function mark(item: Notification) {
    if (busy.current || item.readAt) return;
    busy.current = true; setPending(true); setError(null);
    try {
      const response = await fetch(`${base}/${item.id}/read`, { method: "PATCH", cache: "no-store" });
      if (!response.ok) throw response.status;
      if (!alive.current) return;
      // Read timestamp is display state only; the persisted idempotent read is authoritative.
      setPage(old => old ? { ...old, items: old.items.map(v => v.id === item.id ? { ...v, readAt: new Date().toISOString() } : v) } : old);
      setAttempt(n => n + 1);
    } catch (status) { if (alive.current) setError(typeof status === "number" ? status : 502); }
    finally { busy.current = false; if (alive.current) setPending(false); }
  }
  async function more() {
    if (!page?.nextCursor || busy.current) return;
    busy.current = true; setPending(true); setError(null);
    try {
      const response = await fetch(`${base}?limit=20&before=${encodeURIComponent(page.nextCursor)}`, { cache: "no-store" });
      if (!response.ok) throw response.status;
      const parsed = parsePage(await response.json(), v => parseNotification(v, organizationId)); if (!parsed) throw 502;
      if (alive.current) setPage(old => old ? { items: [...old.items, ...parsed.items.filter(v => !old.items.some(item => item.id === v.id))], nextCursor: parsed.nextCursor } : parsed);
    } catch (status) { if (alive.current) setError(typeof status === "number" ? status : 502); }
    finally { busy.current = false; if (alive.current) setPending(false); }
  }
  function refresh() { setPage(null); setError(null); setAttempt(n => n + 1); }
  return <><button type="button" className="notification-bell" aria-label={`Notifications${count === null ? "" : `, ${count} unread`}`} aria-haspopup="dialog" onClick={() => { setOpen(true); setPage(null); setError(null); setAttempt(n => n + 1); }}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M9 21h6" /></svg>{count !== null && count > 0 && <span className="notification-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>}</button>
    {open && <WorkspaceDialog title="Notifications" eyebrow="PROJECTFLOW / YOUR WORKSPACE" closeLabel="Close notifications" pending={pending} onClose={() => setOpen(false)}><div className="notification-panel"><button type="button" className="quiet-link" onClick={refresh} disabled={pending}>Refresh notifications</button>{error && <p role="alert" className="project-error">{collaborationError(error)}{error === 401 && <a className="quiet-link" href="/login">Sign in again</a>}</p>}{!page ? <p role="status" className="muted-copy">{error ? "Notifications could not load." : "Loading notifications…"}</p> : page.items.length === 0 ? <p className="muted-copy">You’re all caught up. New assignments and mentions will appear here.</p> : <ul className="notification-list">{page.items.map(item => <li key={item.id} className={item.readAt ? "" : "notification-unread"}><p>{item.kind === "MENTION" ? "You were mentioned in a task comment." : "You were assigned to a task."}</p><time dateTime={item.createdAt}>{new Date(item.createdAt).toISOString().replace("T", " ").slice(0, 16)} UTC</time><div className="comment-actions"><a className="quiet-link" href={`/dashboard?view=projects&organizationId=${item.organizationId}&projectId=${item.projectId}&taskId=${item.taskId}`}>Open task</a>{!item.readAt && <button type="button" className="quiet-link" disabled={pending} onClick={() => void mark(item)}>Mark as read</button>}{item.readAt && <span className="input-hint">Read</span>}</div></li>)}</ul>}{page?.nextCursor && <button type="button" className="dashboard-button subtle" disabled={pending} onClick={() => void more()}>Load older notifications</button>}</div></WorkspaceDialog>}
  </>;
}
