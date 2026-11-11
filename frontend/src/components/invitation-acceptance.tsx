"use client";
import { useEffect, useRef, useState } from "react";
import { isUuid } from "@/lib/projects";
import { teamMessage } from "@/lib/team";
declare global { interface Window { __projectflowInvitationCapture?: Promise<boolean> } }
type Context = { hasInvitation: boolean; signedIn: boolean; email: string | null };
export function InvitationAcceptance() {
  const [context, setContext] = useState<Context | null>(null);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [joined, setJoined] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState("");
  const inFlight = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        if (window.__projectflowInvitationCapture && !await window.__projectflowInvitationCapture) throw Error();
        const response = await fetch("/api/invitations/context", { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw Error();
        const raw = await response.json();
        if (typeof raw.hasInvitation !== "boolean" || typeof raw.signedIn !== "boolean" || !(raw.email === null || typeof raw.email === "string")) throw Error();
        if (!controller.signal.aborted) setContext(raw);
      } catch { if (!controller.signal.aborted) setCode("UNAVAILABLE"); }
    }
    void load(); return () => controller.abort();
  }, [attempt]);
  async function accept(event: React.FormEvent) {
    event.preventDefault(); if (inFlight.current) return;
    inFlight.current = true; setPending(true);
    try {
      if (code === "PROFILE_NOT_FOUND") {
        const profile = await fetch("/api/users/me", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fullName: name.trim() }), cache: "no-store" });
        if (!profile.ok) { setCode(profile.status === 401 ? "UNAUTHORIZED" : "UNAVAILABLE"); return; }
      }
      const response = await fetch("/api/invitations/accept", { method: "POST", cache: "no-store" });
      const raw = await response.json();
      if (!response.ok) { setCode(typeof raw.code === "string" ? raw.code : "UNAVAILABLE"); return; }
      if (typeof raw.organizationId !== "string" || !isUuid(raw.organizationId)) { setCode("UNAVAILABLE"); return; }
      setCode(""); setJoined(raw.organizationId);
    } catch { setCode("UNAVAILABLE"); }
    finally { inFlight.current = false; setPending(false); }
  }
  return <section className="invitation-acceptance"><p className="eyebrow">YOUR NEXT CHAPTER, TOGETHER</p><h1 className="auth-heading">Join your team</h1>
    {!context && !code && <p role="status" className="auth-muted">Checking your invitation…</p>}
    {joined ? <><p className="form-success" role="status">Invitation accepted. You’re now a member of the workspace.</p><a className="primary-button" href={`/dashboard?view=team&organizationId=${joined}`}>Open your workspace</a></> : <>
      {code && <p className="notice" role="alert">{teamMessage(code)}</p>}
      {!context && code && <button className="secondary-button" onClick={() => { setCode(""); setAttempt(n => n + 1); }}>Try again</button>}
      {context && !context.hasInvitation && <p className="notice">Open the original invitation link to continue. This browser has no invitation, or its secure continuation has expired.</p>}
      {context?.hasInvitation && (!context.signedIn || code === "UNAUTHORIZED" || code === "INVITATION_EMAIL_MISMATCH") && <div className="invitation-actions"><p className="auth-muted">Sign in or create an account with the invited email. Your invitation will stay in this browser for one hour.</p><a className="primary-button" href="/login?next=invitation">Sign in</a><a className="text-link" href="/register?next=invitation">Create an account</a>{context.signedIn && <p className="auth-muted">Currently signed in as {context.email}. Sign out from the dashboard first to switch accounts.</p>}</div>}
      {context?.hasInvitation && context.signedIn && !["INVITATION_USED", "INVITATION_UNAVAILABLE", "INVITATION_NOT_FOUND", "ALREADY_MEMBER", "UNAUTHORIZED", "INVITATION_EMAIL_MISMATCH"].includes(code) && <form onSubmit={accept} className="invitation-actions"><p className="auth-muted">Accept using your verified email: {context.email}. Joining grants the role chosen by your team’s manager.</p>{code === "PROFILE_NOT_FOUND" && <div><label htmlFor="invite-name">Your full name</label><input id="invite-name" value={name} required maxLength={150} onChange={event => setName(event.target.value)} /><p className="auth-muted">Accept will also set up your application profile.</p></div>}<button className="primary-button" disabled={pending || (code === "PROFILE_NOT_FOUND" && !name.trim())}>{pending ? "Accepting…" : "Accept invitation"}</button></form>}
      {code === "ALREADY_MEMBER" && <a className="text-link" href="/dashboard?view=team">Open your workspace</a>}
    </>}
  </section>;
}
