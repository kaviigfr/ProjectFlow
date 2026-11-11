"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { Member } from "@/lib/tasks";
import { activityLabel, collaborationError, parseActivity, parseComment, parsePage, type Activity, type Comment, type Page } from "@/lib/collaboration";
const timestamp = (value: string) => new Date(value).toISOString().replace("T", " ").slice(0, 16) + " UTC";
export function TaskDiscussion({ organizationId, projectId, taskId, userId, members, onPending }: {
  organizationId: string; projectId: string; taskId: string; userId: string | null; members: Member[] | null; onPending: (pending: boolean) => void;
}) {
  const id = useId();
  const base = `/api/organizations/${organizationId}/projects/${projectId}/tasks/${taskId}`;
  const [comments, setComments] = useState<Page<Comment> | null>(null);
  const [activity, setActivity] = useState<Page<Activity> | null>(null);
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<Comment | null>(null);
  const [editBody, setEditBody] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const alive = useRef(true), busy = useRef(false), requestId = useRef<string | null>(null);
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    async function load() {
      const results = await Promise.allSettled(["comments", "activity"].map(async resource => {
        const response = await fetch(`${base}/${resource}?limit=20`, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw response.status;
        const raw: unknown = await response.json();
        const parsed = resource === "comments" ? parsePage(raw, v => parseComment(v, organizationId, taskId)) : parsePage(raw, v => parseActivity(v, organizationId, taskId));
        if (!parsed) throw 502; return parsed;
      }));
      if (controller.signal.aborted) return;
      if (results[0].status === "fulfilled") setComments(results[0].value as Page<Comment>);
      if (results[1].status === "fulfilled") setActivity(results[1].value as Page<Activity>);
      const failed = results.find(r => r.status === "rejected");
      if (failed?.status === "rejected") setError(typeof failed.reason === "number" ? failed.reason : 502);
    }
    void load(); return () => { alive.current = false; controller.abort(); };
  }, [base, organizationId, taskId, attempt]);
  function refresh() { setEditing(null); setDeleting(null); setError(null); setComments(null); setActivity(null); setAttempt(n => n + 1); }
  async function more(resource: "comments" | "activity") {
    const cursor = resource === "comments" ? comments?.nextCursor : activity?.nextCursor;
    if (!cursor || busy.current) return;
    busy.current = true; setReading(true); setError(null);
    try {
      const response = await fetch(`${base}/${resource}?limit=20&before=${encodeURIComponent(cursor)}`, { cache: "no-store" });
      if (!response.ok) throw response.status;
      const raw: unknown = await response.json(); if (!alive.current) return;
      if (resource === "comments") {
        const parsed = parsePage(raw, v => parseComment(v, organizationId, taskId)); if (!parsed) throw 502;
        setComments(old => old ? { items: [...old.items, ...parsed.items.filter(item => !old.items.some(v => v.id === item.id))], nextCursor: parsed.nextCursor } : parsed);
      } else {
        const parsed = parsePage(raw, v => parseActivity(v, organizationId, taskId)); if (!parsed) throw 502;
        setActivity(old => old ? { items: [...old.items, ...parsed.items.filter(item => !old.items.some(v => v.id === item.id))], nextCursor: parsed.nextCursor } : parsed);
      }
    } catch (status) { if (alive.current) setError(typeof status === "number" ? status : 502); }
    finally { busy.current = false; if (alive.current) setReading(false); }
  }
  async function mutate(method: "POST" | "PATCH" | "DELETE", comment?: Comment) {
    if (busy.current) return;
    busy.current = true; setPending(true); onPending(true); setError(null); setNotice("");
    try {
      if (method === "POST") requestId.current ??= crypto.randomUUID();
      const input = method === "POST" ? { body, requestId: requestId.current } : { body: editBody, version: comment?.version };
      const response = await fetch(`${base}/comments${comment ? `/${comment.id}` : ""}${method === "DELETE" ? `?version=${comment!.version}` : ""}`, {
        method, cache: "no-store", ...(method !== "DELETE" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) } : {}),
      });
      if (!alive.current) return;
      if (!response.ok) throw response.status;
      if (method !== "DELETE") {
        const parsed = parseComment(await response.json(), organizationId, taskId, comment?.id); if (!parsed) throw 502;
        if (!alive.current) return;
        if (method === "POST") { setBody(""); requestId.current = null; }
      }
      setEditing(null); setDeleting(null); setNotice(method === "DELETE" ? "Comment deleted." : "Comment saved."); refresh();
    } catch (status) { if (alive.current) setError(typeof status === "number" ? status : 502); }
    finally { busy.current = false; if (alive.current) { setPending(false); onPending(false); } }
  }
  function mention(value: string, edit = false) {
    if (!value) return;
    const append = (old: string) => `${old}${old && !old.endsWith(" ") ? " " : ""}@[${value}] `;
    const next = append(edit ? editBody : body);
    if (next.length > 5000) { setError(400); return; }
    if (edit) setEditBody(next); else { setBody(next); requestId.current = null; }
  }
  function memberSelect(edit = false) { return <label className="mention-picker">Mention a member<select aria-label={edit ? "Mention member in edit" : "Mention member"} value="" disabled={pending || members === null} onChange={event => mention(event.target.value, edit)}><option value="">Choose a workspace member</option>{members?.map(member => <option key={member.id} value={member.id}>{member.fullName} · {member.id.slice(0, 8)}</option>)}</select></label>; }
  function content(text: string) {
    return text.split(/(@\[[0-9a-fA-F-]{36}\])/g).map((part, index) => /^@\[[0-9a-fA-F-]{36}\]$/.test(part) ? <span className="comment-mention" key={index}>@{members?.find(m => m.id.toLowerCase() === part.slice(2, -1).toLowerCase())?.fullName || "member"}</span> : part);
  }
  return <section className="task-discussion" aria-label="Task discussion and activity">
    <div className="discussion-heading"><h3>Discussion</h3><button type="button" className="quiet-link" disabled={pending || reading} onClick={refresh}>Refresh discussion</button></div>
    {error && <div className="project-error" role="alert">{collaborationError(error)}{error === 401 && <a className="quiet-link" href="/login">Sign in again</a>}</div>}
    <p role="status" className="form-success">{notice}</p>
    {userId && <form className="comment-composer project-form" onSubmit={event => { event.preventDefault(); void mutate("POST"); }}>
      <label htmlFor={`${id}-comment`}>Add a comment</label><textarea id={`${id}-comment`} value={body} maxLength={5000} rows={3} required disabled={pending} onChange={event => { setBody(event.target.value); requestId.current = null; }} />
      {memberSelect()}<p className="input-hint">Plain text · up to 5,000 characters. Mentions use an exact member ID; display names alone do not notify.</p><button className="dashboard-button" disabled={pending || reading || !body.trim()}>{pending ? "Saving…" : "Post comment"}</button>
    </form>}
    {!comments ? <p className="muted-copy" role="status">{error ? "Comments could not load. Refresh to retry." : "Loading comments…"}</p> : comments.items.length === 0 ? <p className="muted-copy">No comments yet. Start the conversation.</p> : <ol className="comment-list">{comments.items.map(comment => <li key={comment.id}><article aria-label={`Comment by ${comment.authorName || "Former member"}`}>
      <header><strong>{comment.authorName || "Former member"}</strong><time dateTime={comment.createdAt}>{timestamp(comment.createdAt)}{comment.version > 1 && !comment.deletedAt ? " · edited" : ""}</time></header>
      {comment.deletedAt ? <p className="muted-copy">Comment deleted.</p> : editing?.id === comment.id ? <form className="project-form" onSubmit={event => { event.preventDefault(); void mutate("PATCH", editing); }}><label htmlFor={`${id}-edit`}>Edit comment</label><textarea autoFocus id={`${id}-edit`} value={editBody} maxLength={5000} required disabled={pending} onChange={event => setEditBody(event.target.value)} />{memberSelect(true)}<div className="comment-actions"><button type="button" className="dashboard-button subtle" disabled={pending} onClick={() => setEditing(null)}>Cancel edit</button><button className="dashboard-button" disabled={pending || !editBody.trim() || editBody === editing.body}>Save comment</button></div></form> : <p className="comment-body">{content(comment.body || "")}</p>}
      {!comment.deletedAt && comment.authorId === userId && editing?.id !== comment.id && <div className="comment-actions"><button type="button" className="quiet-link" disabled={pending} onClick={() => { setEditing(comment); setEditBody(comment.body || ""); setDeleting(null); }}>Edit comment</button>{deleting === comment.id ? <><span>Delete this comment permanently?</span><button type="button" className="quiet-link" autoFocus disabled={pending} onClick={() => setDeleting(null)}>Cancel deletion</button><button type="button" className="quiet-link" disabled={pending} onClick={() => void mutate("DELETE", comment)}>Confirm delete</button></> : <button type="button" className="quiet-link" disabled={pending} onClick={() => setDeleting(comment.id)}>Delete comment</button>}</div>}
    </article></li>)}</ol>}
    {comments?.nextCursor && <button type="button" className="dashboard-button subtle" disabled={pending || reading} onClick={() => void more("comments")}>Load older comments</button>}
    <h3>Activity</h3>{!activity ? <p className="muted-copy" role="status">{error ? "Activity could not load. Refresh to retry." : "Loading activity…"}</p> : activity.items.length === 0 ? <p className="muted-copy">No recorded activity yet.</p> : <ol className="activity-timeline">{activity.items.map(event => <li key={event.id}><p><strong>{event.actorName || "Former member"}</strong> {activityLabel(event)}{["STATUS_CHANGED", "PRIORITY_CHANGED"].includes(event.eventType) && <span> · {event.beforeValue} → {event.afterValue}</span>}</p><time dateTime={event.createdAt}>{timestamp(event.createdAt)}</time></li>)}</ol>}
    {activity?.nextCursor && <button type="button" className="dashboard-button subtle" disabled={pending || reading} onClick={() => void more("activity")}>Load older activity</button>}
  </section>;
}
