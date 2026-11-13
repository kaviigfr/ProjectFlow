/** Static/PPR-compatible baseline. Inline Next/RSC and pre-paint theme scripts need unsafe-inline.
 * This is origin hardening, not a strict nonce/hash XSS policy; see the security report. */
type Options = { production: boolean; supabaseUrl?: string; apiUrl?: string; siteUrl?: string };
function origin(value: string | undefined, production: boolean, serverProxy = false): string | null {
  if (!value) return null;
  try {
    if (/[\x00-\x20\x7f]/.test(value)) throw new Error();
    const url = new URL(value);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || url.search || url.hash || !["http:", "https:"].includes(url.protocol)
      || !/^[a-z0-9.:[\]-]+$/i.test(url.hostname)) throw new Error();
    if (production && url.protocol !== "https:" && !loopback) {
      // Backend proxies may use internal HTTP; CSP governs browsers, not server fetch.
      if (serverProxy) return null;
      throw new Error();
    }
    return url.origin;
  } catch { throw new Error("Invalid public connection origin for security policy."); }
}
export function securityHeaders(options: Options) {
  const origins = [origin(options.supabaseUrl, options.production), origin(options.apiUrl, options.production, true)].filter((v): v is string => v !== null);
  const site = options.production ? null : origin(options.siteUrl, false);
  const hmr = site ? [site.replace(/^http/, "ws")] : [];
  const connect = ["'self'", ...new Set(origins), ...(options.production ? [] : [...hmr, "ws://localhost:*", "ws://127.0.0.1:*", "ws://[::1]:*"])];
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${options.production ? "" : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    `connect-src ${connect.join(" ")}`,
    "img-src 'self' data: blob:", "font-src 'self'", "object-src 'none'",
    "base-uri 'none'", "form-action 'self'", "frame-src 'none'", "frame-ancestors 'none'",
    ...(options.production ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
  return [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "no-referrer" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  ];
}
