import "server-only";
import nextConfig from "../../next.config";
import { recoveryPrivacyConfigured } from "./password-recovery-next-config";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "./supabase/server";
import { RECOVERY_COOKIE, recoveryConfig, recoveryCookieOptions, type RecoveryDeps } from "./password-recovery";

export function passwordRecoveryDeps(): RecoveryDeps {
  const config = recoveryConfig(process.env);
  return {
    config: { ...config, enabled: config.enabled && recoveryPrivacyConfigured(nextConfig) }, now: () => Math.floor(Date.now() / 1000),
    auth: async () => (await createSupabaseServerClient({ writable: true })).auth,
    cookie: async () => (await cookies()).get(RECOVERY_COOKIE)?.value,
    setCookie: async (value, maxAge) => { (await cookies()).set(RECOVERY_COOKIE, value, { ...recoveryCookieOptions(config), maxAge }); },
  };
}
