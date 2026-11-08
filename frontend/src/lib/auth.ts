import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createSupabaseServerClient } from "./supabase/server";
import { getSupabaseConfig } from "./supabase/config";

export async function verifiedSession() {
  // Authentication must run per request, even when build-time configuration is absent.
  await connection();
  if (!getSupabaseConfig()) return null;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    // getSession is used only for the token after getUser has verified identity.
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError || !sessionData.session || sessionData.session.user.id !== data.user.id) return null;
    return { user: data.user, accessToken: sessionData.session.access_token };
  } catch {
    return null;
  }
}

export async function requireUser() {
  const session = await verifiedSession();
  if (!session) redirect("/login");
  return session.user;
}
