"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function PasswordRecoveryForm({ kind, invalid = false }: { kind: "request" | "update"; invalid?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (pending || sent) return;
    const form = event.currentTarget, fields = new FormData(form);
    const body = kind === "request" ? { email: fields.get("email") } : { password: fields.get("password"), confirmation: fields.get("confirmation") };
    setPending(true); setError(""); setMessage("");
    try {
      const result = await fetch(`/api/auth/recovery/${kind === "request" ? "request" : "update"}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store", redirect: "error",
        body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
      });
      const data = await result.json();
      if (!result.ok) setError(typeof data.error === "string" ? data.error : "Recovery is unavailable. Request a new email.");
      else {
        form.reset(); setMessage(data.message); setSent(true);
        if (kind === "update") {
          router.replace("/login?password=updated");
          router.refresh();
        }
      }
    } catch { setError("The request may have succeeded. Check your email or try signing in before retrying."); }
    finally { setPending(false); }
  }
  return <>
    <p className="eyebrow">ACCOUNT RECOVERY</p>
    <h1 className="mt-3 text-3xl font-semibold tracking-tight auth-heading">{kind === "request" ? "Forgot your password?" : "Set a new password"}</h1>
    <p className="mb-8 mt-3 leading-relaxed auth-muted">{kind === "request" ? "Request an email for your account. Open its link in this same browser profile." : "Choose a password you know. Your existing account and workspace data are preserved."}</p>
    {invalid && <p role="alert" className="notice mb-5">This recovery link is invalid, expired or was opened in another browser. Request a new email here.</p>}
    <form onSubmit={submit} className="space-y-5" aria-busy={pending}>
      <fieldset disabled={pending || sent} className="space-y-5 disabled:opacity-70">
        <legend className="sr-only">{kind === "request" ? "Request recovery email" : "New password"}</legend>
        {kind === "request" ? <div><label htmlFor="recovery-email">Email address</label><input id="recovery-email" name="email" type="email" autoComplete="email" required maxLength={254} /></div> : <>
          <div><label htmlFor="recovery-password">New password</label><input id="recovery-password" name="password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></div>
          <div><label htmlFor="recovery-confirmation">Confirm new password</label><input id="recovery-confirmation" name="confirmation" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></div>
          <p className="text-xs auth-muted">Use at least 8 characters. Your account’s password policy also applies.</p>
        </>}
        <button className="primary-button w-full" type="submit">{pending ? "Please wait…" : kind === "request" ? "Send recovery email" : "Save new password"}</button>
      </fieldset>
      <div aria-live="polite" aria-atomic="true">
        {error && <p role="alert" className="notice">{error}</p>}
        {message && <p role="status" className="rounded-xl border auth-success p-4 text-sm leading-relaxed">{message}</p>}
      </div>
    </form>
    <p className="mt-8 text-center text-sm auth-muted"><Link className="text-link" href="/login">Back to sign in</Link></p>
  </>;
}
