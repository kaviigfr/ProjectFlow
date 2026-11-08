import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { logAuthFailure } from "../auth-errors";
import { getSupabaseConfig } from "./config";

export async function createSupabaseServerClient({ writable = false }: { writable?: boolean } = {}) {
  const config = getSupabaseConfig();
  if (!config) throw new Error("Supabase environment is not configured.");
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
    },
    cookies: {
      getAll: () => store.getAll(),
      setAll(values) {
        try {
          values.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch (error) {
          if (writable) {
            logAuthFailure("cookie_write", error);
            throw error;
          }
          // Server Components cannot write cookies; proxy refreshes them before rendering.
        }
      },
    },
  });
}
