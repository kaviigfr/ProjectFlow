import Link from "next/link";

export function Brand() {
  return <Link href="/" className="inline-flex items-center gap-3 text-xl font-bold tracking-tight"><span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-lg text-white">P</span>ProjectFlow</Link>;
}

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden auth-story p-12 lg:flex xl:p-20">
        <Brand />
        <div className="relative z-10 max-w-lg">
          <span className="mb-6 inline-block rounded-full border auth-story-badge px-4 py-2 text-sm">A little clarity. A lot of progress.</span>
          <h1 className="text-5xl font-semibold leading-tight tracking-tight xl:text-6xl">Great work starts<br />with a clear plan.</h1>
          <p className="mt-6 max-w-sm text-lg leading-relaxed auth-story-copy">Make room for what matters. Bring your projects, people, and next steps together.</p>
          <div aria-hidden="true" className="mt-10 space-y-3 rounded-2xl border auth-story-demo p-6">
            <div className="mb-5 flex items-center justify-between text-sm auth-story-copy"><span>One step closer</span><span className="auth-story-copy">→</span></div>
            {["Find your focus", "Bring the team together", "Move the work forward"].map((item, i) => <div key={item} className="flex items-center gap-3 rounded-lg auth-story-step p-3 text-sm"><span className="grid h-6 w-6 place-items-center rounded-full auth-story-number">{i === 0 ? "✓" : i + 1}</span>{item}</div>)}
          </div>
        </div>
        <p className="mt-10 text-sm auth-story-copy">Your next chapter, organized.</p>
        <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-32 h-96 w-96 rounded-full bg-indigo-600/20 blur-3xl" />
      </section>
      <section className="flex flex-col auth-panel px-6 py-8 sm:px-12 lg:justify-center xl:px-24">
        <div className="mb-12 lg:hidden"><Brand /></div>
        <div className="mx-auto w-full max-w-md">{children}</div>
      </section>
    </main>
  );
}
