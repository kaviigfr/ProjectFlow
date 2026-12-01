# Full-height Messages workspace — 2026-11-19

Implemented on `feature/team-chat`. This supersedes the earlier toolbar/card layout
in `TEAM-CHAT-messaging-ui-polish.md`; messaging services and data are unchanged.

## Before and after

Previously the shared dashboard supplied an introductory heading, page refresh,
centered 1370px content limit, large padding and footer. Messages added its own
introduction, wide action toolbar and individually height-limited cards. Those
layers reduced history space and could require page scrolling to reach the composer.

Messages now opts into a route-specific shell class. Other dashboard views retain
their original headings, refresh, margins, maximum width and footer. Global
navigation, workspace selectors, notification bell, account controls and clock
remain available.

```text
Global application bar (unchanged)
Compact Messages header: icon / title / context / connection / Refresh
┌─────────────────────────┬──────────────────────────────────┐
│ Chats / channel actions │ Conversation identity / details  │
│ My conversations/Browse │ Conversation search              │
│ Search / new DM picker  │ Independently scrolling history  │
│ DM and channel lists    │ Typing / reply / mention context │
│ Independent scroll     │ Composer anchored at bottom      │
└─────────────────────────┴──────────────────────────────────┘
```

- One compact heading; no dashboard introduction, second introduction or page-wide
  action row. Create channel and Open General are in the accessible plus disclosure
  beside Chats; My conversations/Browse channels are compact sidebar view controls.
- The shell uses a viewport-height flex layout, subtracting actual global bar and
  mobile workspace-selector space through flex sizing, not fixed pixel offsets.
- Messages uses available width. Desktop sidebar is 300px, adapting to 260px on
  tablet; remaining width belongs to the conversation. Only Messages corrects the
  floating global sidebar's workspace width offset.
- Sidebar and history have independent overflow. Conversation content has
  `min-height:0`; the composer is outside the scrolling history. Short mobile
  viewports use a smaller input and omit the decorative character hint.
- The workspace is one surface with subtle pane dividers, not nested dashboard
  cards. The active header, composer, replies, reactions and native message-action
  disclosures remain functional. Existing explicit reply navigation is retained;
  no global scroll animation interferes with pagination compensation.
- Mobile shows list or conversation, with Back restoring focus to the selected
  conversation (not the newly moved view filter). Draft/history state remains
  mounted while navigating back. Connection status uses the unchanged SSE hook.

## Files changed

- `frontend/src/components/dashboard-shell.tsx`
- `frontend/src/components/messages-panel.tsx`
- `frontend/src/app/globals.css`
- `frontend/tests/messaging-toolbar.test.mjs`
- This document

No API, backend, schema, SSE, notification service, authorization, dependency or
secret changes were made. Existing Lucide assets and notices were reused.

## Verification

Checks ran in the ignored separate validation copy
`backend/target/messaging-ui-check-_lt6jo_q`, without using active build outputs:

```sh
node --test tests/messaging.test.mjs tests/chat.test.mjs tests/collaboration.test.mjs tests/team.test.mjs tests/collection-pagination.test.mjs
node --test --test-concurrency=1 tests/messaging-toolbar.test.mjs tests/chat-interaction.test.mjs tests/messaging-interaction.test.mjs tests/collaboration-interaction.test.mjs
npm run lint
npm run build
git diff --check
```

- **45 unit/proxy tests passed.**
- **8 browser tests passed**, no failures/skips; final run approximately 16 seconds.
  The layout fixture includes the global sidebar/bar and mobile workspace selector,
  26 direct conversation entries and 40 messages. It checks independent overflow,
  all four relocated actions, refresh, connection states, native keyboard selection,
  back-navigation focus and both themes.
- Viewports: 1280×900, 820×640, 375×600, **320×480**. Assertions verify no horizontal
  overflow, no document scrolling, visible Send button and noncollapsed history.
- Existing send/receive, retry/deduplication, notification bell/read/deep-link and
  collaboration browser regressions passed.
- TypeScript (production-build check) and production build passed. ESLint has no new
  warnings/errors; the pre-existing recovery navigation warning remains.
- Dark desktop and light mobile synthetic screenshots were visually reviewed.
  No real-account data appears in these fixtures/screenshots.
- `git diff --check` passed.

The fixture tests do not constitute a new real-account full end-to-end run or a full
accessibility audit. Real-device keyboard/assistive-technology behavior remains a
manual acceptance item; no Linux execution or hosted verification is claimed.

## Isolated activation

Activation **passed** at **http://localhost:53000**. Current frontend PID is
**50742**; backend PID **25490** remained unchanged. Login, backend health and local
public JWKS returned HTTP 200; anonymous messaging proxy access returned HTTP 401.
The source-only redacted secret scan passed.

Activation is scoped to the isolated frontend only. The guarded procedure verifies
the private manifest, frontend process group/command/working directory and listener
ownership, preserves the three old layout files in a private backup, and updates
only those tested files. Only the isolated frontend is gracefully restarted.
The existing Next cache and private environment files are retained.

The private manifest and `/tmp/pfchat-ui-full-layout/result.json` record the current
process, backup path and actual activation result. Activation must be reported
successful only when that result is PASS. Original 3000/8080 listeners and backend
58080 must remain unchanged; post-start frontend/backend health, public local JWKS
and anonymous API rejection are checked. No database/container commands, user or
message writes, migrations, hosted access, commits, pushes or external deployment
are part of this task.

For manual acceptance, reload **http://localhost:53000/dashboard?view=messages**
using an existing organization-member account. Verify existing DM/channel history,
all relocated actions, composer behavior, live updates and notifications. Other
dashboard views should retain their existing presentation.
