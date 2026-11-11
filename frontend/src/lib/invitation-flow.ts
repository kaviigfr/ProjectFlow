import { validInviteToken } from "./team.ts";
export { validInviteToken };
export const INVITATION_COOKIE = "pf-invitation";
// Fixed local continuation only; never redirect to a URL supplied by an invite link.
export const invitationDestination = (value: unknown) => value === "invitation" ? "/invitations/accept" : "/dashboard";
export const captureInvitationScript = `(() => {
  const fragment = location.hash;
  if (!fragment) return;
  history.replaceState(null, '', '/invitations/accept');
  const token = new URLSearchParams(fragment.slice(1)).get('token');
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) { window.__projectflowInvitationCapture = Promise.resolve(false); return; }
  window.__projectflowInvitationCapture = fetch('/api/invitations/context', {
    method: 'POST', credentials: 'same-origin', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({token}), cache: 'no-store'
  }).then(r => r.ok).catch(() => false);
})();`;
