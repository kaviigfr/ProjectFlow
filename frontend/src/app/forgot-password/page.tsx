import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { AuthShell } from "@/components/auth-shell";
import { PasswordRecoveryForm } from "@/components/password-recovery-form";
import { passwordRecoveryDeps } from "@/lib/password-recovery-server";
export const metadata = { title: "Recover password | ProjectFlow", referrer: "no-referrer" as const, robots: { index: false, follow: false } };
async function Content({ searchParams }: { searchParams: Promise<{ recovery?: string }> }) {
  await connection();
  if (!passwordRecoveryDeps().config.enabled) return <><h1 className="text-2xl auth-heading">Password recovery is unavailable</h1><p className="mt-4 auth-muted">Contact your workspace administrator for help accessing your account.</p><Link className="text-link" href="/login">Back to sign in</Link></>;
  return <PasswordRecoveryForm kind="request" invalid={(await searchParams).recovery === "invalid"} />;
}
export default function ForgotPassword(props: { searchParams: Promise<{ recovery?: string }> }) {
  return <AuthShell><Suspense fallback={<p role="status">Loading recovery…</p>}><Content {...props} /></Suspense></AuthShell>;
}
