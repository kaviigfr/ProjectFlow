import { NextResponse, type NextRequest } from "next/server";
import { authSiteOrigin, confirmationDestination } from "@/lib/auth-flow";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  let origin: string;
  try { origin = authSiteOrigin(process.env.NEXT_PUBLIC_SITE_URL, process.env.NODE_ENV === "production"); }
  catch { return NextResponse.json({ error: "Authentication is unavailable. Please try again later." }, { status: 503, headers }); }
  // Do not exchange codes delivered to an unexpected frontend origin.
  const path = request.nextUrl.origin === origin
    ? await confirmationDestination(request.nextUrl, () => createSupabaseServerClient({ writable: true }))
    : "/login?confirmation=failed";
  return NextResponse.redirect(new URL(path, origin), { headers });
}
