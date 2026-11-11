"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";

import { invitationDestination } from "@/lib/invitation-flow";
import { logAuthFailure, loginErrorMessage } from "@/lib/auth-errors";

export type AuthState = { error?: string; message?: string };
const unavailable = { error: "Authentication is unavailable. Please try again later." };

export async function authenticate(mode: "login" | "register", _state: AuthState, form: FormData): Promise<AuthState> {
  if (!getSupabaseConfig()) {
    logAuthFailure(mode, undefined);
    return unavailable;
  }
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const fullName = String(form.get("fullName") ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return { error: "Enter a valid email address." };
  }
  if (!password || password.length > 128) return { error: "Enter a password of up to 128 characters." };
  if (mode === "register") {
    if (fullName.length < 2 || fullName.length > 150) return { error: "Full name must be between 2 and 150 characters." };
    if (password.length < 8) return { error: "Use at least 8 characters for your password." };
    if (password !== form.get("confirmation")) return { error: "Passwords do not match." };
  }
  try {
    const supabase = await createSupabaseServerClient({ writable: true });
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        logAuthFailure("login", error);
        return { error: loginErrorMessage(error) };
      }
    } else {
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
      const { data, error } = await supabase.auth.signUp({
        email, password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: new URL(form.get("next") === "invitation" ? "/auth/callback?next=invitation" : "/auth/callback", siteUrl).toString(),
        },
      });
      if (error) {
        logAuthFailure("register", error);
        if (error.status === 429) return { error: "Too many attempts. Please wait a few minutes and try again." };
        if (error.code === "weak_password") return { error: "Choose a stronger password that meets the account password policy." };
        return { error: "Unable to create an account. Try again, or sign in if you already have one." };
      }
      if (!data.session) return { message: "Check your inbox for a confirmation email. Follow the link, then sign in. If you already have an account, you can sign in instead." };
    }
  } catch (error) {
    logAuthFailure(mode, error);
    return unavailable;
  }
  revalidatePath("/", "layout");
  redirect(invitationDestination(form.get("next")));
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
