export const PROJECT_STATUSES = ["PLANNED", "ACTIVE", "ON_HOLD", "COMPLETED", "CANCELLED"] as const;
export type ProjectStatus = typeof PROJECT_STATUSES[number];
export const STATUS_LABELS: Record<ProjectStatus, string> = {
  PLANNED: "Planned", ACTIVE: "Active", ON_HOLD: "On hold", COMPLETED: "Completed", CANCELLED: "Cancelled",
};
export type Project = {
  id: string; organizationId: string; name: string; description: string | null; status: ProjectStatus;
  createdBy: string; createdAt: string; updatedAt: string;
};
export type ProjectDraft = { name: string; description: string; status: ProjectStatus };
export type ProjectInput = { name?: string; description?: string | null; status?: ProjectStatus };
export const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const canManageProjects = (role: unknown) => role === "OWNER" || role === "ADMIN";
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const isStatus = (value: unknown): value is ProjectStatus => typeof value === "string" && PROJECT_STATUSES.some(status => status === value);

export function validateProjectInput(value: unknown, mode: "create" | "patch"): ProjectInput | null {
  if (!object(value) || !Object.keys(value).length || Object.keys(value).some(key => !["name", "description", "status"].includes(key))) return null;
  const input: ProjectInput = {};
  if ("name" in value) {
    if (typeof value.name !== "string" || !value.name.trim() || value.name.length > 150) return null;
    input.name = value.name.trim();
  } else if (mode === "create") return null;
  if ("description" in value) {
    if (value.description !== null && (typeof value.description !== "string" || value.description.length > 5000)) return null;
    input.description = value.description as string | null;
  }
  if ("status" in value) {
    if (!isStatus(value.status)) return null;
    input.status = value.status;
  } else if (mode === "create") input.status = "PLANNED";
  return input;
}
export function buildProjectPatch(original: Project, draft: ProjectDraft): ProjectInput {
  const patch: ProjectInput = {};
  if (draft.name.trim() !== original.name) patch.name = draft.name.trim();
  if (draft.description !== (original.description ?? "")) patch.description = draft.description === "" ? null : draft.description;
  if (draft.status !== original.status) patch.status = draft.status;
  return patch;
}
export function parseProject(value: unknown, organizationId: string, projectId?: string): Project | null {
  if (!object(value) || typeof value.id !== "string" || !isUuid(value.id) || (projectId && value.id !== projectId)
    || value.organizationId !== organizationId || typeof value.name !== "string" || !value.name.trim()
    || (value.description !== null && typeof value.description !== "string") || !isStatus(value.status)
    || typeof value.createdBy !== "string" || !isUuid(value.createdBy)
    || typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))
    || typeof value.updatedAt !== "string" || !Number.isFinite(Date.parse(value.updatedAt))) return null;
  return { id: value.id, organizationId, name: value.name, description: value.description as string | null,
    status: value.status, createdBy: value.createdBy, createdAt: value.createdAt, updatedAt: value.updatedAt };
}
export function projectErrorMessage(status: number) {
  if (status === 401) return "Your session could not be verified. Please sign in again.";
  if (status === 403) return "You no longer have permission to change projects. Refresh your workspace permissions.";
  if (status === 404) return "This project or workspace is unavailable, or you no longer have access.";
  if (status === 400 || status === 415) return "Check the project name, description, and status and try again.";
  if (status === 409) return "The request conflicts with existing data. Refresh before trying again.";
  return "Could not complete the request. If you submitted changes, refresh before retrying; they may have succeeded.";
}
