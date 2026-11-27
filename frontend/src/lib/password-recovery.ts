import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const RECOVERY_ORIGIN = "http://localhost:53000";
export const RECOVERY_CALLBACK_PATH = "/auth/recovery/callback";
export const RECOVERY_COOKIE = "pf-local-password-recovery";
export const RECOVERY_TTL = 600;
export const recoveryHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
export type RecoveryConfig = { enabled: boolean; secret: string; origin: string };
export function recoveryConfig(env: Record<string, string | undefined>): RecoveryConfig {
  const localOrigin = env.LOCAL_PASSWORD_RECOVERY_SITE_URL ?? RECOVERY_ORIGIN;
  const isolated = env.NODE_ENV === "development" && loopbackOrigin(localOrigin)
    && env.NEXT_PUBLIC_SITE_URL === localOrigin
    && (env.LOCAL_PASSWORD_RECOVERY_SITE_URL
      ? loopbackOrigin(env.NEXT_PUBLIC_SUPABASE_URL) && loopbackOrigin(env.NEXT_PUBLIC_API_URL)
      : env.NEXT_PUBLIC_SUPABASE_URL === "http://localhost:58000" && env.NEXT_PUBLIC_API_URL === "http://127.0.0.1:58080");
  const origin = isolated ? localOrigin : httpsOrigin(env.NEXT_PUBLIC_SITE_URL);
  const hosted = env.NODE_ENV === "production" && !!origin && !!httpsOrigin(env.NEXT_PUBLIC_SUPABASE_URL);
  const enabledFlag = hosted ? env.PASSWORD_RECOVERY_ENABLED : env.LOCAL_PASSWORD_RECOVERY_ENABLED;
  const secret = (hosted ? env.PASSWORD_RECOVERY_SECRET : env.LOCAL_PASSWORD_RECOVERY_SECRET) ?? "";
  return { enabled: (isolated || hosted) && enabledFlag === "true" && /^[a-f0-9]{64}$/.test(secret), secret, origin };
}

function loopbackOrigin(value: string | undefined): boolean {
  try {
    const url = new URL(value ?? "");
    return value === url.origin && url.protocol === "http:" && !!url.port
      && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch { return false; }
}

function httpsOrigin(value: string | undefined): string {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && (value === url.origin || value === url.origin + "/") ? url.origin : "";
  } catch { return ""; }
}

export function recoveryCookieOptions(config: RecoveryConfig) {
  return { httpOnly: true, sameSite: "lax" as const, secure: config.origin.startsWith("https:"), path: "/", maxAge: RECOVERY_TTL };
}
type Ticket = { version: 1; kind: "request" | "grant"; nonce: string; expires: number; user?: string; session?: string };
export function sealRecovery(ticket: Ticket, secret: string): string {
  const payload = Buffer.from(JSON.stringify(ticket)).toString("base64url");
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
}
export function openRecovery(value: string | undefined, config: RecoveryConfig, now: number): Ticket | null {
  if (!config.enabled || !value || value.length > 1500) return null;
  try {
    const [payload, mac, extra] = value.split(".");
    if (!payload || !mac || extra !== undefined || !/^[A-Za-z0-9_-]+$/.test(mac)) return null;
    const actual = Buffer.from(mac, "base64url"), expected = createHmac("sha256", config.secret).update(payload).digest();
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const ticket = JSON.parse(Buffer.from(payload, "base64url").toString()) as Ticket;
    if (ticket.version !== 1 || !["request", "grant"].includes(ticket.kind) || !/^[a-f0-9]{64}$/.test(ticket.nonce)
      || !Number.isSafeInteger(ticket.expires) || ticket.expires <= now || ticket.expires > now + RECOVERY_TTL) return null;
    return ticket;
  } catch { return null; }
}
type User = { id: string; email_confirmed_at?: string };
type Session = { access_token: string; user: User; expires_at?: number };
type Result<T> = { data: T; error: unknown };
export type RecoveryAuth = {
  resetPasswordForEmail(email: string, options: { redirectTo: string }): Promise<{ error: unknown }>;
  exchangeCodeForSession(code: string, options?: { flowId: string }): Promise<Result<{ session: Session | null; redirectType?: string | null }>>;
  getUser(): Promise<Result<{ user: User | null }>>;
  getSession(): Promise<Result<{ session: Session | null }>>;
  updateUser(value: { password: string }): Promise<Result<{ user: User | null }>>;
  signOut(options: { scope: "local" }): Promise<{ error: unknown }>;
};
export type RecoveryDeps = {
  config: RecoveryConfig; auth: () => Promise<RecoveryAuth>; now: () => number;
  cookie: () => Promise<string | undefined>; setCookie: (value: string, maxAge: number) => Promise<void>;
};
const response = (status: number, error: string) => Response.json({ error }, { status, headers: recoveryHeaders });
const unavailable = () => response(404, "Password recovery is unavailable.");
const invalid = () => response(401, "This recovery session is invalid or expired. Request a new recovery email in this browser.");
function admission(request: Request, deps: RecoveryDeps): Response | null {
  if (!deps.config.enabled || new URL(request.url).origin !== deps.config.origin) return unavailable();
  if (request.method !== "POST") return response(405, "Use POST.");
  if (request.headers.get("origin") !== deps.config.origin || request.headers.get("sec-fetch-site") === "cross-site")
    return response(403, "A same-origin request is required.");
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return response(415, "Use application/json.");
  return null;
}
async function body(request: Request): Promise<Record<string, unknown> | null> {
  // Browser forms are tiny. Reject unexpected fields/types before any Auth operation.
  let raw = "";
  try {
    const reader = request.body?.getReader(); if (!reader) return null;
    const decoder = new TextDecoder(); let bytes = 0;
    while (true) {
      const chunk = await reader.read(); if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 2048) { await reader.cancel(); return null; }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    raw += decoder.decode();
    const data: unknown = JSON.parse(raw); return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null; }
  catch { return null; }
}
export async function requestPasswordRecovery(request: Request, deps: RecoveryDeps): Promise<Response> {
  const denied = admission(request, deps); if (denied) return denied;
  const data = await body(request);
  if (!data || Object.keys(data).join() !== "email" || typeof data.email !== "string" || data.email.length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) return response(400, "Enter a valid email address.");
  try {
    // Replaces any previous request/grant; email and account identity are not stored here.
    await deps.setCookie(sealRecovery({ version: 1, kind: "request", nonce: randomBytes(32).toString("hex"), expires: deps.now() + RECOVERY_TTL }, deps.config.secret), RECOVERY_TTL);
    const auth = await deps.auth();
    await auth.resetPasswordForEmail(data.email.trim(), { redirectTo: deps.config.origin + RECOVERY_CALLBACK_PATH });
  } catch { /* Identical result for unknown users, provider refusal and network failures; never log input/errors. */ }
  return Response.json({ message: "If this address has an account, you will receive a recovery email. Open the newest link in this same browser. Please wait before requesting another email." }, { headers: recoveryHeaders });
}
async function verifiedIdentity(deps: RecoveryDeps) {
  const auth = await deps.auth(); const user = await auth.getUser();
  if (user.error || !user.data.user?.email_confirmed_at) return null;
  const session = await auth.getSession(); const current = session.data.session;
  if (session.error || !current || current.user.id !== user.data.user.id || !current.expires_at || current.expires_at <= deps.now()) return null;
  return { auth, user: user.data.user, session: createHash("sha256").update(current.access_token).digest("hex") };
}
async function authorizedIdentity(deps: RecoveryDeps) {
  try {
    const ticket = openRecovery(await deps.cookie(), deps.config, deps.now());
    if (ticket?.kind !== "grant") return null;
    const identity = await verifiedIdentity(deps);
    return identity && ticket.user === identity.user.id && ticket.session === identity.session ? identity : null;
  } catch { return null; }
}
export async function recoveryAuthorized(deps: RecoveryDeps): Promise<boolean> { return !!await authorizedIdentity(deps); }
export async function recoveryCallback(request: Request, deps: RecoveryDeps): Promise<Response> {
  const redirect = (path: string) => new Response(null, { status: 303, headers: { ...recoveryHeaders, Location: deps.config.origin + path } });
  if (!deps.config.enabled || new URL(request.url).origin !== deps.config.origin) return unavailable();
  try {
    const url = new URL(request.url), ticket = openRecovery(await deps.cookie(), deps.config, deps.now());
    const code = url.searchParams.get("code"), flowId = url.searchParams.get("sb_flow_id");
    const allowed = new Set(["code", "sb_flow_id"]);
    if (request.method !== "GET" || ticket?.kind !== "request" || !code || !/^[A-Za-z0-9_-]{8,256}$/.test(code)
      || [...url.searchParams.keys()].some(key => !allowed.has(key) || url.searchParams.getAll(key).length !== 1)
      || (flowId !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(flowId))) throw new Error("Invalid recovery context");
    const auth = await deps.auth(); const exchanged = await auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
    if (exchanged.error || !exchanged.data.session || exchanged.data.redirectType !== "recovery") throw new Error("Not recovery");
    const identity = await verifiedIdentity({ ...deps, auth: async () => auth });
    if (!identity || identity.user.id !== exchanged.data.session.user.id) throw new Error("Session mismatch");
    await deps.setCookie(sealRecovery({ version: 1, kind: "grant", nonce: ticket.nonce, expires: deps.now() + RECOVERY_TTL, user: identity.user.id, session: identity.session }, deps.config.secret), RECOVERY_TTL);
    return redirect("/set-new-password");
  } catch {
    try { await deps.setCookie("", 0); } catch { /* Fail closed without exposing cookie/provider diagnostics. */ }
    return redirect("/forgot-password?recovery=invalid");
  }
}
export async function updateRecoveredPassword(request: Request, deps: RecoveryDeps): Promise<Response> {
  const denied = admission(request, deps); if (denied) return denied;
  const data = await body(request);
  if (!data || Object.keys(data).sort().join() !== "confirmation,password" || typeof data.password !== "string"
    || typeof data.confirmation !== "string" || data.password.length < 8 || data.password.length > 128 || data.password !== data.confirmation)
    return response(400, "Use matching passwords between 8 and 128 characters. Supabase also enforces its password policy.");
  try {
    const identity = await authorizedIdentity(deps);
    if (!identity) { await deps.setCookie("", 0); return invalid(); }
    const auth = identity.auth; const result = await auth.updateUser({ password: data.password });
    if (result.error || result.data.user?.id !== identity.user.id) return response(400, "The password could not be updated. Check the password policy or request a new recovery email.");
    await deps.setCookie("", 0);
    // Explicit local sign-out; server response never includes any session/token or user details.
    try { await auth.signOut({ scope: "local" }); } catch { /* Password update already succeeded. */ }
    return Response.json({ message: "Password updated. Sign in with your new password.", redirect: "/login?password=updated" }, { headers: recoveryHeaders });
  } catch { return response(503, "The request may have succeeded. Try signing in before requesting another recovery email."); }
}
