# Backend authentication

ProjectFlow validates Supabase access tokens using Spring Security OAuth2 Resource Server.
Send `Authorization: Bearer <access-token>` to `GET /api/v1/users/me`.
The response is `{ "id": "<authenticated-user-uuid>" }`. This endpoint does not
create an application profile or grant organization permissions.

## Environment

Keep the existing `DB_URL`, `DB_USERNAME`, and `DB_PASSWORD` configuration.
Set these additional environment variables in your shell, IDE, or deployment:

| Variable | Value |
| --- | --- |
| `SUPABASE_JWT_ISSUER` | `https://<project-ref>.supabase.co/auth/v1` (exact token issuer) |
| `SUPABASE_JWKS_URI` | `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` |
| `SUPABASE_JWT_AUDIENCE` | Defaults to `authenticated` |
| `SUPABASE_JWT_ALGORITHM` | Defaults to `ES256`; use `RS256` if that is your project's active asymmetric signing algorithm |

Use HTTPS endpoints outside local tests. Legacy HS256 projects must migrate to
asymmetric signing keys before using this configuration. No service-role key,
private signing key, or shared signing secret is needed. Spring Boot does not
load `.env` files automatically.

## Security behavior

- `/actuator/health` is public; `/api/**` requires a valid JWT; other paths are denied.
- Signature, issuer, audience, expiration, not-before, and UUID subject are validated.
- Authentication is stateless, with form login, HTTP Basic, and request caching disabled.
- CORS permits `http://localhost:3000` without cookie credentials.
- CSRF is disabled because this backend accepts bearer headers rather than authentication cookies.
  Revisit CSRF protection if cookie authentication is introduced.
- Public JWKS keys are cached by Spring Security and refreshed as needed for rotation.
  Locally validated tokens can remain valid until expiration after sign-out.
- Tenant membership authorization remains a separate implementation phase.

## Tests

Run `./mvnw test` from `backend`. The tests start a local public JWKS HTTP server
and use real signed tokens through the security filter chain. They disable database
autoconfiguration for the test context only; no Supabase credentials, database
connection, or migrations are needed or executed.
