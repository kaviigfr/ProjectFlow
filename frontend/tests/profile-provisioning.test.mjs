import assert from "node:assert/strict";
import { test } from "node:test";
import { provisionProfile, updateProfile } from "../src/lib/profile-provisioning.ts";

const id = "11111111-1111-4111-8111-111111111111";
const profile = { id, fullName: "Example Person", createdAt: "2026-11-10T00:00:00Z", updatedAt: "2026-11-10T00:00:00Z" };
const marker = "FAKE_SECRET_NEVER_FORWARD";
function request(body = { fullName: "Example Person" }, headers = {}) {
  return new Request("http://localhost:3000/api/users/me", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
function setup(overrides = {}) {
  const calls = [];
  let sessionChecks = 0;
  const deps = {
    siteUrl: "http://localhost:3000", apiUrl: "http://localhost:8080/",
    verifiedSession: async () => { sessionChecks++; return { user: { id }, accessToken: marker }; },
    fetch: async (...args) => { calls.push(args); return Response.json(profile); },
    ...overrides,
  };
  return { deps, calls, sessionChecks: () => sessionChecks };
}

test("verified session token is used only server-to-server; only profile fields return", async () => {
  const { deps, calls, sessionChecks } = setup();
  const response = await provisionProfile(request(), deps);
  assert.equal(response.status, 200);
  assert.equal(sessionChecks(), 1);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), profile);
  assert.equal(calls.length, 1);
  const [url, options] = calls[0];
  assert.equal(url, "http://localhost:8080/api/v1/users/me");
  assert.equal(options.method, "POST");
  assert.equal(options.headers.Authorization, `Bearer ${marker}`);
  assert.equal(options.headers.Cookie, undefined);
  assert.equal(options.body, JSON.stringify({ fullName: "Example Person" }));
  assert.equal(options.cache, "no-store");
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
});
test("missing session fails closed without contacting backend", async () => {
  const { deps, calls } = setup({ verifiedSession: async () => null });
  assert.equal((await provisionProfile(request(), deps)).status, 401);
  assert.equal(calls.length, 0);
});
test("cross-origin and missing origin requests fail before session lookup or backend fetch", async () => {
  for (const origin of ["https://untrusted.example", "null", ""]) {
    const { deps, calls, sessionChecks } = setup();
    assert.equal((await provisionProfile(request(undefined, { origin }), deps)).status, 403);
    assert.equal(sessionChecks(), 0);
    assert.equal(calls.length, 0);
  }
  const { deps } = setup();
  assert.equal((await provisionProfile(request(undefined, { "sec-fetch-site": "cross-site" }), deps)).status, 403);
});
test("requires JSON and validates fullName; rejects all undeclared privileged fields", async () => {
  const { deps, calls } = setup();
  assert.equal((await provisionProfile(request(undefined, { "content-type": "text/plain" }), deps)).status, 415);
  for (const body of [null, [], {}, { fullName: 123 }, { fullName: " " }, { fullName: "a".repeat(151) },
    ...["id", "userId", "createdBy", "role", "membershipId"].map(field => ({ fullName: "Example", [field]: marker }))]) {
    assert.equal((await provisionProfile(request(body), deps)).status, 400);
  }
  const malformed = new Request("http://localhost:3000/api/users/me", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: "{",
  });
  assert.equal((await provisionProfile(malformed, deps)).status, 400);
  assert.equal(calls.length, 0);
});
test("safe upstream error mapping never exposes upstream headers or body", async () => {
  for (const [status, expected] of [[400, 400], [401, 401], [409, 409], [403, 502], [500, 502]]) {
    const { deps } = setup({ fetch: async () => new Response(marker, { status, headers: { "set-cookie": marker } }) });
    const response = await provisionProfile(request(), deps);
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.ok(!(await response.text()).includes(marker));
  }
});
test("success allowlist removes extra upstream fields and rejects a different account", async () => {
  const { deps } = setup({ fetch: async () => Response.json({ ...profile, accessToken: marker, cookies: marker }) });
  assert.deepEqual(await (await provisionProfile(request(), deps)).json(), profile);
  for (const upstream of [{ ...profile, id: "someone-else" }, { id }, null]) {
    const { deps } = setup({ fetch: async () => Response.json(upstream) });
    assert.equal((await provisionProfile(request(), deps)).status, 502);
  }
});
test("network and session failures are sanitized; no automatic retries", async () => {
  let attempts = 0;
  const { deps } = setup({ fetch: async () => { attempts++; throw new Error(marker); } });
  const response = await provisionProfile(request(), deps);
  assert.equal(response.status, 502);
  assert.ok(!(await response.text()).includes(marker));
  assert.equal(attempts, 1);
  const { deps: failingSession, calls } = setup({ verifiedSession: async () => { throw new Error(marker); } });
  assert.equal((await provisionProfile(request(), failingSession)).status, 502);
  assert.equal(calls.length, 0);
});

test("known profile identity conflict is actionable but remains HTTP 409 and strips upstream detail", async () => {
  const {deps}=setup({fetch:async()=>Response.json({code:'PROFILE_IDENTITY_CONFLICT',message:marker,id:marker},{status:409})});
  const response=await provisionProfile(request(),deps);assert.equal(response.status,409);
  assert.deepEqual(await response.json(),{code:'PROFILE_IDENTITY_CONFLICT',error:'Your account could not be linked to the application database. Contact support; changing your name will not resolve this.'});
});
test("unknown or malformed conflicts remain generic instead of being mislabeled as missing Auth", async () => {
  for (const body of [{code:'DATA_CONFLICT',message:marker},{code:marker},null]) {
    const {deps}=setup({fetch:async()=>Response.json(body,{status:409})});const response=await provisionProfile(request(),deps);
    assert.equal(response.status,409);assert.deepEqual(await response.json(),{error:'The profile request conflicts with existing account data.'});
  }
});

test("profile updates use the authenticated self endpoint and reject target fields", async () => {
  const { deps, calls } = setup();
  const patch = body => new Request(request(body), { method: "PATCH" });
  assert.equal((await updateProfile(patch({ fullName: "Edited Name", id: "other" }), deps)).status, 400);
  assert.equal(calls.length, 0);
  assert.deepEqual(await (await updateProfile(patch({ fullName: "Edited Name" }), deps)).json(), profile);
  assert.equal(calls[0][0], "http://localhost:8080/api/v1/users/me/profile");
  assert.equal(calls[0][1].method, "PATCH");
  assert.equal(calls[0][1].headers.Authorization, `Bearer ${marker}`);
  assert.equal((await updateProfile(patch({ fullName: "Edited Name" }), {
    ...deps, fetch: async () => new Response(null, { status: 404 }),
  })).status, 404);
});
