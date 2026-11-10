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
- Organization reads are restricted by database membership queries; non-members receive 404.

## Profiles and organizations

All endpoints require a verified bearer token. IDs and ownership come from the JWT
subject; unknown JSON fields (including roles and IDs) are rejected with 400.

| Endpoint | Body | Result |
| --- | --- | --- |
| `POST /api/v1/users/me` | `{ "fullName": "Alice Example" }` | 200 profile; repeat calls return the existing profile without changing its name or timestamps |
| `GET /api/v1/users/me/profile` | — | 200 profile, or 404 `PROFILE_NOT_FOUND` |
| `POST /api/v1/organizations` | `{ "name": "Example Team", "slug": "example-team" }` | 201 organization with Location header; creates OWNER membership atomically |
| `GET /api/v1/organizations` | — | 200 array containing only the caller's memberships; empty array if none |
| `GET /api/v1/organizations/{organizationId}` | — | 200 for members of any role; otherwise 404 `ORGANIZATION_NOT_FOUND` |

Full names and organization names must be nonblank, at most 150 characters, and
are trimmed before insertion. Slugs are 1–100 lowercase ASCII letters/digits with
single internal hyphens. Slugs are globally unique. Organization creation requires
an existing application profile (404 `PROFILE_NOT_FOUND`). Provisioning requires
that the verified subject still exists in Supabase's `auth.users` table.

Errors use `{ "code": "...", "message": "..." }`: invalid JSON/fields/validation
produce 400 `INVALID_INPUT`, duplicate slugs produce 409 `SLUG_ALREADY_EXISTS`, and
other integrity constraint failures produce 409 `DATA_CONFLICT` without SQL or
constraint details. Authentication failures retain Spring Security's bearer 401.
Repositories use parameterized JDBC queries against the existing Flyway schema;
service transactions include both organization and membership inserts. The existing
`GET /api/v1/users/me` authentication probe remains available.

## Tests

Run `./mvnw test` from `backend`. Docker is required for the default integration
test setup, which starts an isolated PostgreSQL 17 Testcontainer. Tests run the
unchanged Flyway migration and emulate only the referenced `auth.users` primary
key; no Supabase credentials are needed. The database tests exercise the real
controllers, services, repositories, validation, and security filter chain using
Spring Security JWT test principals. Existing authentication tests independently
exercise real signed ES256/RS256 tokens against a local JWKS server.

Alternatively, supply a **disposable test database** (its application tables are
truncated before each test):

```sh
./mvnw test \
  -Dtest.database.url=jdbc:postgresql://127.0.0.1:5432/projectflow_test \
  -Dtest.database.username=postgres \
  -Dtest.database.password=postgres
```

Coverage includes repeat provisioning without overwrites, missing profiles,
creator ownership, OWNER membership, duplicate slugs, membership isolation and
shared membership, unauthenticated requests, invalid input, rejected privileged
fields, safe foreign-key errors, concurrent provisioning/slug conflicts, and rollback when
membership insertion fails.
