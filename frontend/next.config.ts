import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers.ts";

import { withRecoveryPrivacy } from "./src/lib/password-recovery-next-config.ts";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders({
      production: process.env.NODE_ENV === "production",
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
      apiUrl: process.env.NEXT_PUBLIC_API_URL,
      siteUrl: process.env.NEXT_PUBLIC_SITE_URL,
    }) }];
  },
};

export default withRecoveryPrivacy(nextConfig);
