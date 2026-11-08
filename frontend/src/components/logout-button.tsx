"use client";
import { useActionState } from "react";
import { logout, type AuthState } from "@/app/auth/actions";

export function LogoutButton() {
  const [state, action, pending] = useActionState(logout, {} as AuthState);
  return <form action={action} className="text-right"><button className="secondary-button" disabled={pending}>{pending ? "Signing out…" : "Sign out"}</button>{state.error && <p role="alert" className="mt-2 max-w-xs text-sm text-red-700">{state.error}</p>}</form>;
}
