"use client";

import { useRef, useState } from "react";

type Result = { status: number | null; message: string; success: boolean };

export function CreateOrganizationButton() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  async function createOrganization() {
    if (inFlight.current || result?.success) return;
    inFlight.current = true;
    setPending(true);
    setResult(null);
    try {
      const response = await fetch("/api/organizations", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "luios technologies ".trim(), slug: "luios-technologies" }),
        cache: "no-store",
      });
      const data: unknown = await response.json().catch(() => null);
      const duplicate = response.status === 409 && data && typeof data === "object"
        && "code" in data && data.code === "SLUG_ALREADY_EXISTS";
      // Fixed messages only; upstream response text is never rendered or logged.
      const message = response.status === 201
        ? "Luios Technologies was created. The backend assigned you OWNER membership."
        : duplicate
          ? "The slug luios-technologies is already in use. This request did not create another organization."
          : response.status === 401
            ? "Your session could not be verified. Please sign in again."
            : response.status === 404
              ? "Your application profile is required before creating an organization."
              : response.status === 409
                ? "The organization request conflicts with existing data."
                : response.status === 400
                  ? "The organization details were rejected as invalid."
                  : response.status === 403
                    ? "The request was blocked. Open the dashboard using the configured site address."
                    : "The request could not be completed. It may have succeeded; check your organizations before retrying.";
      setResult({ status: response.status, message, success: response.status === 201 });
    } catch {
      setResult({ status: null, success: false,
        message: "Could not reach the server. The request may have succeeded; check your organizations before retrying." });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8" aria-busy={pending}>
      <h2 className="text-lg font-semibold">Temporary organization test</h2>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">
        Create luios technologies with the slug luios-technologies using your signed-in account.
      </p>
      <button type="button" className="primary-button mt-5" disabled={pending || result?.success} onClick={createOrganization}>
        Create Luios Technologies
      </button>
      <div className="mt-4 text-sm" aria-live="polite" aria-atomic="true">
        {pending && <p role="status" className="text-slate-500">Sending organization request…</p>}
        {result && <div className={result.success ? "text-emerald-700" : "notice"}>
          <p className="font-medium">{result.status === null ? "HTTP status: unavailable" : `HTTP status: ${result.status}`}</p>
          <p className="mt-1">{result.message}</p>
        </div>}
      </div>
    </section>
  );
}
