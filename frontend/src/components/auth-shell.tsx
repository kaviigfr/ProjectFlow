
import Link from "next/link";

export function Brand() {
  return (
    <Link href="/" className="liquid-auth-brand">
      <span className="liquid-auth-brand-mark" aria-hidden="true">P</span>
      <span>ProjectFlow</span>
    </Link>
  );
}

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="liquid-auth">
      <div className="liquid-auth-layout">
        <section className="liquid-auth-story">
          <Brand />

          <div className="liquid-auth-story-content">
            <span className="liquid-auth-kicker">
              THE FUTURE OF FOCUSED WORK
            </span>

            <h1>
              Make space for
              <span> extraordinary work.</span>
            </h1>

            <p>
              Your projects, people, and priorities.
              Beautifully connected in one place.
            </p>

            <div className="liquid-auth-preview" aria-hidden="true">
              <div className="liquid-preview-top">
                <span className="liquid-preview-dot" />
                <span>YOUR WORKSPACE</span>
                <span>✦</span>
              </div>

              <div className="liquid-preview-heading">
                <span>Everything in motion.</span>
                <strong>One clear direction.</strong>
              </div>

              <div className="liquid-preview-items">
                <div><span>01</span> Plan with clarity <b>✓</b></div>
                <div><span>02</span> Build together <b>✓</b></div>
                <div><span>03</span> Deliver confidently <b>↗</b></div>
              </div>
            </div>
          </div>

          <p className="liquid-auth-footnote">
            Less noise. More momentum.
          </p>
        </section>

        <section className="liquid-auth-form-side">
          <div className="liquid-auth-mobile-brand">
            <Brand />
          </div>

          <div className="liquid-auth-card">
            {children}
          </div>

          <p className="liquid-auth-form-footer">
            A clearer place to make progress.
          </p>
        </section>
      </div>
    </main>
  );
}
