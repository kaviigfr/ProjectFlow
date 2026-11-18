# Source-only public release checklist

Copyright (C) 2026 AMKGeethika

Prepared on `chore/agpl-public-release` from committed baseline `a779a21` in the
isolated release worktree. Uncommitted team-chat and password-recovery work is
excluded. No Git history is rewritten.

## Source-release decisions and checks

- [x] User approved AGPL-3.0-only and the copyright notice above for original
  ProjectFlow code and project notices. Third-party ownership is preserved.
- [x] Include unmodified full AGPL text, project NOTICE and explicit version-3-only
  npm/Maven metadata; no blanket relabeling of third-party code.
- [x] Preserve Apache Wrapper headers, license and upstream NOTICE.
- [x] Preserve Next.js MIT notices for both 2024 and 2025 and Feather MIT notice.
- [x] Resolve historical favicon provenance against all eight cached
  create-next-app 16.4.5 template copies, with verified SHA-512 integrity.
- [x] Remove unused starter SVGs; replace the active starter favicon with an
  original SVG. Preserve notices for historical copies.
- [x] User approved existing author metadata and historical local paths for
  publication. Retain history; current portable documentation uses `$HOME`.
- [x] Review tracked source for credentials, dumps, generated keys, build output
  and saved auth state. Ignore rules do not replace history scanning.
- [x] Review README, SECURITY.md, CONTRIBUTING.md, environment examples,
  dependency inventory and source/binary obligation boundaries.
- [x] Run focused tests, lint, TypeScript, production build, documentation/license
  validation and redacted local full-history scan; see release review evidence.
- [x] Source-only scope: no node_modules, .next, target, JAR, image layers, dumps
  or credentials included. Local build output remains ignored.

**GO for source-only publication preparation.** No unresolved local source
licensing/provenance or genuine-secret blocker is identified. A local commit is
authorized; push/merge/visibility/publication remain separate manual actions.
This conclusion does not certify hosted security or binary redistribution.

## Exact publication sequence — instructions only

1. Review the release-preparation commit and full diff against current remote
   main, including any baseline commits. Confirm the intended branch/ref scope;
   changing visibility exposes every remote branch and retained public content.
2. With separate approval, push only `chore/agpl-public-release` while the
   repository is still private, and open a PR targeting `main`. Do not force-push.
3. Let normal PR CI run; require existing backend, frontend, history-secret and
   Chromium smoke jobs to pass on the proposed revision. Review any newer
   remote refs, Actions logs/artifacts and Dependabot content since the earlier
   audit. Do not treat this local validation as remote CI success.
4. With separate approval, merge the reviewed PR while private and verify the
   resulting main CI run. Recheck the exact release revision/history with full
   redaction; resolve any new finding before changing visibility.
5. Ensure no binary GitHub Releases, image packages, unwanted retained artifacts
   or secrets are being published as part of the source-only launch. Set up a
   named maintainer to monitor security reports; do not invent a public email.
6. With separate approval, use GitHub Settings → General → Danger Zone → Change
   repository visibility → Public. No history rewrite is required.
7. Immediately follow SECURITY.md: Settings → Security and quality → Advanced
   Security → Private vulnerability reporting → Enable. Verify Security →
   Advisories → Report a vulnerability as a non-admin; subscribe to security
   alerts. GitHub documents this feature for public repositories, so this is a
   publication-step action, not a previously verified private-repository setting.
8. Confirm GitHub recognizes the AGPL license, the README/policy links work and
   only intended source is offered. If creating a GitHub Release later, attach
   no JARs, frontend bundles or container images under this approval.

No step above was executed except local preparation and checks. If normal CI or
fresh public-scope checks find a blocker, stop publication and remediate it.

## Outside this source-only release

Binary/container redistribution requires the separate exact-payload inventory,
notices and required source/relinking materials described in
[distribution obligations](release/DISTRIBUTION-OBLIGATIONS.md). A modified
network deployment must offer the exact running version's Corresponding Source
and satisfy hosted security prerequisites. No hosted readiness or deployed
source offer is claimed. Clean interactive installation needs a correctly
aligned Auth/application database; setup was configuration-reviewed here, not
replayed against any existing service.

See [review evidence](release/REVIEW-RESULTS.md),
[asset provenance](release/asset-provenance.json) and
[license source hashes](release/license-sources.json).
