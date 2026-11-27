import type { NextConfig } from "next";

/** Suppress recovery callback query strings in Next development request logs. */
export function withRecoveryPrivacy(config: NextConfig): NextConfig {
  if (config.logging === false || config.logging?.incomingRequests === false) return config;
  const incoming = config.logging?.incomingRequests;
  const ignore = typeof incoming === "object" ? incoming.ignore ?? [] : [];
  return {
    ...config,
    logging: {
      ...config.logging,
      incomingRequests: {
        ignore: [...ignore, /^\/auth\/recovery\/callback(?:[/?]|$)/],
      },
    },
  };
}

/** Fail closed if Next has not installed callback log protection. */
export function recoveryPrivacyConfigured(config: NextConfig): boolean {
  if (config.logging === false || config.logging?.incomingRequests === false) return true;
  const incoming = config.logging?.incomingRequests;
  const patterns = typeof incoming === "object" ? incoming.ignore ?? [] : [];
  return patterns.some(pattern => pattern.test("/auth/recovery/callback")
    && pattern.test("/auth/recovery/callback?code=synthetic-check"));
}
