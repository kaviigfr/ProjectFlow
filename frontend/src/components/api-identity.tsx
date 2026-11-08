"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

type Result = { kind: "loading" } | { kind: "success"; id: string } | { kind: "error"; message: string; unauthorized: boolean };

export function ApiIdentity() {
  const [result, setResult] = useState<Result>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/users/me", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) setResult({ kind: "error", message: data.error || "Unable to load your API identity.", unauthorized: response.status === 401 });
        else setResult({ kind: "success", id: data.id });
      } catch {
        if (!controller.signal.aborted) setResult({ kind: "error", message: "Could not connect. Check your connection and try again.", unauthorized: false });
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8" aria-busy={result.kind === "loading"}>
      <div className="flex items-center gap-3"><span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-indigo-50 text-indigo-700">↗</span><h2 className="text-lg font-semibold">Your API connection</h2></div>
      <p className="mt-3 text-sm leading-relaxed text-slate-600">Verify your account with the ProjectFlow API.</p>
      <div className="mt-6" aria-live="polite" aria-atomic="true">
        {result.kind === "loading" && <p role="status" className="animate-pulse text-sm text-slate-500">Verifying your API identity…</p>}
        {result.kind === "success" && <><p className="text-sm font-medium text-emerald-700">✓ Connected and authenticated</p><dl className="mt-4"><dt className="text-xs font-semibold uppercase tracking-wider text-slate-500">User ID</dt><dd className="mt-2 break-all rounded-lg bg-slate-50 p-3 font-mono text-sm text-slate-800">{result.id}</dd></dl></>}
        {result.kind === "error" && <><p role="alert" className="notice">{result.message}</p><div className="mt-4 flex flex-wrap items-center gap-4"><button className="secondary-button" onClick={() => { setResult({ kind: "loading" }); setAttempt(a => a + 1); }}>Try again</button>{result.unauthorized && <Link className="text-link text-sm" href="/login">Sign in again</Link>}</div></>}
      </div>
    </section>
  );
}
