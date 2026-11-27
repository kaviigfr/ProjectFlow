"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function ProfileSettings({ fullName, email, missing }: { fullName?: string; email: string; missing: boolean }) {
  const id = useId();
  const router = useRouter();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const name = draft ?? fullName ?? "";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !name.trim() || name.trim() === fullName) return;
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/users/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: name.trim() }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        setFeedback({ message: response.status === 401 ? "Sign in again to edit your profile." : "Could not save your display name. Refresh and try again.", error: true });
        return;
      }
      setFeedback({ message: "Display name saved.", error: false });
      router.refresh();
    } catch {
      setFeedback({ message: "Could not confirm the update. Refresh to check your display name.", error: true });
    } finally {
      setSaving(false);
    }
  }

  return <section id="profile-settings" className="dashboard-card">
    <span className="section-overline">PERSONAL</span>
    <h2>Your profile</h2>
    <dl className="settings-facts"><div><dt>Email</dt><dd>{email}</dd></div></dl>
    {fullName === undefined ? <p className="muted-copy">{missing ? "Create your profile to set a display name." : "Your profile is unavailable."}</p> :
      <form className="onboarding-form" onSubmit={save} aria-busy={saving}>
        <div>
          <label htmlFor={id}>Display name</label>
          <input id={id} value={name} onChange={event => setDraft(event.target.value)} autoComplete="name" maxLength={150} required disabled={saving} />
        </div>
        <button type="submit" className="dashboard-button" disabled={saving || !name.trim() || name.trim() === fullName}>
          {saving ? "Saving…" : "Save display name"}
        </button>
      </form>}
    {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "form-error" : "form-success"}>{feedback.message}</p>}
  </section>;
}
