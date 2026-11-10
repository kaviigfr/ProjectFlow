import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrganization } from "../src/lib/organization-creation.ts";

const userId = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const marker = "FAKE_SECRET_DO_NOT_EXPOSE";
const input = { name: "luios technologies ", slug: "luios-technologies" };
const organization = { id, name: input.name.trim(), slug: input.slug };
function request(body = input, headers = {}) {
  return new Request("http://localhost:3000/api/organizations", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}
function setup(overrides = {}) {
  const calls = [];
  let checks = 0;
  const dependencies = {
    siteUrl: "http://localhost:3000", apiUrl: "http://localhost:8080/",
    verifiedSession: async () => { checks++; return { user: { id: userId }, accessToken: marker }; },
    fetch: async (...args) => {
      calls.push(args);
      return Response.json({ ...organization, createdBy: userId }, { status: 201 });
    }, ...overrides,
  };
  return { dependencies, calls, checks: () => checks };
}
test("forwards verified JWT server-side and only trimmed name/slug; returns allowlisted data", async () => {
  const { dependencies, calls, checks } = setup();
  const response = await createOrganization(request(), dependencies);
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), organization);
  assert.equal(checks(), 1);
  assert.equal(calls.length, 1);
  const [url, options] = calls[0];
  assert.equal(url, "http://localhost:8080/api/v1/organizations");
  assert.equal(options.method, "POST");
  assert.deepEqual(JSON.parse(options.body), { name: "luios technologies", slug: "luios-technologies" });
  assert.deepEqual(options.headers, { Authorization: `Bearer ${marker}`, "Content-Type": "application/json" });
  assert.equal(options.cache, "no-store");
  assert.equal(options.redirect, "error");
  assert.ok(options.signal instanceof AbortSignal);
});
test("missing session never calls backend", async () => {
  const { dependencies, calls } = setup({ verifiedSession: async () => null });
  assert.equal((await createOrganization(request(), dependencies)).status, 401);
  assert.equal(calls.length, 0);
});
test("missing/cross-site origin is rejected before session verification", async () => {
  for (const headers of [{ origin: "" }, { origin: "https://untrusted.example" }, { "sec-fetch-site": "cross-site" }]) {
    const { dependencies, calls, checks } = setup();
    assert.equal((await createOrganization(request(undefined, headers), dependencies)).status, 403);
    assert.equal(checks(), 0);
    assert.equal(calls.length, 0);
  }
});
test("invalid fields, privileged input, malformed JSON and content types never call backend", async () => {
  const { dependencies, calls } = setup();
  const bodies = [null, [], {}, { name: "Team" }, { slug: "team" }, { ...input, name: " " },
    { ...input, name: "a".repeat(151) }, { ...input, name: 1 },
    ...["", "UPPER", "a_b", "two--hyphens", "-start", "end-", "a".repeat(101)].map(slug => ({ ...input, slug })),
    ...["createdBy", "created_by", "userId", "user_id", "id", "membershipId", "role"].map(key => ({ ...input, [key]: marker }))];
  for (const body of bodies) assert.equal((await createOrganization(request(body), dependencies)).status, 400);
  assert.equal((await createOrganization(request(input, { "content-type": "text/plain" }), dependencies)).status, 415);
  const malformed = new Request("http://localhost:3000/api/organizations", {
    method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: "{",
  });
  assert.equal((await createOrganization(malformed, dependencies)).status, 400);
  assert.equal(calls.length, 0);
});
test("duplicate slug is distinguished from other database conflicts without forwarding diagnostics", async () => {
  for (const [upstream, expected] of [["SLUG_ALREADY_EXISTS", "SLUG_ALREADY_EXISTS"], ["private_constraint_name", "DATA_CONFLICT"]]) {
    const { dependencies } = setup({ fetch: async () => Response.json({ code: upstream, message: marker }, {
      status: 409, headers: { "set-cookie": marker },
    }) });
    const response = await createOrganization(request(), dependencies);
    assert.equal(response.status, 409);
    assert.equal(response.headers.get("set-cookie"), null);
    const body = await response.json();
    assert.equal(body.code, expected);
    assert.ok(!JSON.stringify(body).includes(marker));
    assert.ok(!JSON.stringify(body).includes("private_constraint_name"));
  }
});
test("safe mapping for validation, JWT rejection, missing profile and service failures", async () => {
  for (const [status, expected] of [[400, 400], [401, 401], [404, 404], [403, 502], [500, 502]]) {
    const { dependencies } = setup({ fetch: async () => new Response(marker, { status }) });
    const response = await createOrganization(request(), dependencies);
    assert.equal(response.status, expected);
    assert.ok(!(await response.text()).includes(marker));
  }
});
test("success rejects mismatched identity/organization and strips extra fields", async () => {
  const { dependencies } = setup({ fetch: async () => Response.json({ ...organization, createdBy: userId, token: marker, cookies: marker }, { status: 201 }) });
  assert.deepEqual(await (await createOrganization(request(), dependencies)).json(), organization);
  for (const data of [null, { ...organization, createdBy: "other-user" },
    { ...organization, createdBy: userId, slug: "other-team" },
    { ...organization, createdBy: userId, name: "Other" },
    { ...organization, createdBy: userId, id: "invalid" }]) {
    const { dependencies } = setup({ fetch: async () => Response.json(data, { status: 201 }) });
    assert.equal((await createOrganization(request(), dependencies)).status, 502);
  }
});
test("network failures never leak diagnostics or automatically retry", async () => {
  let attempts = 0;
  const { dependencies } = setup({ fetch: async () => { attempts++; throw new Error(marker); } });
  const response = await createOrganization(request(), dependencies);
  assert.equal(response.status, 502);
  assert.ok(!(await response.text()).includes(marker));
  assert.equal(attempts, 1);
});

test("duplicate slug message stays generic for any submitted slug", async () => {
  for (const slug of ["luios-technologies", "another-team"]) {
    const { dependencies } = setup({ fetch: async () => Response.json({ code: "SLUG_ALREADY_EXISTS" }, { status: 409 }) });
    const response = await createOrganization(request({ name: "Example Team", slug }), dependencies);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), {
      code: "SLUG_ALREADY_EXISTS",
      error: "The submitted organization slug is already in use. No new organization was created by this request.",
    });
  }
});
