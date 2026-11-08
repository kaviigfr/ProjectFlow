// Never log provider messages, URLs, error objects, form values, or sessions.
const safeOperations = new Set(["login", "register", "logout", "session", "cookie_write"]);
const safeCodes = new Set([
  "invalid_credentials", "email_not_confirmed", "over_request_rate_limit",
  "over_email_send_rate_limit", "request_timeout", "unexpected_failure",
  "email_provider_disabled", "signup_disabled", "weak_password", "bad_jwt",
  "session_not_found", "refresh_token_not_found", "refresh_token_already_used",
]);

function errorFields(error: unknown) {
  const source = error && typeof error === "object" ? error as Record<string, unknown> : {};
  return {
    code: typeof source.code === "string" && safeCodes.has(source.code) ? source.code : "unknown",
    status: typeof source.status === "number" && Number.isInteger(source.status)
      && source.status >= 100 && source.status <= 599 ? source.status : null,
  };
}

export function logAuthFailure(operation: "login" | "register" | "logout" | "session" | "cookie_write", error: unknown) {
  console.warn("[ProjectFlow auth]", { operation: safeOperations.has(operation) ? operation : "unknown", ...errorFields(error) });
}

export function loginErrorMessage(error: unknown): string {
  const { code, status } = errorFields(error);
  if (code === "invalid_credentials") return "Unable to sign in. Check your email and password and try again.";
  if (code === "email_not_confirmed") return "Confirm your email before signing in. Check your inbox and spam folder.";
  if (status === 429 || code === "over_request_rate_limit") return "Too many attempts. Please wait a few minutes and try again.";
  if (code === "email_provider_disabled") return "Password sign-in is currently unavailable. Please contact support.";
  // 401/403 may indicate invalid API configuration, not an incorrect user password.
  if (status === 401 || status === 403 || code === "bad_jwt") return "Sign-in is unavailable due to an authentication configuration issue. Please contact support.";
  return "The sign-in service is temporarily unavailable. Please try again shortly.";
}
