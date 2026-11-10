type Dependencies = {
  verifiedSession: () => Promise<{ user: { id: string }; accessToken: string } | null>;
  fetch: typeof fetch;
  siteUrl: string;
  apiUrl: string;
};
const headers = { "Cache-Control": "private, no-store" };
function failure(status: number, code: string, message: string) {
  return Response.json({ code, error: message }, { status, headers });
}

// The server route supplies the real session and fetch; tests supply offline fakes.
export async function createOrganization(request: Request, dependencies: Dependencies) {
  try {
    if (request.headers.get("origin") !== new URL(dependencies.siteUrl).origin
      || request.headers.get("sec-fetch-site") === "cross-site") {
      return failure(403, "ORIGIN_REJECTED", "A same-origin request is required.");
    }
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return failure(415, "INVALID_INPUT", "Send application/json with only name and slug.");
    }
    const session = await dependencies.verifiedSession();
    if (!session) return failure(401, "UNAUTHENTICATED", "Please sign in again.");
    let body: unknown;
    try { body = await request.json(); }
    catch { return failure(400, "INVALID_INPUT", "Send valid JSON with only name and slug."); }
    if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).length !== 2 || !("name" in body) || !("slug" in body)
      || typeof body.name !== "string" || !body.name.trim() || body.name.length > 150
      || typeof body.slug !== "string" || body.slug.length > 100
      || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(body.slug)) {
      return failure(400, "INVALID_INPUT", "Provide a nonblank name of at most 150 characters and a valid lowercase slug of at most 100 characters.");
    }
    const response = await dependencies.fetch(`${dependencies.apiUrl.replace(/\/$/, "")}/api/v1/organizations`, {
      method: "POST",
      headers: { Authorization: `Bearer ${session.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: body.name.trim(), slug: body.slug }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401) return failure(401, "UNAUTHENTICATED", "The API could not verify your session. Please sign in again.");
    if (response.status === 400) return failure(400, "INVALID_INPUT", "The API rejected the organization details.");
    if (response.status === 404) return failure(404, "PROFILE_NOT_FOUND", "Your application profile is required before creating an organization.");
    if (response.status === 409) {
      const data: unknown = await response.json().catch(() => null);
      if (data && typeof data === "object" && "code" in data && data.code === "SLUG_ALREADY_EXISTS") {
        return failure(409, "SLUG_ALREADY_EXISTS", "The submitted organization slug is already in use. No new organization was created by this request.");
      }
      return failure(409, "DATA_CONFLICT", "The organization request conflicts with existing data.");
    }
    if (response.status !== 201) return failure(502, "API_UNAVAILABLE", "The organization request could not be completed. It may have succeeded; check your organizations before retrying.");
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("id" in data) || typeof data.id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.id)
      || !("createdBy" in data) || data.createdBy !== session.user.id
      || !("name" in data) || data.name !== body.name.trim()
      || !("slug" in data) || data.slug !== body.slug) {
      return failure(502, "UNEXPECTED_RESPONSE", "The API returned an unexpected response. Check your organizations before retrying.");
    }
    // Only allowlisted organization fields leave the server. Never forward headers or raw errors.
    return Response.json({ id: data.id, name: data.name, slug: data.slug }, { status: 201, headers });
  } catch {
    return failure(502, "API_UNAVAILABLE", "Could not complete the organization request. It may have succeeded; check your organizations before retrying.");
  }
}
