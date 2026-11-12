import { collectionPage } from "./fixtures/collection-pages.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadDashboard } from "../src/lib/dashboard-data.ts";

const id = "11111111-1111-4111-8111-111111111111";
const organizationId = "22222222-2222-4222-8222-222222222222";
const secret = "FAKE_SECRET_NEVER_RETURN";
const session = { user: { id }, accessToken: secret };
const profile = { id, fullName: "Actual Profile" };
const organization = { id: organizationId, name: "Actual API Organization", slug: "actual-api-organization", membershipRole: "MEMBER" };
function responses(profileResponse, organizationResponse) {
  return async url => url.endsWith("/profile") ? profileResponse() : organizationResponse();
}
test("loads only real profile and memberships with server-side JWT, no cookies, redirects or caching", async () => {
  const calls = [];
  const result = await loadDashboard(session, "http://localhost:8080/", async (url, options) => {
    calls.push([url, options]);
    return Response.json(url.endsWith("/profile") ? { ...profile, accessToken: secret } : collectionPage([{ ...organization, privateData: secret }]));
  });
  assert.deepEqual(result, { profile: { status: "ready", data: profile }, organizations: { status: "ready", data: collectionPage([organization]) } });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => call[0]).sort(), ["http://localhost:8080/api/v1/organizations", "http://localhost:8080/api/v1/users/me/profile"]);
  for (const [, options] of calls) {
    assert.deepEqual(options.headers, { Authorization: `Bearer ${secret}` });
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(!options.method || options.method === "GET");
    assert.equal(options.body, undefined);
  }
  assert.ok(!JSON.stringify(result).includes(secret));
});
test("missing profile and empty organizations are explicit onboarding states", async () => {
  const result = await loadDashboard(session, "http://api", responses(
    () => new Response(null, { status: 404 }), () => Response.json(collectionPage([])),
  ));
  assert.deepEqual(result, { profile: { status: "missing" }, organizations: { status: "ready", data: collectionPage([]) } });
});
test("an existing profile with no organizations keeps the profile and an empty list", async () => {
  const result = await loadDashboard(session, "http://api", responses(() => Response.json(profile), () => Response.json(collectionPage([]))));
  assert.deepEqual(result.profile, { status: "ready", data: profile });
  assert.deepEqual(result.organizations, { status: "ready", data: collectionPage([]) });
});
test("JWT expiry from either endpoint stays distinguishable from missing data", async () => {
  for (const unauthorized of ["profile", "organizations"]) {
    const result = await loadDashboard(session, "http://api", async url => {
      if (url.endsWith("/profile") === (unauthorized === "profile")) return new Response(secret, { status: 401 });
      return Response.json(url.endsWith("/profile") ? profile : collectionPage([organization]));
    });
    assert.equal(result[unauthorized].status, "unauthorized");
    assert.ok(!JSON.stringify(result).includes(secret));
  }
});
test("partial API failures preserve the independently loaded resource without inventing data", async () => {
  const result = await loadDashboard(session, "http://api", responses(
    () => Response.json(profile), () => new Response(secret, { status: 500 }),
  ));
  assert.deepEqual(result.profile, { status: "ready", data: profile });
  assert.deepEqual(result.organizations, { status: "error" });
});
test("organization 404 is an API error, not an empty organization list", async () => {
  const result = await loadDashboard(session, "http://api", responses(
    () => Response.json(profile), () => new Response(null, { status: 404 }),
  ));
  assert.equal(result.organizations.status, "error");
});
test("network errors and malformed JSON are sanitized", async () => {
  for (const fetcher of [async () => { throw new Error(secret); }, async () => new Response("{invalid")]) {
    assert.deepEqual(await loadDashboard(session, "http://api", fetcher), { profile: { status: "error" }, organizations: { status: "error" } });
  }
});
test("a mismatched profile or invalid organization payload fails closed", async () => {
  for (const payload of [null, {}, [{ ...organization, id: "invalid" }], [{ ...organization, name: "" }], [null]]) {
    const result = await loadDashboard(session, "http://api", responses(
      () => Response.json({ ...profile, id: "another-user" }), () => Response.json(payload),
    ));
    assert.deepEqual(result, { profile: { status: "error" }, organizations: { status: "error" } });
  }
});
test("multiple memberships retain their real API names and identifiers for the switcher", async () => {
  const second = { ...organization, id: "33333333-3333-4333-8333-333333333333", name: "Second Workspace", slug: "second-workspace" };
  const result = await loadDashboard(session, "http://api", responses(() => Response.json(profile), () => Response.json(collectionPage([organization, second]))));
  assert.deepEqual(result.organizations, { status: "ready", data: collectionPage([organization, second]) });
});

test("membership role is read from the API, with unknown/missing roles failing closed", async () => {
  for (const role of ["OWNER", "ADMIN", "MEMBER", "SUPERUSER", undefined]) {
    const result = await loadDashboard(session, "http://api", responses(
      () => Response.json(profile), () => Response.json(collectionPage([{ ...organization, membershipRole: role }])),
    ));
    assert.equal(result.organizations.data.items[0].membershipRole, ["OWNER", "ADMIN", "MEMBER"].includes(role) ? role : null);
  }
});
