import { collectionPage } from "./fixtures/collection-pages.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildProjectPatch, canManageProjects, parseProject, PROJECT_STATUSES, validateProjectInput } from "../src/lib/projects.ts";
import { proxyProjects } from "../src/lib/project-proxy.ts";

const organizationId = "11111111-1111-4111-8111-111111111111";
const projectId = "22222222-2222-4222-8222-222222222222";
const userId = "33333333-3333-4333-8333-333333333333";
const otherOrg = "44444444-4444-4444-8444-444444444444";
const secret = "FAKE_SECRET_ONLY_FOR_TESTING";
const project = { id: projectId, organizationId, name: "Real response project", description: "Original details", status: "PLANNED", createdBy: userId, createdAt: "2026-11-10T00:00:00Z", updatedAt: "2026-11-10T01:00:00Z" };
function request(method = "GET", body, headers = {}) {
  return new Request(`http://localhost:3000/api/organizations/${organizationId}/projects`, {
    method, headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function setup(overrides = {}) {
  const calls = [];
  const dependencies = { siteUrl: "http://localhost:3000", apiUrl: "http://localhost:8080/",
    verifiedSession: async () => ({ user: { id: userId }, accessToken: secret }),
    fetch: async (...args) => { calls.push(args); return Response.json(collectionPage([project])); }, ...overrides,
  };
  return { dependencies, calls };
}
test("role controls fail closed; only OWNER and ADMIN may manage projects", () => {
  for (const role of ["OWNER", "ADMIN"]) assert.equal(canManageProjects(role), true);
  for (const role of ["MEMBER", null, undefined, "owner", "SUPERUSER", {}]) assert.equal(canManageProjects(role), false);
});
test("create validation trims name and defaults status", () => {
  assert.deepEqual(validateProjectInput({ name: "  Launch  " }, "create"), { name: "Launch", status: "PLANNED" });
  for (const status of PROJECT_STATUSES) assert.equal(validateProjectInput({ name: "Launch", status }, "create").status, status);
  assert.ok(validateProjectInput({ name: "a".repeat(150), description: "b".repeat(5000) }, "create"));
});
test("invalid form values and unexpected ownership fields are rejected", () => {
  for (const body of [{}, null, [], { name: " " }, { name: null }, { name: 1 }, { name: "a".repeat(151) },
    { name: "Valid", description: "a".repeat(5001) }, { name: "Valid", description: false },
    ...[null, "active", "INVALID", 0].map(status => ({ name: "Valid", status })),
    ...["organizationId", "createdBy", "role", "id", "userId", "membershipId"].map(key => ({ name: "Valid", [key]: userId }))]) {
    assert.equal(validateProjectInput(body, "create"), null);
  }
  for (const body of [{}, { name: null }, { name: " " }, { status: null }, { status: "bad" }, { role: "OWNER" }]) assert.equal(validateProjectInput(body, "patch"), null);
});
test("PATCH includes only changed fields and clears description with null", () => {
  const draft = { name: project.name, description: project.description, status: project.status };
  assert.deepEqual(buildProjectPatch(project, draft), {});
  assert.deepEqual(buildProjectPatch(project, { ...draft, name: " Renamed " }), { name: "Renamed" });
  assert.deepEqual(buildProjectPatch(project, { ...draft, description: "" }), { description: null });
  assert.deepEqual(buildProjectPatch(project, { ...draft, status: "COMPLETED" }), { status: "COMPLETED" });
  assert.deepEqual(buildProjectPatch({ ...project, description: null }, { ...draft, description: "" }), {});
  assert.deepEqual(validateProjectInput({ description: null }, "patch"), { description: null });
  assert.deepEqual(validateProjectInput({ description: "" }, "patch"), { description: "" });
});
test("GET forwards verified server-side token, scopes URL and strips extra fields", async () => {
  const { dependencies, calls } = setup({ fetch: async (...args) => { calls.push(args); return Response.json(collectionPage([{ ...project, accessToken: secret }]), { headers: { "set-cookie": secret } }); } });
  const response = await proxyProjects(request(), { organizationId }, dependencies);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), collectionPage([project]));
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const [url, options] = calls[0];
  assert.equal(url, `http://localhost:8080/api/v1/organizations/${organizationId}/projects`);
  assert.deepEqual(options.headers, { Authorization: `Bearer ${secret}` });
  assert.equal(options.method, "GET"); assert.equal(options.body, undefined);
  assert.equal(options.redirect, "error"); assert.equal(options.cache, "no-store"); assert.ok(options.signal instanceof AbortSignal);
});
test("POST sends only validated fields and preserves 201", async () => {
  const calls = [];
  const { dependencies } = setup({ fetch: async (...args) => { calls.push(args); return Response.json(project, { status: 201 }); } });
  const response = await proxyProjects(request("POST", { name: "  Launch  ", description: null }), { organizationId }, dependencies);
  assert.equal(response.status, 201);
  assert.deepEqual(JSON.parse(calls[0][1].body), { name: "Launch", description: null, status: "PLANNED" });
  assert.equal(calls[0][1].method, "POST"); assert.equal(calls[0][1].headers.Cookie, undefined);
});
test("PATCH forwards null clearing and preserves omitted fields", async () => {
  const calls = [];
  const { dependencies } = setup({ fetch: async (...args) => { calls.push(args); return Response.json({ ...project, description: null }); } });
  const response = await proxyProjects(request("PATCH", { description: null }), { organizationId, projectId }, dependencies);
  assert.equal(response.status, 200);
  assert.equal(calls[0][0], `http://localhost:8080/api/v1/organizations/${organizationId}/projects/${projectId}`);
  assert.equal(calls[0][1].body, '{"description":null}'); assert.equal(calls[0][1].method, "PATCH");
});
test("detail route forwards both organization and project identifiers", async () => {
  const { dependencies, calls } = setup({ fetch: async (...args) => { calls.push(args); return Response.json(project); } });
  assert.equal((await proxyProjects(request(), { organizationId, projectId }, dependencies)).status, 200);
  assert.ok(calls[0][0].endsWith(`/${organizationId}/projects/${projectId}`));
});
test("non-members, MEMBER writes and JWT expiry preserve safe backend statuses", async () => {
  for (const method of ["GET", "POST", "PATCH"]) {
    for (const status of [400, 401, 403, 404, 409, 500]) {
      const { dependencies } = setup({ fetch: async () => new Response(secret, { status, headers: { "set-cookie": secret } }) });
      const params = { organizationId, ...(method === "PATCH" ? { projectId } : {}) };
      const response = await proxyProjects(request(method, method === "GET" ? undefined : { name: "Valid" }), params, dependencies);
      assert.equal(response.status, status === 500 ? 502 : status);
      assert.equal(response.headers.get("set-cookie"), null); assert.ok(!(await response.text()).includes(secret));
    }
  }
});
test("unauthenticated requests never contact backend", async () => {
  const { dependencies, calls } = setup({ verifiedSession: async () => null });
  assert.equal((await proxyProjects(request(), { organizationId }, dependencies)).status, 401);
  assert.equal(calls.length, 0);
});
test("mutations require same origin and JSON; invalid input cannot reach backend", async () => {
  const { dependencies, calls } = setup();
  for (const method of ["POST", "PATCH"]) {
    const params = { organizationId, ...(method === "PATCH" ? { projectId } : {}) };
    for (const origin of ["", "https://evil.example", "null"]) assert.equal((await proxyProjects(request(method, { name: "Valid" }, { origin }), params, dependencies)).status, 403);
    assert.equal((await proxyProjects(request(method, { name: "Valid" }, { "sec-fetch-site": "cross-site" }), params, dependencies)).status, 403);
    assert.equal((await proxyProjects(request(method, { name: "Valid" }, { "content-type": "text/plain" }), params, dependencies)).status, 415);
    for (const body of [{}, { name: " " }, { name: "Valid", role: "OWNER" }]) assert.equal((await proxyProjects(request(method, body), params, dependencies)).status, 400);
  }
  assert.equal(calls.length, 0);
});
test("malformed IDs cannot be used as upstream paths", async () => {
  const { dependencies, calls } = setup();
  for (const params of [{ organizationId: "invalid" }, { organizationId: "../other" }, { organizationId, projectId: "invalid" }]) {
    assert.equal((await proxyProjects(request(), params, dependencies)).status, 400);
  }
  assert.equal(calls.length, 0);
});
test("cross-organization and wrong-project responses fail closed", async () => {
  for (const [method, data] of [["GET", [{ ...project, organizationId: otherOrg }]], ["PATCH", { ...project, organizationId: otherOrg }], ["GET", [{ ...project, status: "UNKNOWN" }]]]) {
    const { dependencies } = setup({ fetch: async () => Response.json(data) });
    assert.equal((await proxyProjects(request(method, method === "PATCH" ? { name: "Valid" } : undefined), { organizationId, ...(method === "PATCH" ? { projectId } : {}) }, dependencies)).status, 502);
  }
  const { dependencies } = setup({ fetch: async () => Response.json({ ...project, id: otherOrg }) });
  assert.equal((await proxyProjects(request(), { organizationId, projectId }, dependencies)).status, 502);
  assert.equal(parseProject({ ...project, organizationId: otherOrg }, organizationId), null);
});
test("POST validates creator identity; PATCH may preserve a different creator", async () => {
  const { dependencies } = setup({ fetch: async () => Response.json({ ...project, createdBy: otherOrg }, { status: 201 }) });
  assert.equal((await proxyProjects(request("POST", { name: "Valid" }), { organizationId }, dependencies)).status, 502);
  const { dependencies: edit } = setup({ fetch: async () => Response.json({ ...project, createdBy: otherOrg }) });
  assert.equal((await proxyProjects(request("PATCH", { status: "ACTIVE" }), { organizationId, projectId }, edit)).status, 200);
});
test("empty lists are real empty states; malformed JSON and network failures are sanitized", async () => {
  const { dependencies } = setup({ fetch: async () => Response.json(collectionPage([])) });
  assert.deepEqual(await (await proxyProjects(request(), { organizationId }, dependencies)).json(), collectionPage([]));
  let attempts = 0;
  const { dependencies: failing } = setup({ fetch: async () => { attempts++; throw new Error(secret); } });
  const response = await proxyProjects(request("POST", { name: "Valid" }), { organizationId }, failing);
  assert.equal(response.status, 502); assert.ok(!(await response.text()).includes(secret)); assert.equal(attempts, 1);
  const malformed = new Request("http://localhost:3000/api/organizations/x/projects", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: "{" });
  assert.equal((await proxyProjects(malformed, { organizationId }, dependencies)).status, 400);
});
