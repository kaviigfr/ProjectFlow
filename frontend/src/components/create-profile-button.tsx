"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Result = { status: number | null; message: string; success: boolean };
export function CreateProfileButton({ initialName = "" }: { initialName?: string }) {
  const router = useRouter();
  const inputId = useId();
  const inFlight = useRef(false);
  const [fullName, setFullName] = useState(initialName);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  async function createProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true; setPending(true); setResult(null);
    try {
      const response = await fetch("/api/users/me", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: fullName.trim() }), cache: "no-store",
      });
      const message = response.ok ? "Your profile is ready. Any existing profile was preserved."
        : response.status === 401 ? "Your session could not be verified. Please sign in again."
          : response.status === 400 ? "Enter a nonblank full name of at most 150 characters."
            : response.status === 403 ? "Open the dashboard using the configured site address and try again."
              : response.status === 409 ? "The profile request conflicts with existing account data."
                : "The request may have succeeded. Refresh to check your profile before retrying.";
      setResult({ status: response.status, message, success: response.ok });
      if (response.ok) router.refresh();
    } catch {
      setResult({ status: null, message: "Could not reach the server. Refresh to check your profile before retrying.", success: false });
    } finally { inFlight.current = false; setPending(false); }
  }
  return <section className="dashboard-card onboarding-card" aria-busy={pending}>
    <span className="section-overline">LET’S MAKE THIS YOURS</span><h2>First, a proper introduction.</h2>
    <p className="muted-copy">Create your application profile to get started. Your existing profile is always preserved.</p>
    <form onSubmit={createProfile} className="onboarding-form">
      <div><label htmlFor={inputId}>Full name</label><input id={inputId} value={fullName} onChange={event => setFullName(event.target.value)} autoComplete="name" required maxLength={150} placeholder="Your full name" disabled={pending} /></div>
      <button type="submit" className="dashboard-button" disabled={pending || !fullName.trim()}>{pending ? "Creating profile…" : "Create My Profile"}</button>
    </form>
    <div aria-live="polite" aria-atomic="true">{result && <p className={result.success ? "form-success" : "form-error"}>
      <strong>{result.status === null ? "HTTP status unavailable" : `HTTP ${result.status}`}</strong> · {result.message}
    </p>}</div>
  </section>;
}
