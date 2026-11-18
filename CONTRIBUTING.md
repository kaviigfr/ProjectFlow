# Contributing

Copyright (C) 2026 AMKGeethika

Original ProjectFlow contributions are accepted under AGPL-3.0-only, the same
license as the project. By submitting a contribution, you confirm that you have
the right to submit it under that license. You retain copyright in your own
contributions; do not replace other contributors' notices. No copyright
assignment or separate contributor agreement is introduced here.

Discuss substantial changes first. Keep changes focused, explain behavior and
validation, and preserve authentication, tenant isolation and security gates.
Never submit credentials, real user data, database backups, session state or
private infrastructure configuration. Use synthetic test fixtures and isolated
local services. See SECURITY.md for vulnerability reporting.

Use the setup and QA guides linked from README.md. Run the checks relevant to
your change and report limitations honestly. Do not run migrations or destructive
tests against another person's database. Preserve upstream notices and identify
licenses/provenance for any copied code or assets. New original source files may
use `SPDX-License-Identifier: AGPL-3.0-only` plus the appropriate copyright holder;
do not add that label to third-party files or rewrite applied Flyway migrations.
