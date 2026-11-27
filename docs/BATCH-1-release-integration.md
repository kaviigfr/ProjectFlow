# Batch 1 release integration

## Candidate and attribution

GitHub confirmed `main` at `a779a21` and `chore/agpl-public-release` at
`33ddb55`. The release and development branches diverged at `a779a21`.
PR #12 is open and GitHub reports an unstable merge state. Backend and history
checks passed, Chromium smoke was skipped, and the frontend job failed at
the high/critical npm dependency audit after passing tests, lint, types,
build and deployed-response-header verification.

Prepare and test a private integration candidate from the latest development
head with the release preparation commit. Resolve the dependency audit gate on
the exact candidate and require a successful Chromium smoke run. Preserve the full AGPL-3.0-only license, package metadata,
NOTICE, security and contribution policy, source-only checklist, and starter
asset replacement. Review the two overlapping UI files in the candidate:

- Keep the new dashboard navigation icon and retain the Feather notice comments.
- Keep notification live invalidation, unread handling, and navigation links
  as well as the release branch's Feather attribution.
- Incorporate the committed Lucide license and messaging icon provenance into
  the root notices and inventory. Refresh the attribution, dependency and asset
  inventories against the combined source and retained history.

Keep V1–V10 filenames and checksums and both existing CI workflows. Verify
setup on a clean checkout and run required PR CI plus expanded Chromium and
migration coverage on the exact candidate. Rescan reachable refs and review
artifact visibility before source publication. Keep PR #12 and main untouched
until the integration candidate is reviewed.

## Invitations

ProjectFlow ships a development link mode and a provider-neutral HTTPS webhook
mode. No production mail provider is selected in the reviewed configuration.
For development, use the `dev` profile, a loopback `INVITATION_SITE_URL`,
and `INVITATION_DELIVERY_MODE=development`. A manager receives the acceptance
link in this mode. The target still needs an eligible confirmed Auth identity
and a working same-database Auth lookup. Mailpit handles local Auth mail.

For production, select a transactional provider behind a receiver and verify the
sender identity and sending domain. Publish the provider's required DKIM and
SPF records and align DMARC with the organization's mail policy. Configure the
provider credential at the receiver. The backend uses a separate webhook bearer
secret and posts JSON with `to`, `subject`, and `invitationUrl`. Return success
only after durable acceptance and deduplicate by `Idempotency-Key`. Protect the
recipient and invitation URL from logs and use TLS on every delivery hop.

The backend needs `INVITATION_SITE_URL`, `INVITATION_WEBHOOK_URL`,
`INVITATION_WEBHOOK_SECRET`, `INVITATION_DELIVERY_PROFILE_ID`,
`INVITATION_OUTBOX_ACTIVE_KEY_ID`, and `INVITATION_OUTBOX_KEYS_JSON`. Retain
old keys and delivery profile metadata for pending jobs during rotation. Verify
V7, compatible Auth read privileges and row visibility, retry behavior,
acceptance and key recovery in staging. Enable `INVITATION_DELIVERY_MODE=webhook`
and `INVITATION_OUTBOX_WORKER_ENABLED=true` only after approval and verification.
The existing production defaults keep delivery disabled. Supabase Auth SMTP
for signup and password recovery is a separate configuration.

## Account lifecycle decisions

Display name is editable from the application profile. Email changes should be
designed as a Supabase Auth identity operation, with reauthentication,
confirmation, duplicate-address handling and an explicit decision about
outstanding invitations and Auth policy. Deletion requires an approved policy
for sole ownership transfer, shared projects and messages, audit retention,
anonymization and Auth/session removal before implementation.

See [database cutover and V10 rehearsal](REGISTRATION-DATABASE-CUTOVER.md) and
[recovery activation](TEAM-CHAT-password-recovery.md).
