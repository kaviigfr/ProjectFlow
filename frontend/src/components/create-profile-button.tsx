"use client";

import { useRef, useState } from "react";

type Result = { status: number | null; message: string; success: boolean };

export function CreateProfileButton() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function createProfile() {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/users/me", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: "Kavija Geethika" }),
        cache: "no-store",
      });
      // Use fixed messages; never render or log arbitrary response contents.
      const message = response.ok
        ? "Your profile is ready. Any existing profile was preserved."
        : response.status === 401
          ? "Your session could not be verified. Please sign in again."
          : response.status === 400
            ? "The profile request was rejected as invalid."
            : response.status === 403
              ? "The request was blocked. Open the dashboard using the configured site address."
              : response.status === 409
                ? "The profile request conflicts with existing account data."
                : "The profile request could not be completed. It may have succeeded; retrying preserves an existing profile.";
      setResult({ status: response.status, message, success: response.ok });
    } catch {
      setResult({
        status: null,
        message: "Could not reach the server. The request may have succeeded; retrying preserves an existing profile.",
        success: false,
      });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8" aria-busy={pending}>
      <h2 className="text-lg font-semibold">Temporary profile test</h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Create your application profile with the name Kavija Geethika. An existing profile will be preserved.
      </p>
      <button type="button" className="primary-button mt-5" disabled={pending} onClick={createProfile}>
        Create My Profile
      </button>
      <div className="mt-4 text-sm" aria-live="polite" aria-atomic="true">
        {pending && <p role="status" className="text-slate-500">Sending profile request…</p>}
        {result && (
          <div className={result.success ? "text-emerald-700" : "notice"}>
            <p className="font-medium">{result.status === null ? "HTTP status: unavailable" : `HTTP status: ${result.status}`}</p>
            <p className="mt-1">{result.message}</p>
          </div>
        )}
      </div>
    </section>
  );
}
