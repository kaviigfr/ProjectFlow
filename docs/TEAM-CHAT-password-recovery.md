# Password recovery

Recovery requires the browser that requested the email. The Supabase SSR client
starts a PKCE flow. The dedicated callback exchanges the code, verifies the
recovery type and confirmed Auth user, and binds the short-lived signed grant to
that user's session. The password endpoint accepts only matching passwords of
8–128 characters and applies the configured provider policy. Success clears the
grant and attempts local sign-out before directing the user back to sign in.
Expired or invalid links return to the request page. Validly formatted requests
return a uniform message across provider outcomes.

The grant cookie is host-only, HttpOnly, SameSite=Lax, short-lived and Secure on
HTTPS. Mutation endpoints require same-origin JSON and bounded bodies. Callback
and API responses use no-store and no-referrer. Callback redirect destinations
come from the configured site origin. Next development access logging excludes
the callback path.

## Isolated development

Use the existing isolated topology with site `http://localhost:53000`, Auth
`http://localhost:58000`, and API `http://127.0.0.1:58080`. Use
`LOCAL_PASSWORD_RECOVERY_ENABLED=true`, a dedicated server-only 64-hex-character
`LOCAL_PASSWORD_RECOVERY_SECRET`, the exact callback in the Auth allowlist, and
Mailpit. For a second disposable stack, set `LOCAL_PASSWORD_RECOVERY_SITE_URL`
to the exact new loopback frontend origin. The configured site, Auth, and API
origins must all be HTTP loopback origins with explicit ports. Add the new
recovery callback to that stack’s Auth allowlist. Existing service snapshots need an approved source sync and isolated
restart before they can exercise this revision.

## Hosted production

- Set the canonical HTTPS frontend origin in `NEXT_PUBLIC_SITE_URL` and the HTTPS
  Auth project origin in `NEXT_PUBLIC_SUPABASE_URL`. Configure the hosting layer to
  preserve the canonical request origin.
- Allowlist exactly `<site-origin>/auth/recovery/callback` in Supabase. Configure
  the recovery template to use the Auth confirmation URL that returns the
  PKCE code to the app. Verify SMTP sender/domain configuration, deliverability,
  provider rate limits and the browser's recovery journey.
- Ensure the edge, proxy, access log and monitoring configuration suppresses
  callback query strings and excludes email bodies, password bodies and codes.
  Next's incoming-request setting covers development logs.
- Set `PASSWORD_RECOVERY_ENABLED=true` only after the delivery and logging checks.
  Supply a dedicated random 32-byte secret as 64 lowercase hex characters in the
  server secret store and share it across application replicas. Rotation invalidates
  current recovery requests. Production is disabled by default.

## Live acceptance

Use a fresh disposable Auth account and mailbox in a separate environment.
Request a reset, follow the newest email in the same browser, set and confirm a
new password, verify recovery session clearance, confirm the old password is
rejected and the new one signs in. Repeat negative paths for expired/used links,
a different browser and ordinary sign-in callbacks. Check that logs and responses
omit credentials and that sibling namespaces and existing accounts are unchanged.
