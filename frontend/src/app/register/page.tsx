import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const metadata = { title: "Create account | ProjectFlow" };
export default function RegisterPage() {
  return <AuthShell><AuthForm mode="register" configured={!!getSupabaseConfig()} /></AuthShell>;
}
