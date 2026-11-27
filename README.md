# ProjectFlow

Enterprise Project & Workflow Management System

## Overview

ProjectFlow is a multi-tenant SaaS application designed
to help organizations manage projects, tasks, teams,
workflows, and collaboration.

## Technology Stack

### Frontend
- Next.js
- React
- TypeScript
- Tailwind CSS

### Backend
- Java 25
- Spring Boot
- Spring Security
- Spring Data JPA

### Database & Authentication
- Supabase PostgreSQL
- Supabase Auth

### Quality Assurance
- JUnit
- Playwright
- Postman

### DevOps & Security
- Docker
- GitHub Actions
- AWS (planned)

## Architecture

Next.js serves the workspace and proxies authenticated requests to the Spring
Boot API. Supabase Auth issues user tokens. Spring verifies those tokens and
scopes access by organization membership and role. PostgreSQL stores tasks,
sprints, collaboration, messaging and notifications. The messaging stream
invalidates browser data, and authorized REST requests retrieve current state.

See [installation, migration and deployment](docs/release/INSTALLATION.md)
and [release notes](docs/release/RELEASE-NOTES.md).

## Status

ProjectFlow 1.0.0 release candidate for source distribution. Hosted production deployment requires separate staging and operational verification.

## License

Copyright (C) 2026 AMKGeethika

Original ProjectFlow code and project documentation are licensed under the
GNU Affero General Public License, version 3 **only** (`AGPL-3.0-only`).
See [LICENSE](LICENSE) and [NOTICE](NOTICE). There is no project-level
"or any later version" grant. The software is provided without warranty as
specified in the license. Third-party materials retain their own licenses;
see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

When modifying and offering the covered application over a network, comply
with AGPL section 13 by prominently offering interacting users the Corresponding
Source of the running version. Provide build/install material and preserve
required notices; a link to an unrelated or stale branch is insufficient.
See the [release checklist](docs/PUBLIC-RELEASE-CHECKLIST.md). This preparation
is not evidence of production readiness or permission to publish secrets.

## Development and verification

Start with [backend setup](backend/README.md), [frontend setup](frontend/README.md)
and the [isolated QA guide](docs/PHASE-14B-qa-guide.md). Use Java 25 and the Node
version pinned in [.github/workflows/security-ci.yml](.github/workflows/security-ci.yml).
Use `npm ci` in `frontend` and the Maven wrapper in `backend` for reproducibility.
The frontend examples contain public placeholders; never put service-role,
database or signing credentials in browser configuration.

Supabase Auth and the backend application schema must use the same PostgreSQL
database: application user foreign keys reference genuine `auth.users` records.
An arbitrary external Auth project paired with an unrelated local database is
not a working setup. Use the documented disposable harness for automated tests;
do not fabricate Auth rows or remove foreign keys to work around this requirement.
The source release includes team messaging and optional password recovery. Private acceptance infrastructure and evidence are excluded.

See [CONTRIBUTING.md](CONTRIBUTING.md) for contributions and [SECURITY.md](SECURITY.md)
for safe vulnerability reporting. Hosted configuration, backups, invitation
providers and security verification remain separate deployment prerequisites.

### Commands (run only against an intentionally configured environment)

Run each command below from the repository root in its own terminal as needed.
After installing Java 25, Node 24, Python 3 and Docker, install locked frontend
packages with `cd frontend && npm ci`. For backend integration tests/build,
use `cd backend && ./mvnw -B -ntp verify`; the default integration fixtures use
new disposable PostgreSQL containers, not your development database. These
commands download dependencies/images on a clean machine.

For interactive development, first provision a supported Supabase Auth/database
pair and apply the reviewed application migrations with a separate migration
principal. Configure the backend's `DB_URL`, `DB_USERNAME`, `DB_PASSWORD`,
`SUPABASE_JWT_ISSUER` and `SUPABASE_JWKS_URI` using private process environment
values. `DB_URL` is a JDBC PostgreSQL URL. Use ES256 with audience `authenticated`;
do not copy an unrelated hosted issuer onto a local application database.
Spring Boot does not automatically read `.env` files. Set
`SPRING_FLYWAY_ENABLED=false` for the restricted runtime role: default
`application.properties` enables Flyway. Review migration/permission setup in
[the free-hosting guide](docs/PHASE-15B-free-hosting.md) before running it;
this is not a one-command production installer.

Only after that configuration, `cd backend && ./mvnw spring-boot:run` starts the
local API on port 8080. In a separate terminal, follow `frontend/README.md` to
create an ignored `.env.local`, then `cd frontend && npm run dev` starts port
3000. Configure Auth confirmation redirects for that exact frontend origin.
Default invitations are disabled; no paid delivery provider is required to
browse or develop the other features. Never run these commands against a
production database or grant runtime DDL simply to bypass setup failures.

For frontend checks, CI uses `npm run lint`, `npx next typegen`,
`npx tsc --noEmit` and `npm run build`. Node browser-interaction tests additionally
require Chrome (`CHROME_PATH`); real-auth Playwright tests require the separate
isolated harness prerequisites in the QA guide. Do not run Playwright directly
against a developer or hosted service.
