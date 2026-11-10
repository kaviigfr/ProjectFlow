"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Result = { status: number | null; message: string; success: boolean };
export function CreateOrganizationButton() {
  const router = useRouter();
  const id = useId();
  const inFlight = useRef(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  async function createOrganization(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || result?.success) return;
    inFlight.current = true; setPending(true); setResult(null);
    try {
      const response = await fetch("/api/organizations", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), slug }), cache: "no-store",
      });
      const data: unknown = await response.json().catch(() => null);
      const duplicate = response.status === 409 && data && typeof data === "object" && "code" in data && data.code === "SLUG_ALREADY_EXISTS";
      const message = response.status === 201 ? "Organization created. The server assigned you OWNER membership."
        : duplicate ? "That slug is already in use. Choose a different slug; no additional organization was created."
          : response.status === 401 ? "Your session could not be verified. Please sign in again."
            : response.status === 404 ? "Create your application profile before creating an organization."
              : response.status === 409 ? "The organization request conflicts with existing data."
                : response.status === 400 ? "Check the organization name and slug and try again."
                  : response.status === 403 ? "Open the dashboard using the configured site address and try again."
                    : "The request may have succeeded. Refresh to check your organizations before retrying.";
      setResult({ status: response.status, message, success: response.status === 201 });
      if (response.status === 201) router.refresh();
    } catch {
      setResult({ status: null, success: false, message: "Could not reach the server. Refresh to check your organizations before retrying." });
    } finally { inFlight.current = false; setPending(false); }
  }
  return <section className="dashboard-card onboarding-card" aria-busy={pending}>
    <span className="section-overline">A PLACE FOR YOUR TEAM</span><h2>Create an organization</h2>
    <p className="muted-copy">Give your shared workspace a name. You’ll receive OWNER membership automatically.</p>
    <form onSubmit={createOrganization} className="onboarding-form organization-form">
      <div><label htmlFor={`${id}-name`}>Organization name</label><input id={`${id}-name`} value={name} required maxLength={150} autoComplete="organization" placeholder="Your organization" disabled={pending || result?.success} onChange={event => {
        setName(event.target.value);
        if (!slugEdited) setSlug(event.target.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100));
      }} /></div>
      <div><label htmlFor={`${id}-slug`}>Workspace slug</label><input id={`${id}-slug`} value={slug} required maxLength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" aria-describedby={`${id}-hint`} autoCapitalize="none" spellCheck={false} placeholder="your-organization" disabled={pending || result?.success} onChange={event => { setSlugEdited(true); setSlug(event.target.value); }} /><p id={`${id}-hint`} className="input-hint">Lowercase letters, numbers, and single hyphens.</p></div>
      <button type="submit" className="dashboard-button" disabled={pending || result?.success || !name.trim() || !slug}>{pending ? "Creating organization…" : "Create Organization"}</button>
    </form>
    <div aria-live="polite" aria-atomic="true">{result && <p className={result.success ? "form-success" : "form-error"}>
      <strong>{result.status === null ? "HTTP status unavailable" : `HTTP ${result.status}`}</strong> · {result.message}
    </p>}</div>
  </section>;
}
