import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { Brand } from "@/components/auth-shell";
import { LogoutButton } from "@/components/logout-button";
import { ApiIdentity } from "@/components/api-identity";
import { CreateOrganizationButton } from "@/components/create-organization-button";
import { CreateProfileButton } from "@/components/create-profile-button";

export const metadata = { title: "Dashboard | ProjectFlow" };

async function ProtectedDashboard() {
  const user = await requireUser();
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white"><div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-5"><Brand /><LogoutButton /></div></header>
      <main className="mx-auto max-w-6xl px-6 py-12 sm:py-16">
        <p className="eyebrow">YOUR WORKSPACE</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">You’re in. Let’s make progress.</h1>
        <p className="mt-4 break-words text-slate-600">Signed in as <span className="font-medium text-slate-900">{user.email}</span></p>
        <div className="mt-10 grid items-start gap-6 md:grid-cols-2"><ApiIdentity /><CreateProfileButton /><CreateOrganizationButton /><section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8"><h2 className="text-lg font-semibold">A home for your next steps</h2><p className="mt-3 leading-relaxed text-slate-600">Your account is ready. Project and team features will appear here as your workspace grows.</p><p className="mt-6 border-t border-slate-100 pt-5 text-sm leading-relaxed text-slate-500">You can now create an organization. Its creator receives OWNER membership, and organization access is restricted to members.</p></section></div>
      </main>
    </div>
  );
}
export default function DashboardPage() {
  return <Suspense fallback={<main className="grid min-h-screen place-items-center bg-slate-50"><p role="status" className="text-slate-600">Opening your workspace…</p></main>}><ProtectedDashboard /></Suspense>;
}
