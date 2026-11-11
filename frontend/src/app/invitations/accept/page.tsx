import { AuthShell } from "@/components/auth-shell";
import { InvitationAcceptance } from "@/components/invitation-acceptance";
import { captureInvitationScript } from "@/lib/invitation-flow";
export const metadata = { title: "Join your team | ProjectFlow", referrer: "no-referrer" };
export default function AcceptPage() {
  return <><script dangerouslySetInnerHTML={{ __html: captureInvitationScript }} /><AuthShell><InvitationAcceptance /></AuthShell></>;
}
