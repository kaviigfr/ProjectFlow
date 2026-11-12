import { memberPage } from "./fixtures/collection-pages.mjs";
import { taskPage } from "./fixtures/task-pages.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { validateTaskInput, buildTaskPatch, canMoveTask, parseTask, parseMembers, TASK_STATUSES, TASK_PRIORITIES } from "../src/lib/tasks.ts";
import { proxyTasks } from "../src/lib/task-proxy.ts";
const org = "11111111-1111-4111-8111-111111111111", project = "22222222-2222-4222-8222-222222222222", id = "33333333-3333-4333-8333-333333333333", user = "44444444-4444-4444-8444-444444444444", other = "55555555-5555-4555-8555-555555555555";
const secret = "FAKE_SECRET_NEVER_RETURN";
const task = { id, organizationId: org, projectId: project, title: "Test task", description: "Context", sprintId: null, storyPoints: null, status: "BACKLOG", priority: "MEDIUM", dueDate: "2027-02-28", assigneeId: user, createdBy: user, createdAt: "2026-11-10T00:00:00Z", updatedAt: "2026-11-10T00:00:00Z" };
const draft = { title: task.title, description: task.description, status: task.status, priority: task.priority, dueDate: task.dueDate, assigneeId: task.assigneeId };
const scope = { organizationId: org, projectId: project };
function request(method = "GET", body, headers = {}) {
  return new Request("http://localhost:3000/api/tasks", { method, headers: { origin: "http://localhost:3000", "content-type": "application/json", ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
function setup(response = taskPage([task], org, project), status = 200, overrides = {}) {
  const calls = [];
  const dependencies = { verifiedSession: async () => ({ user: { id: user }, accessToken: secret }), siteUrl: "http://localhost:3000", apiUrl: "http://localhost:8080/",
    fetch: async (...args) => { calls.push(args); return Response.json(response, { status, headers: { "set-cookie": secret } }); }, ...overrides };
  return { calls, dependencies };
}
test("task form defaults, lengths, statuses and priorities are validated", () => {
  assert.deepEqual(validateTaskInput({ title: "  Next step  " }, true), { title: "Next step", status: "BACKLOG", priority: "MEDIUM" });
  for (const status of TASK_STATUSES) assert.deepEqual(validateTaskInput({ status }), { status });
  for (const priority of TASK_PRIORITIES) assert.deepEqual(validateTaskInput({ priority }), { priority });
  assert.ok(validateTaskInput({ title: "a".repeat(150), description: "b".repeat(5000) }, true));
  for (const value of [{}, null, [], { title: " " }, { title: null }, { title: 123 }, { title: "a".repeat(151) }, { description: "b".repeat(5001) }, { status: null }, { status: "ACTIVE" }, { priority: 1 }, { dueDate: "2027-02-30" }, { dueDate: "0000-01-01" }, { assigneeId: "invalid" }]) assert.equal(validateTaskInput(value), null);
  for (const key of ["id", "organizationId", "projectId", "createdBy", "userId", "role", "provided", "updatedAt"]) assert.equal(validateTaskInput({ title: "Valid", [key]: user }, true), null);
});
test("task patches preserve absent fields and clear nullable fields with null", () => {
  assert.deepEqual(buildTaskPatch(task, draft), {});
  assert.deepEqual(buildTaskPatch(task, { ...draft, description: "", dueDate: "", assigneeId: "" }), { description: null, dueDate: null, assigneeId: null });
  assert.deepEqual(buildTaskPatch(task, { ...draft, status: "DONE" }), { status: "DONE" });
  assert.deepEqual(validateTaskInput({ description: null, dueDate: null, assigneeId: null }), { description: null, dueDate: null, assigneeId: null });
});
test("movement permissions require manager or the current assigned MEMBER", () => {
  for (const role of ["OWNER", "ADMIN"]) assert.equal(canMoveTask(task, role, other), true);
  assert.equal(canMoveTask(task, "MEMBER", user), true);
  for (const role of ["MEMBER", null, "SUPERUSER"]) assert.equal(canMoveTask(task, role, other), false);
  assert.equal(canMoveTask({ ...task, assigneeId: null }, "MEMBER", user), false);
});
test("GET forwards JWT server-side with full scope and filters sensitive response fields", async () => {
  const { dependencies, calls } = setup(taskPage([{ ...task, token: secret }], org, project));
  const response = await proxyTasks(request(), scope, dependencies);
  assert.equal(response.status, 200); assert.deepEqual(await response.json(), taskPage([task], org, project));
  assert.equal(response.headers.get("set-cookie"), null); assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(calls[0][0], `http://localhost:8080/api/v1/organizations/${org}/projects/${project}/tasks`);
  assert.deepEqual(calls[0][1].headers, { Authorization: `Bearer ${secret}` });
  assert.equal(calls[0][1].redirect, "error"); assert.equal(calls[0][1].cache, "no-store"); assert.ok(calls[0][1].signal instanceof AbortSignal);
});
test("POST and PATCH forward only task fields and preserve status-only and null semantics", async () => {
  const create = setup(task, 201);
  assert.equal((await proxyTasks(request("POST", { title: " Task " }), scope, create.dependencies)).status, 201);
  assert.deepEqual(JSON.parse(create.calls[0][1].body), { title: "Task", status: "BACKLOG", priority: "MEDIUM" });
  for (const body of [{ status: "IN_REVIEW" }, { description: null, dueDate: null, assigneeId: null }]) {
    const edit = setup(task);
    assert.equal((await proxyTasks(request("PATCH", body), { ...scope, taskId: id }, edit.dependencies)).status, 200);
    assert.deepEqual(JSON.parse(edit.calls[0][1].body), body);
    assert.ok(edit.calls[0][0].endsWith(`/projects/${project}/tasks/${id}`));
  }
});
test("member directory is read-only, authenticated, and allowlisted", async () => {
  const fixture = { id: user, fullName: "Test member", role: "MEMBER" };
  const { dependencies, calls } = setup(memberPage([{ ...fixture, email: secret }]));
  assert.deepEqual(await (await proxyTasks(request(), { organizationId: org, members: true }, dependencies)).json(), memberPage([fixture]));
  assert.equal(calls[0][0], `http://localhost:8080/api/v1/organizations/${org}/members`);
  assert.equal((await proxyTasks(request("POST", {}), { organizationId: org, members: true }, dependencies)).status, 405);
  assert.equal(parseMembers([{ ...fixture, role: "SUPERUSER" }]), null);
});
test("role denials, assignment errors, expired JWTs and hidden resources retain safe statuses", async () => {
  for (const status of [400, 401, 403, 404, 409, 500]) {
    const { dependencies } = setup({ privateError: secret }, status);
    const response = await proxyTasks(request("PATCH", { status: "DONE" }), { ...scope, taskId: id }, dependencies);
    assert.equal(response.status, status === 500 ? 502 : status); assert.ok(!(await response.text()).includes(secret));
  }
});
test("invalid scopes, missing sessions and cross-origin mutations do not reach upstream", async () => {
  const { dependencies, calls } = setup();
  for (const bad of [{ ...scope, organizationId: "../" }, { ...scope, projectId: "bad" }, { ...scope, taskId: "bad" }]) assert.equal((await proxyTasks(request(), bad, dependencies)).status, 400);
  for (const origin of ["", "null", "https://evil.example"]) assert.equal((await proxyTasks(request("POST", { title: "Valid" }, { origin }), scope, dependencies)).status, 403);
  assert.equal((await proxyTasks(request("POST", { title: "Valid" }, { "content-type": "text/plain" }), scope, dependencies)).status, 415);
  assert.equal((await proxyTasks(request("POST", { title: "Valid", createdBy: user }), scope, dependencies)).status, 400);
  assert.equal((await proxyTasks(request(), scope, { ...dependencies, verifiedSession: async () => null })).status, 401);
  assert.equal(calls.length, 0);
});
test("cross-organization, project, and task responses fail closed", async () => {
  for (const payload of [{ ...task, organizationId: other }, { ...task, projectId: other }, { ...task, id: other }]) {
    assert.equal(parseTask(payload, org, project, id), null);
    const { dependencies } = setup(payload);
    assert.equal((await proxyTasks(request(), { ...scope, taskId: id }, dependencies)).status, 502);
  }
  const { dependencies } = setup([{ ...task, projectId: other }]);
  assert.equal((await proxyTasks(request(), scope, dependencies)).status, 502);
});
test("network failures and creator mismatches are sanitized and never retried", async () => {
  let attempts = 0;
  const { dependencies } = setup(null, 200, { fetch: async () => { attempts++; throw new Error(secret); } });
  const response = await proxyTasks(request("POST", { title: "Valid" }), scope, dependencies);
  assert.equal(response.status, 502); assert.ok(!(await response.text()).includes(secret)); assert.equal(attempts, 1);
  const mismatch = setup({ ...task, createdBy: other }, 201);
  assert.equal((await proxyTasks(request("POST", { title: "Valid" }), scope, mismatch.dependencies)).status, 502);
});
