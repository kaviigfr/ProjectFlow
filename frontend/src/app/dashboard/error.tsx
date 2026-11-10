"use client";
import Link from "next/link";
export default function DashboardError({ reset }: { reset: () => void }) {
  return <main className="dashboard dashboard-loading"><section className="dashboard-card error-card">
    <span className="section-overline">LET’S TRY THAT AGAIN</span><h1>Unable to open your workspace</h1>
    <p className="muted-copy">Your workspace couldn’t load. Try again, or sign in to refresh your session.</p>
    <div className="error-actions"><button className="dashboard-button" onClick={reset}>Try again</button><Link className="quiet-link" href="/login">Sign in again</Link></div>
  </section></main>;
}
