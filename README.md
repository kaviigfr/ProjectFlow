# ProjectFlow

ProjectFlow is an open-source workspace for planning projects, managing tasks and
sprints, and collaborating with your team. Each organization has its own
projects, members, conversations, and activity.

**v1.0.0-beta.1 is a source release.** Docker-dependent acceptance and hosted
database reconciliation are pending. Production email delivery is disabled.
See the [release notes](docs/release/RELEASE-NOTES.md) for validation and limits.

## Features

- Organization-scoped workspaces with role-based permissions and invitations.
- Project planning, Kanban tasks, sprint backlogs, and sprint history.
- Team messaging with direct messages, public and private channels, replies,
  reactions, mentions, typing indicators, unread counts, and notifications.
- Cross-project My Tasks, organization Activity Feed, and project analytics.
- Account registration, profile editing, and optional password recovery.
- Responsive workspaces with light and dark themes.

## Screenshots

Chromium captures of the workspace components with synthetic organization and
project data.

| Light theme | Dark theme |
| --- | --- |
| ![Light workspace overview with a synthetic project](docs/release/screenshots/workspace-light.webp) | ![Dark workspace overview with a synthetic project](docs/release/screenshots/workspace-dark.webp) |

## Stack and architecture

The frontend uses Next.js, React, TypeScript, and Tailwind CSS. The backend
uses Java 25, Spring Boot, Spring Security, and Flyway. Supabase Auth issues
ES256 user tokens. The server-side Next.js proxy forwards authenticated requests
to Spring, which validates tokens and enforces organization membership and role
permissions. PostgreSQL holds application data and the Auth identity referenced
by each profile. Notification and chat updates use an event stream to refresh
authorized views.

## Local installation

1. Install Java 25, Node 24, npm, and PostgreSQL with a supported Supabase Auth
   setup. Auth and the application must use the same database.
2. Set up the migration role, apply Flyway V1–V10, and grant the restricted
   runtime role access. Follow the [installation and migration guide](docs/release/INSTALLATION.md).
3. Configure the backend using private process environment variables.
   The backend needs `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`,
   `SUPABASE_JWT_ISSUER`, and `SUPABASE_JWKS_URI`. Keep
   `SPRING_FLYWAY_ENABLED=false` when running as the restricted role.
4. Configure the frontend with a local `.env.local` based on the
   [example](frontend/.env.local.example). Use the Auth publishable key,
   the local API URL, and the canonical frontend origin. Keep database,
   signing, and provider secrets on the server. Allowlist the exact Auth
   confirmation callback.

After setup, run the backend and frontend in separate terminals.

```sh
cd backend
./mvnw spring-boot:run
```

```sh
cd frontend
npm ci
npm run dev
```

The default local frontend is `http://localhost:3000`. See the
[password recovery guide](docs/TEAM-CHAT-password-recovery.md) for enabling
recovery and the [invitation guide](docs/BATCH-1-release-integration.md#invitations)
for development links and delivery configuration.

## Verification and limits

The source candidate passed 220 frontend tests, including Chromium component
interactions, and 63 database-free backend tests. ESLint, TypeScript, the
production frontend build, and backend packaging passed. A private PostgreSQL
fixture passed 121 database integration tests and a populated restore
rehearsal. Full Docker-dependent browser acceptance against genuine Auth and
Mailpit remains pending.

Typing state is process-local. Messaging at deployment scale, hosted Auth and
database reconciliation, and production email delivery require separate
verification. Account email changes and account deletion are outside this beta.

## License, security, and contributions

Copyright (C) 2026 AMKGeethika. Original ProjectFlow code and documentation are
licensed under the GNU Affero General Public License v3.0 only
(`AGPL-3.0-only`). Third-party materials retain their own licenses.
See [LICENSE](LICENSE), [NOTICE](NOTICE), and
[third-party attribution](THIRD_PARTY_NOTICES.md).

Follow the [contribution guide](CONTRIBUTING.md) for changes and the
[security policy](SECURITY.md) for private vulnerability reporting.
