# Internal messaging frontend — Phase 1

Implemented 2026-11-17 on `feature/team-chat`. The pre-existing untracked chat backend, V8 migration and ChatIntegrationTests were preserved; no migration or backend test was executed in this frontend task.

## Routes and security

Same-origin Next routes proxy the existing organization-scoped Spring endpoints:

| Next route | Methods / backend suffix |
| --- | --- |
| `/api/organizations/[organizationId]/chats` | GET `/chats` |
| `/api/organizations/[organizationId]/chats/direct` | POST `/chats/direct`, exactly `recipientId` |
| `/api/organizations/[organizationId]/chats/[conversationId]/messages` | GET/POST `/chats/[conversationId]/messages`, POST exactly `body` |

Each handler uses existing `verifiedSession`: Auth user verification precedes session-token use. Bearer tokens go only into the server-to-backend request, never component props/state or JSON responses. UUIDs, methods, query absence, JSON type/shape, self-recipient and the 1–4000-character message constraint are validated. Mutations require the configured exact Origin and reject cross-site fetch metadata. Bodies cannot supply organization, sender or conversation ownership.

Upstream fetches use no-store, reject redirects and have a ten-second timeout. Responses have private/no-store and no-referrer headers. Success data is validated against the endpoint's org/conversation/user scope and projected to public fields, with list caps and duplicate-ID rejection. Backend error bodies and exception details are never forwarded/logged. The backend remains the authority for organization membership and conversation participation.

## UI behavior

Messages navigation uses the selected workspace; switching workspaces in Messages updates its URL. The panel is keyed by organization and user, and threads by conversation. Requests are aborted/fenced when their scope disappears. Loading/error/empty states, paginated member search, explicit refresh and session-recovery links are included.

History reverses the backend's newest-first ordering without losing PostgreSQL sub-millisecond precision. Messages render as React text, preserve newlines and never use HTML injection. The composer prevents duplicate pending sends, preserves its draft on failure and requires refresh before retrying an uncertain result. Refreshing message history preserves the draft. Switching threads/workspaces, global dashboard refresh or reloading discards in-memory drafts.

Existing glass surface/border, text, input, focus and accent tokens supply dark/light styling. Columns stack on smaller screens, long text wraps, lists scroll and controls have visible labels/focus states.

## Validation

From `frontend/`:

```sh
node --test --test-concurrency=1 tests/chat.test.mjs tests/team.test.mjs tests/collection-pagination.test.mjs
node --test --test-concurrency=1 tests/chat-interaction.test.mjs tests/team-interaction.test.mjs
npm run lint
npx --no-install next typegen
npx --no-install tsc --noEmit
npm run build
```

- **29 unit/contract tests PASS**: 11 new chat cases plus existing Team and collection-pagination regressions. Covers verified-session/mutation-origin checks, rejected inputs, ownership spoofing, scope mismatches, field projection, error/token sanitization, caching/redirect policies, supported V8 kinds and microsecond ordering.
- **4 browser interaction tests PASS**, none skipped: one new chat test plus three existing Team/acceptance cases. The chat test exercises member selection/self exclusion, chronological plain-text rendering, one send, retained draft/explicit refresh after an uncertain result, mobile width, light-theme controls and late-response fencing after a workspace switch.
- Lint, route generation, TypeScript, production build and `git diff --check`: PASS. New routes are dynamic. Existing Node module-format warnings remain; package/dependency versions were not changed.
- The initial browser sandbox attempt could not bind its temporary loopback fixture server; focused browser tests were then run with that access and completed with cleanup passing. No production backend or database was needed.

Browser tests mock REST responses to isolate frontend behavior. This is not an end-to-end Supabase/Spring chat certification; the six backend integration passes are user-provided context, not newly executed results.

## Phase 1 limits

Refresh-based REST only: no sockets, polling, real-time delivery, presence, read receipts, unread badges, attachments, typing, editing/deleting or group-conversation creation. Existing ORGANIZATION/PROJECT records can be read if supplied by the backend, but creation remains direct-only.

The backend caps conversations at 100 and returns the latest 50 messages without older-history pagination. These limits are visible in the UI. Its conversation DTO lacks participant identities/names; existing unnamed directs use a short conversation ID. Newly opened conversations use the chosen member's name in memory until the panel resets. Sender names use loaded member pages, with an ID fallback; full participant metadata requires a later backend contract change.

Sending is not claimed idempotent. An aborted/timed-out request may already have completed server-side; no automatic mutation retry occurs. Live two-account messaging, backend persistence, production/hosted verification and a future participant-label API remain outside this frontend test evidence. No secrets, production settings, deployments, staging, commits, pushes or merges were changed/performed.

## Files in this frontend change

Added: `src/lib/chat.ts`, `src/lib/chat-proxy.ts`, `src/components/messages-panel.tsx`, the three `src/app/api/organizations/[organizationId]/chats/**/route.ts` handlers, `tests/chat.test.mjs`, `tests/chat-interaction.test.mjs`, and this report.

Updated: `src/app/dashboard/page.tsx`, `src/components/dashboard-shell.tsx`, `src/components/dashboard-icon.tsx`, and `src/app/globals.css`. Source/test paths above are relative to `frontend/`; the report lives in `docs/`. No dependency, environment, existing proxy, backend or migration changes are included.
