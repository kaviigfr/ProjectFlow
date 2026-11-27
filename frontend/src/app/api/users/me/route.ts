import { NextResponse } from "next/server";
import { verifiedSession } from "@/lib/auth";
import { provisionProfile, updateProfile } from "@/lib/profile-provisioning";

const headers = { "Cache-Control": "private, no-store" };

export async function GET() {
  const session = await verifiedSession();
  if (!session) return NextResponse.json({ error: "Your session has expired. Please sign in again." }, { status: 401, headers });
  try {
    const base = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
    const response = await fetch(`${base.replace(/\/$/, "")}/api/v1/users/me`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 401) return NextResponse.json({ error: "The API could not verify your session. Sign in again; if this continues, contact support." }, { status: 401, headers });
    if (!response.ok) return NextResponse.json({ error: "The API is temporarily unavailable. Please try again." }, { status: 502, headers });
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || !("id" in data) || typeof data.id !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.id)
      || data.id !== session.user.id) {
      return NextResponse.json({ error: "The API returned an unexpected response." }, { status: 502, headers });
    }
    return NextResponse.json({ id: data.id }, { headers });
  } catch {
    return NextResponse.json({ error: "Could not reach the API. Please try again shortly." }, { status: 502, headers });
  }
}

function profileDependencies() {
  return {
    verifiedSession,
    fetch,
    siteUrl: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
    apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080",
  };
}

export async function POST(request: Request) {
  return provisionProfile(request, profileDependencies());
}

export async function PATCH(request: Request) {
  return updateProfile(request, profileDependencies());
}
