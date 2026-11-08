import { Suspense } from "react";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const metadata = { title: "Sign in | ProjectFlow" };

async function LoginForm({ searchParams }: { searchParams: Promise<{ confirmation?: string }> }) {
  const params = await searchParams;
  return <AuthForm mode="login" configured={!!getSupabaseConfig()} confirmationFailed={params.confirmation === "failed"} />;
}
export default function LoginPage(props: { searchParams: Promise<{ confirmation?: string }> }) {
  return <AuthShell><Suspense fallback={<p role="status">Loading sign in…</p>}><LoginForm {...props} /></Suspense></AuthShell>;
}
