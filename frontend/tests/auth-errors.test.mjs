import assert from "node:assert/strict";
import { test } from "node:test";
import { loginErrorMessage, logAuthFailure } from "../src/lib/auth-errors.ts";

test("invalid credentials get credential guidance", () => {
  assert.match(loginErrorMessage({ code: "invalid_credentials", status: 400 }), /email and password/);
});
test("unconfirmed users get confirmation guidance", () => {
  assert.match(loginErrorMessage({ code: "email_not_confirmed", status: 400 }), /Confirm your email/);
});
test("rate limits get retry guidance", () => {
  assert.match(loginErrorMessage({ status: 429 }), /Too many attempts/);
});
test("configuration failures are not described as bad passwords", () => {
  for (const status of [401, 403]) assert.match(loginErrorMessage({ status }), /configuration issue/);
});
test("network, service, and unknown errors are not described as bad passwords", () => {
  for (const error of [new Error("network"), { status: 503 }, { status: 400 }, null]) {
    assert.match(loginErrorMessage(error), /temporarily unavailable/);
  }
});
test("diagnostics emit only allowlisted code, status, and fixed operation", () => {
  const original = console.warn;
  const calls = [];
  console.warn = (...args) => calls.push(args);
  try {
    logAuthFailure("login", { code: "invalid_credentials", status: 400, message: "REDACT_ME", password: "REDACT_ME", access_token: "REDACT_ME", cookies: "REDACT_ME" });
    logAuthFailure("login", { code: "REDACT_ME", status: "REDACT_ME", message: "REDACT_ME" });
    logAuthFailure("REDACT_ME", { code: "REDACT_ME" });
    assert.deepEqual(calls, [
      ["[ProjectFlow auth]", { operation: "login", code: "invalid_credentials", status: 400 }],
      ["[ProjectFlow auth]", { operation: "login", code: "unknown", status: null }],
      ["[ProjectFlow auth]", { operation: "unknown", code: "unknown", status: null }],
    ]);
  } finally { console.warn = original; }
});
