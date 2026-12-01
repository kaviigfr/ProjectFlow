# Install and verify ProjectFlow

Use Java 25, Node 24, npm, and PostgreSQL 17 with official Supabase Auth. Docker
and Chromium support the repository's disposable integration tests. From the
frontend directory, install locked dependencies with `npm ci`. From the
backend directory, use the Maven wrapper to package the application.

## Auth and database

Provision an Auth and PostgreSQL pair in the same database. The application
profile foreign key references the real `auth.users.id`. Configure ES256,
audience `authenticated`, the exact issuer and its JWKS URL. Auth identities
are provisioned by Auth and application profiles through the authenticated API.

Use a separate migration principal that owns the application schema and has the
minimum supported Auth schema usage and `REFERENCES (id)`. Apply Flyway V1–V10
in order from the committed migration directory, then validate checksums and
constraints. Give the runtime account only the application DML it needs and
the narrow Auth lookup required for invitations. Keep browser roles away from
the application schema, keep runtime Flyway disabled, and exclude the migration
history from runtime access. Rehearse backups and restore before upgrading or
reconciling existing environments. See [database cutover](../REGISTRATION-DATABASE-CUTOVER.md).

## Configuration

Use the frontend and backend environment examples. Frontend public variables
set the canonical site origin, Supabase URL and publishable key, and API base
URL. Keep the backend JDBC URL, database credentials, webhook and outbox
secrets, and password recovery signing key in server-side configuration.
Spring Boot reads process environment values. Keep runtime Flyway off via
`SPRING_FLYWAY_ENABLED=false` when launching with the restricted role.

Allowlist the frontend confirmation callback in Auth and configure mail
delivery. For optional password recovery follow the separate
[recovery guide](../TEAM-CHAT-password-recovery.md). Organization invitations
are disabled by default. The [delivery guide](../BATCH-1-release-integration.md#invitations)
describes the loopback development mode and production provider requirements.

## Deployment

Build the frontend with `npm run build` and package Spring Boot with
`./mvnw package` after testing. For hosting, review the
[deployment configuration](../PHASE-15B-free-hosting.md) and
[hosted security gate](../PHASE-15G-hosted-security-verification.md).
Verify public origins, callbacks, HTTPS, restricted runtime grants, database
TLS/hostname verification, outbox disabled mode, and independently restorable
backups on the exact running revision. A modified covered network deployment
must offer users the Corresponding Source for its running version.

Run browser E2E suites through the supplied disposable harness. Existing
developer, production and QA database connection targets are outside its scope.
