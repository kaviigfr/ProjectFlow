import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const metadata = { title: "Create account | ProjectFlow" };
async function RegistrationForm({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  return <AuthForm mode="register" configured={!!getSupabaseConfig()} continueInvitation={params.next === "invitation"} />;
}
export default function RegisterPage(props: { searchParams: Promise<{ next?: string }> }) {
  return <AuthShell><Suspense fallback={<p role="status">Loading registration…</p>}><RegistrationForm {...props} /></Suspense></AuthShell>;
}
