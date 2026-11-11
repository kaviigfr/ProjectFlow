import { NextResponse, type NextRequest } from "next/server";
import { invitationDestination } from "@/lib/invitation-flow";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    try {
      const supabase = await createSupabaseServerClient({ writable: true });
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) {
        const response = NextResponse.redirect(new URL(invitationDestination(request.nextUrl.searchParams.get("next")), request.url));
        response.headers.set("Cache-Control", "private, no-store");
        response.headers.set("Referrer-Policy", "no-referrer");
        return response;
      }
    } catch { /* Present a safe message below. */ }
  }
  const response = NextResponse.redirect(new URL((request.nextUrl.searchParams.get("next") === "invitation" ? "/login?confirmation=failed&next=invitation" : "/login?confirmation=failed"), request.url));
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
