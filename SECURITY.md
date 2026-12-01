# Security policy

Copyright (C) 2026 AMKGeethika

ProjectFlow is under active development. No production support commitment or
independent security certification is offered. Report against the current
maintained branch and include a sanitized reproduction and affected revision.

Do not post exploitable vulnerability details, passwords, keys, tokens, real
user data or database dumps in public issues, discussions or pull requests.
Use GitHub's **Security → Report a vulnerability** if private vulnerability
reporting is available. If it is absent, do not publish details: ask the
maintainer in a public issue only for a private reporting channel, without
including vulnerability information. A functioning private reporting channel
must be established and verified as part of the approved publication procedure.

Do not test hosted services or other tenants without explicit permission. Use
disposable local fixtures. A suspected leaked credential must be revoked/rotated
before considering history cleanup; deleting a file does not revoke its secret.
No response-time guarantee or bug bounty is currently offered.

## Maintainer setup (manual; not performed)

GitHub documents this feature for public repositories. While the repository is
private, do not claim the public reporting form has been verified. At the
separately approved publication step:

1. As a repository administrator, open the repository on GitHub → **Settings**.
2. Under **Security and quality**, select **Advanced Security**.
3. Beside **Private vulnerability reporting**, select **Enable**.
4. Open **Security → Advisories** and confirm **Report a vulnerability** appears.
   Alternatively visit `https://github.com/kaviigfr/ProjectFlow/security/advisories/new`.
   From a separate authenticated non-admin account, confirm that the private
   reporting form opens. Do not submit a fake vulnerability or publish details.
5. Subscribe via **Watch → Custom → Security alerts** (or All Activity). Review
   personal notification preferences if email delivery is desired; no new public
   security email address is introduced by this policy.
6. Record who monitors reports and confirm the policy is visible from the
   repository Security tab. If unavailable, pause the publication process and
   establish a real private channel before inviting security reports.

No repository settings were changed and no report was submitted in this review.
See [GitHub's official setup instructions](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository).
