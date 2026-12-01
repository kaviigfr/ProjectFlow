"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

import { logAuthFailure } from "@/lib/auth-errors";
import { passwordAuthentication, type AuthState } from "@/lib/auth-flow";

export type { AuthState } from "@/lib/auth-flow";
const unavailable = { error: "Authentication is unavailable. Please try again later." };

export async function authenticate(mode: "login" | "register", _state: AuthState, form: FormData): Promise<AuthState> {
  const result = await passwordAuthentication(mode, form, {
    configured: !!getSupabaseConfig(),
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
    production: process.env.NODE_ENV === "production",
    createClient: () => createSupabaseServerClient({ writable: true }),
  });
  if (!result.destination) return result;
  revalidatePath("/", "layout");
  redirect(result.destination);
}

export async function logout(): Promise<AuthState> {
  try {
    const supabase = await createSupabaseServerClient({ writable: true });
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) {
      logAuthFailure("logout", error);
      return { error: "Could not sign out. Please try again." };
    }
  } catch (error) {
    logAuthFailure("logout", error);
    return unavailable;
  }
  revalidatePath("/", "layout");
  redirect("/login");
}
