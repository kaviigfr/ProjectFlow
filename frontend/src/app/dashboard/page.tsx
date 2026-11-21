import { Suspense } from "react";
import { redirect } from "next/navigation";
import { verifiedSession } from "@/lib/auth";
import { loadDashboard } from "@/lib/dashboard-data";
import { DashboardShell } from "@/components/dashboard-shell";
import { DashboardLoading } from "@/components/dashboard-loading";

export const metadata = { title: "Workspace | ProjectFlow" };

async function ProtectedDashboard({ searchParams }: { searchParams: Promise<{ view?: string; organizationId?: string; projectId?: string; taskId?: string }> }) {
  const session = await verifiedSession();
  if (!session) redirect("/login");
  const [data, query] = await Promise.all([
    loadDashboard(session, process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080"), searchParams,
  ]);
  // An expired/rejected backend token is not an empty workspace.
  const expired = data.profile.status === "unauthorized" || data.organizations.status === "unauthorized";
  const metadataName: unknown = session.user.user_metadata?.full_name;
  return <DashboardShell sessionUserId={session.user.id} data={data} email={session.user.email || "Signed-in account"}
    suggestedName={typeof metadataName === "string" ? metadataName.slice(0, 150) : ""}
    expired={expired} view={query.view || "overview"} initialOrganizationId={query.organizationId} initialProjectId={query.projectId} initialTaskId={query.taskId} />;
}

export default function DashboardPage({ searchParams }: { searchParams: Promise<{ view?: string; organizationId?: string; projectId?: string; taskId?: string }> }) {
  return <Suspense fallback={<DashboardLoading />}><ProtectedDashboard searchParams={searchParams} /></Suspense>;
}
