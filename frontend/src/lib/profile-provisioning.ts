type Session = { user: { id: string }; accessToken: string };
type Dependencies = {
  verifiedSession: () => Promise<Session | null>;
  fetch: typeof fetch;
  siteUrl: string;
  apiUrl: string;
};

const headers = { "Cache-Control": "private, no-store" };
function error(status: number, message: string, code?: string) {
  return Response.json({ error: message, ...(code ? { code } : {}) }, { status, headers });
}

// Called only by the server route. Dependencies let tests use in-memory fakes,
// so testing this handler never requires live credentials or database writes.
export function provisionProfile(request: Request, dependencies: Dependencies) {
  return writeProfile(request, dependencies, "POST");
}

export function updateProfile(request: Request, dependencies: Dependencies) {
  return writeProfile(request, dependencies, "PATCH");
}

async function writeProfile(request: Request, dependencies: Dependencies, method: "POST" | "PATCH") {
  try {
    const origin = request.headers.get("origin");
    if (origin !== new URL(dependencies.siteUrl).origin
      || request.headers.get("sec-fetch-site") === "cross-site") {
      return error(403, "A same-origin request is required.");
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return error(415, "Send application/json with only a fullName field.");
    }
    const session = await dependencies.verifiedSession();
    if (!session) return error(401, "Your session has expired. Please sign in again.");

    let body: unknown;
    try { body = await request.json(); }
    catch { return error(400, "Send valid JSON with only a fullName field."); }
    if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).length !== 1 || !("fullName" in body)
      || typeof body.fullName !== "string" || !body.fullName.trim()
      || body.fullName.length > 150) {
      return error(400, "Full name must be nonblank and at most 150 characters. Send only fullName.");
    }

    const response = await dependencies.fetch(`${dependencies.apiUrl.replace(/\/$/, "")}/api/v1/users/me${method === "PATCH" ? "/profile" : ""}`, {
      method,
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fullName: body.fullName }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    // Never forward upstream text, headers, tokens, or provider diagnostics.
    if (response.status === 401) return error(401, "The API could not verify your session. Please sign in again.");
    if (response.status === 400) return error(400, "The API rejected the full name. Use a nonblank name of at most 150 characters.");
    if (method === "PATCH" && response.status === 404) return error(404, "Create your application profile before editing it.");
    if (response.status === 409) {
      let code: unknown;
      try { code = (await response.json())?.code; } catch { /* Preserve generic conflict for unknown upstream responses. */ }
      if (code === "PROFILE_IDENTITY_CONFLICT") return error(409,
        "Your account could not be linked to the application database. Contact support; changing your name will not resolve this.",
        "PROFILE_IDENTITY_CONFLICT");
      return error(409, "The profile request conflicts with existing account data.");
    }
    if (response.status !== 200) return error(502, "The API could not complete the profile request.");
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("id" in data) || data.id !== session.user.id
      || !("fullName" in data) || typeof data.fullName !== "string"
      || !("createdAt" in data) || typeof data.createdAt !== "string"
      || !("updatedAt" in data) || typeof data.updatedAt !== "string") {
      return error(502, "The API returned an unexpected profile response.");
    }
    return Response.json({
      id: data.id, fullName: data.fullName, createdAt: data.createdAt, updatedAt: data.updatedAt,
    }, { headers });
  } catch {
    return error(502, "Could not complete the profile request. Refresh to check your profile before retrying.");
  }
}
