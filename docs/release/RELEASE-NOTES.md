# ProjectFlow 1.0.0 release candidate

- Tenant-scoped organizations, projects, tasks, sprint planning, collaboration
  and analytics.
- Cross-project My Tasks and organization activity.
- Direct and channel messaging, replies, reactions, mentions, typing,
  persistent notifications and unread state.
- Self-service display-name editing and opt-in password recovery.
- Responsive dark and light workspaces and source-only AGPL-3.0-only distribution.

Messaging invalidation uses bounded periodic database observation. Typing is
process-local. Large-roster and history behavior needs deployment-scale
testing. Production organization invitation delivery, Auth SMTP, managed
database grants and production operational recovery require environment-specific
verification. Account email change and deletion are outside this release.

This candidate prepares the application source for review. Production
deployment and hosted data reconciliation require separate approval and
verification. See [installation and deployment](INSTALLATION.md) and
[distribution obligations](DISTRIBUTION-OBLIGATIONS.md).
