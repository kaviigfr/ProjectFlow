# Public release review — 2026-11-18

Copyright (C) 2026 AMKGeethika

Worktree: `/tmp/projectflow-agpl-public-release`, branch
`chore/agpl-public-release`, baseline `a779a21`. Only this worktree was edited.
The original team-chat worktree, services, databases, configuration and GitHub
settings were not touched. No recovery flow was activated.

## Assessment — final source-only decision

**GO for publishing the source repository after the separately authorized GitHub
publication procedure.** User approved AGPL-3.0-only, the original copyright
holder, publication of existing author metadata/historical local paths and
retention of Git history. No unresolved local source-release blocker is identified.
The historical favicon uncertainty below is resolved by the matching release
package, not by an assumption that all starter versions share an icon.

**Binary/container release: NO-GO / outside approved scope.** Actual artifact/layer
inventories, full native/Maven/JDK notices and required source/relinking materials
are not completed. See DISTRIBUTION-OBLIGATIONS.md. Local build success is not
permission to publish binaries, images or a hosted deployment.

## Verified / corrected

- Project metadata selects AGPL-3.0-only; original ownership notice is exactly
  `Copyright (C) 2026 AMKGeethika`. Full legal text is unmodified. Standard
  license-text examples mentioning later versions do not change this explicit
  project grant. Existing third-party notices are preserved.
- All five public starter SVGs match Next.js v15.0.0 template files byte-for-byte.
  No source reference to them was found; they are removed. Next MIT text is
  retained for history with both 2024 and 2025 Vercel notices. No trademark
  permission is claimed.
- The auto-discovered starter favicon is replaced with an original AGPL SVG.
  The build discovers `/icon.svg`; it no longer includes `/favicon.ico`.
- Inline team/bell geometry receives conservative Feather MIT attribution,
  including the complete pinned upstream notice. No geometry was changed.
- Static asset scan found no other bundled image/font/media/archive files in
  tracked source. CSS uses system/fallback fonts; no downloaded font is bundled.
- All 458 npm lock entries declare licenses. Dependency versions/graph are
  unchanged. Inventory includes optional platform variants; libvips' installed
  README exposes additional native-library obligations beyond npm metadata.
- README now states the shared Auth/application database requirement, Java 25 /
  CI Node 24, npm ci, server environment configuration and restricted runtime
  Flyway override. Frontend setup uses npm ci. Commands were checked against
  actual configuration; interactive onboarding was not rerun against services.
- SECURITY.md has exact manual GitHub setup/verification instructions and no
  invented email or claim that reporting is already enabled. GitHub documents
  private reporting for public repositories, so its verification is a separate
  publication-step action, not an assumed private-repository capability.
- Two personal home-directory socket paths were replaced in the current
  `docs/PHASE-13-final-verification.md`; historical copies remain unchanged.

## Resolved provenance and remaining publication actions

The historical `frontend/src/app/favicon.ico` first appeared in commit
`a1469f704c813f1043d9f1b766cc1dd25d9aab80`; its only historical Git blob is
`af98450595e8b8efd9e505cddc5ed705b665a4d8` (15,086 bytes), SHA-256:

```text
c28fdd2a4f31e2dc64f653962286da5c82a4cdfc518b242d32812c624e9a19a4
```

It is byte-identical to all eight favicon templates in the locally cached
`create-next-app@16.4.5` tarball. SHA-512 cache integrity was verified against
cached npm registry metadata. The package declares MIT and identifies Vercel's
official Next.js repository. The first frontend commit also used Next.js 16.4.5.
This is reliable local package/metadata evidence, not a new live registry
attestation or proof of the historical shell command that generated the app.
Earlier v14/v15/v16.0 candidate mismatches are superseded by this exact match.
The provenance blocker is resolved; retain history without rewriting it.

`licenses/Next-MIT.txt` retains the unmodified 2024 Vercel text for older starter
assets; `licenses/Next-2025-MIT.txt` preserves the unmodified 2025 Vercel text
from installed Next.js 16.4.6, matching the official upstream license notice.
Both are referenced by project attribution and hash evidence. MIT permissions
are not replaced by the project AGPL declaration. No trademark endorsement is
claimed.

Original ProjectFlow ownership and historical metadata disclosure are approved
by the user. No additional contributor dispute is established. Existing
third-party notices/licenses remain applicable.

The remaining steps are publication operations, not concealed local failures:
review/push the branch only with separate approval, run normal private PR CI,
review newer remote public-scope content, merge only with approval, then change
visibility only with approval and immediately enable/verify private reporting.
The exact order is in `docs/PUBLIC-RELEASE-CHECKLIST.md`. No new remote CI run,
GitHub setting, source offer or production security result is claimed here.

## Commands and observed results

Executed only in the release worktree (frontend commands from `frontend/`):

- `npm ci --ignore-scripts --no-audit --no-fund --fetch-retries=0 --fetch-timeout=60000`:
  PASS, 380 platform-selected packages installed; lockfile graph unchanged.
  Local Node 26.13.0/npm 11.20.0 differs from CI Node 24; no Node 24 claim is made.
  npm emitted an ESLint 9 support/deprecation notice; no upgrade was performed.
- `npm run lint`: PASS.
- `node --test tests/security-headers.test.mjs tests/security-ci.test.mjs tests/auth-errors.test.mjs`:
  PASS, 14 tests, zero skips/failures. Node emitted its module-format warning;
  package module semantics were left unchanged.
- `NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_SUPABASE_URL= NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY= NEXT_PUBLIC_API_URL=http://127.0.0.1:9 npm run build`:
  PASS, Next.js 16.4.6 production webpack build, including TypeScript and `/icon.svg`.
  No hosted Auth endpoint, real credentials or application server was used.
- `npx --no-install next typegen` and `npx --no-install tsc --noEmit`: PASS.
- Python JSON/XML/SVG parsing, project license metadata, saved license SHA-256
  comparisons, wrapper/migration/workflow byte-preservation, dependency-graph
  comparison and local Markdown-link checks: PASS.
- `git diff --check`: PASS before staging. The full staged check flags the
  existing trailing space at `licenses/maven-wrapper-NOTICE.txt:7`, copied
  verbatim from upstream. It is intentionally preserved, not a source defect.
  `git diff --cached --check -- . ':!licenses/maven-wrapper-NOTICE.txt'`
  passes; the isolated NOTICE also passes with only its existing trailing-space
  diagnostic disabled, and its SHA-256 remains identical to the recorded source.
  No security check is weakened.
- Gitleaks 8.30.1 `git . --log-opts=--all --redact=100 --no-banner --exit-code=1`:
  exit 0, zero findings across 51 locally reachable commits.
- Gitleaks 8.30.1 `stdin --redact=100 --no-banner --exit-code=1` over current
  tracked/nonignored source: exit 1, two findings. Both were matched privately
  to the exact previously audited non-secret policy sentences in
  `docs/PHASE-15B-free-hosting.md` and `docs/PHASE-15C-hosting-validation.md`.
  This is a reviewed false-positive result, not a raw exit-0 source scan.
  No gate, exclusion or severity threshold was changed.

An initial lint invocation from the repository root failed because the root has
no package.json; the corrected invocation from frontend passed. No application
code defect or suppressed test failure was involved.

The focused tests, lint and production build were repeated for finalization;
all passed. The source license/attribution checks were repeated after the
provenance update. A post-commit full-history scan must also pass before handoff.

No full Maven suite, browser E2E, container build, runtime header probe or broad
vulnerability scan was needed for notice/asset-only changes. No existing service
was started/stopped. Backend POM change was XML/metadata checked, not repackaged.
Generated dependencies/build output/type cache are ignored and must not be added
to a source release. The earlier remote-log/artifact audit remains historical
evidence; it was not repeated or extended to unavailable/deleted material here.
