import { parseCollection, parseOrganization, type CollectionPage } from "./collection-pagination.ts";
export type Profile = { id: string; fullName: string };
export type Organization = { id: string; name: string; slug: string; membershipRole: "OWNER" | "ADMIN" | "MEMBER" | null };
export type Resource<T> = { status: "ready"; data: T } | { status: "missing" | "error" | "unauthorized" };
export type DashboardData = { profile: Resource<Profile>; organizations: Resource<CollectionPage<Organization>> };
type Session = { user: { id: string }; accessToken: string };
function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Invoked by a Server Component only. Return allowlisted display data, never the session.
export async function loadDashboard(session: Session, apiUrl: string, fetcher: typeof fetch = fetch): Promise<DashboardData> {
  async function read<T>(path: string, parse: (value: unknown) => T | null, allowMissing = false): Promise<Resource<T>> {
    try {
      const response = await fetcher(`${apiUrl.replace(/\/$/, "")}${path}`, {
        headers: { Authorization: `Bearer ${session.accessToken}` },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10000),
      });
      if (response.status === 401) return { status: "unauthorized" };
      if (response.status === 404 && allowMissing) return { status: "missing" };
      if (!response.ok) return { status: "error" };
      const data = parse(await response.json());
      return data === null ? { status: "error" } : { status: "ready", data };
    } catch { return { status: "error" }; }
  }
  const [profile, organizations] = await Promise.all([
    read("/api/v1/users/me/profile", value => {
      if (!isObject(value) || value.id !== session.user.id || typeof value.fullName !== "string" || !value.fullName.trim()) return null;
      return { id: session.user.id, fullName: value.fullName };
    }, true),
    read("/api/v1/organizations", value => parseCollection(value, parseOrganization)),
  ]);
  return { profile, organizations };
}
