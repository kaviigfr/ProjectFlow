import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth-shell";
import { PasswordRecoveryForm } from "@/components/password-recovery-form";
import { recoveryAuthorized } from "@/lib/password-recovery";
import { passwordRecoveryDeps } from "@/lib/password-recovery-server";
export const metadata = { title: "Set new password | ProjectFlow", referrer: "no-referrer" as const, robots: { index: false, follow: false } };
async function Content() {
  await connection();
  if (!await recoveryAuthorized(passwordRecoveryDeps())) return <><h1 className="text-2xl auth-heading">A new recovery link is required</h1><p className="mt-4 auth-muted">This recovery session is missing, invalid or expired.</p><Link className="text-link" href="/forgot-password">Request a recovery email</Link></>;
  return <PasswordRecoveryForm kind="update" />;
}
export default function SetNewPassword() {
  return <AuthShell><Suspense fallback={<p role="status">Checking recovery session…</p>}><Content /></Suspense></AuthShell>;
}
