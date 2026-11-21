import { invitationDestination } from "./invitation-flow.ts";
import { logAuthFailure, loginErrorMessage, registrationErrorState } from "./auth-errors.ts";

export type AuthState = { error?: string; message?: string };
type ProviderResult = { data: { session: unknown } | null; error: unknown };
type PasswordClient = { auth: {
  signInWithPassword(input: { email: string; password: string }): Promise<ProviderResult>;
  signUp(input: { email: string; password: string; options: { data: { full_name: string }; emailRedirectTo: string } }): Promise<ProviderResult>;
} };
export const authUnavailable = { error: "Authentication is unavailable. Please try again later." };
export const confirmationNotice = "If registration can proceed and email confirmation is required, check your inbox and spam folder. Open the link in the same browser. If nothing arrives, try signing in if you already have an account or contact support.";

// A confirmation link must use the configured frontend origin, never arbitrary form input.
export function authSiteOrigin(siteUrl: string | undefined, production: boolean) {
  const url = new URL(siteUrl || (production ? "" : "http://localhost:3000"));
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash
    || (url.protocol !== "https:" && !(url.protocol === "http:" && local && !production))) {
    throw new Error("Invalid authentication site configuration.");
  }
  return url.origin;
}

export async function passwordAuthentication(mode: "login" | "register", form: FormData, deps: {
  configured: boolean; siteUrl?: string; production: boolean;
  createClient: () => Promise<PasswordClient>;
}): Promise<AuthState & { destination?: string }> {
  if (!deps.configured) return authUnavailable;
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const fullName = String(form.get("fullName") ?? "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { error: "Enter a valid email address." };
  if (!password || password.length > 128) return { error: "Enter a password of up to 128 characters." };
  if (mode === "register") {
    if (fullName.length < 2 || fullName.length > 150) return { error: "Full name must be between 2 and 150 characters." };
    if (password.length < 8) return { error: "Use at least 8 characters for your password." };
    if (password !== form.get("confirmation")) return { error: "Passwords do not match." };
  }
  try {
    // Validate before signup: never create an account with an unusable redirect.
    const callback = mode === "register"
      ? new URL(form.get("next") === "invitation" ? "/auth/callback?next=invitation" : "/auth/callback", authSiteOrigin(deps.siteUrl, deps.production)).toString()
      : undefined;
    const client = await deps.createClient();
    const { data, error } = mode === "register"
      ? await client.auth.signUp({ email, password, options: { data: { full_name: fullName }, emailRedirectTo: callback! } })
      : await client.auth.signInWithPassword({ email, password });
    if (error) {
      logAuthFailure(mode, error);
      return mode === "register" ? registrationErrorState(error, confirmationNotice) : { error: loginErrorMessage(error) };
    }
    if (!data) return authUnavailable;
    if (!data.session) return mode === "register" ? { message: confirmationNotice } : authUnavailable;
    return { destination: invitationDestination(form.get("next")) };
  } catch {
    logAuthFailure(mode, undefined);
    return authUnavailable;
  }
}

type ConfirmationClient = { auth: {
  exchangeCodeForSession(code: string): Promise<{ data: { session: { user: { id: string } } | null } | null; error: unknown }>;
  getUser(): Promise<{ data: { user: { id: string } | null }; error: unknown }>;
} };
export async function confirmationDestination(url: URL, createClient: () => Promise<ConfirmationClient>) {
  const next = url.searchParams.get("next");
  const failed = next === "invitation" ? "/login?confirmation=failed&next=invitation" : "/login?confirmation=failed";
  const codes = url.searchParams.getAll("code");
  if (codes.length !== 1 || !codes[0] || codes[0].length > 2048
    || ["error", "error_code", "error_description"].some(key => url.searchParams.has(key))) return failed;
  try {
    const client = await createClient();
    const { data, error } = await client.auth.exchangeCodeForSession(codes[0]);
    if (error || !data?.session?.user?.id) return failed;
    const verified = await client.auth.getUser();
    if (verified.error || verified.data.user?.id !== data.session.user.id) return failed;
    return invitationDestination(next);
  } catch { return failed; }
}
