import { isUuid } from "./projects.ts";
export const ROLES = ["OWNER", "ADMIN", "MEMBER"] as const;
export type Role = typeof ROLES[number];
export type Invitation = { id: string; organizationId: string; email: string; role: "ADMIN" | "MEMBER"; createdAt: string; expiresAt: string; acceptedAt: string | null; revokedAt: string | null };
export const validInviteToken = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
export const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
export function invitationState(invitation: Invitation) {
  return invitation.acceptedAt ? "Accepted" : invitation.revokedAt ? "Revoked" : Date.parse(invitation.expiresAt) <= Date.now() ? "Expired" : "Pending";
}
export function parseInvitation(value: unknown, organizationId: string): Invitation | null {
  if (!isObject(value) || typeof value.id !== "string" || !isUuid(value.id) || value.organizationId !== organizationId
      || typeof value.email !== "string" || value.email.length > 254 || !["ADMIN", "MEMBER"].includes(String(value.role))
      || typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))
      || typeof value.expiresAt !== "string" || !Number.isFinite(Date.parse(value.expiresAt))
      || (value.acceptedAt !== null && (typeof value.acceptedAt !== "string" || !Number.isFinite(Date.parse(value.acceptedAt))))
      || (value.revokedAt !== null && (typeof value.revokedAt !== "string" || !Number.isFinite(Date.parse(value.revokedAt))))) return null;
  return { id: value.id, organizationId, email: value.email, role: value.role as Invitation["role"], createdAt: value.createdAt, expiresAt: value.expiresAt, acceptedAt: value.acceptedAt as string | null, revokedAt: value.revokedAt as string | null };
}
export function teamMessage(code: string) {
  const messages: Record<string, string> = {
    UNAUTHORIZED: "Sign in to continue.", TEAM_FORBIDDEN: "You do not have permission for this action. Refresh to check your access.",
    INVITATION_EMAIL_MISMATCH: "Sign in with the invited email address and verify that email before accepting.",
    INVITATION_USED: "This invitation has already been accepted.", INVITATION_UNAVAILABLE: "This invitation has expired, was revoked, or is no longer available. Ask a manager for a new invitation.",
    ALREADY_MEMBER: "This account is already a member. Invitations cannot change an existing member’s role.",
    INVITATION_PENDING: "A pending invitation already exists for this email. Revoke it before sending another.",
    LAST_OWNER: "Keep at least one OWNER. Promote another member before removing or demoting the last owner.",
    PROFILE_NOT_FOUND: "Set up your application profile before accepting this invitation.",
    INVITATION_DELIVERY_UNAVAILABLE: "Invitation delivery is not configured or is unavailable. No invitation was created.",
    INVITATION_NOT_FOUND: "This invitation is invalid or unavailable.", ORGANIZATION_NOT_FOUND: "This workspace is unavailable or your access has changed.",
    MEMBER_NOT_FOUND: "This member is no longer available in this workspace.", INVALID_INPUT: "Check the email address, role, and request fields.",
  };
  return messages[code] || "The request could not complete. Refresh before retrying; changes may have succeeded.";
}
export const TEAM_CODES = ["TEAM_FORBIDDEN", "INVITATION_EMAIL_MISMATCH", "INVITATION_USED", "INVITATION_UNAVAILABLE", "ALREADY_MEMBER", "INVITATION_PENDING", "LAST_OWNER", "PROFILE_NOT_FOUND", "INVITATION_DELIVERY_UNAVAILABLE", "INVITATION_NOT_FOUND", "ORGANIZATION_NOT_FOUND", "MEMBER_NOT_FOUND", "INVALID_INPUT"];
