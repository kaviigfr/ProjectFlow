"use client";
export default function DashboardError({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-md px-6 py-20"><h1 className="text-2xl font-semibold">Unable to open your workspace</h1><p className="my-5 text-slate-600">Please try again in a moment.</p><button className="primary-button" onClick={reset}>Try again</button></main>;
}
