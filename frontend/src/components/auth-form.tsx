"use client";

import { useActionState } from "react";
import Link from "next/link";
import { authenticate, type AuthState } from "@/app/auth/actions";

export function AuthForm({ mode, configured, confirmationFailed = false, continueInvitation = false, recoveryAvailable = false, passwordUpdated = false }: {
  mode: "login" | "register"; configured: boolean; confirmationFailed?: boolean; continueInvitation?: boolean; recoveryAvailable?: boolean; passwordUpdated?: boolean;
}) {
  const [state, action, pending] = useActionState(authenticate.bind(null, mode), {} as AuthState);
  const register = mode === "register";
  return (
    <>
      <p className="eyebrow">{register ? "START SOMETHING GREAT" : "YOUR WORK, TOGETHER"}</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight auth-heading">{register ? "Create your account" : "Welcome back"}</h1>
      <p className="mb-8 mt-3 leading-relaxed auth-muted">{register ? "A fresh start for your next big idea." : "Sign in to your ProjectFlow workspace."}</p>
      {!configured && <p role="alert" className="notice mb-5">Authentication is not configured yet. Set the frontend environment variables to continue.</p>}
      {confirmationFailed && <p role="alert" className="notice mb-5">This confirmation link could not start a session. It may have expired or been opened in another browser. Try signing in if your email is confirmed.</p>}
      {passwordUpdated && !register && <p role="status" className="auth-success mb-5">Password updated. Sign in with your new password.</p>}
      <form action={action} className="space-y-5" aria-busy={pending}>
        <input type="hidden" name="next" value={continueInvitation ? "invitation" : ""} />
        <fieldset disabled={pending || !configured} className="space-y-5 disabled:opacity-70">
          <legend className="sr-only">{register ? "Account details" : "Sign in details"}</legend>
          {register && <div><label htmlFor="fullName">Full name</label><input id="fullName" name="fullName" autoComplete="name" placeholder="Your full name" required minLength={2} maxLength={150} /></div>}
          <div><label htmlFor="email">Email address</label><input id="email" name="email" type="email" autoComplete="email" placeholder="you@example.com" required maxLength={254} /></div>
          <div><label htmlFor="password">Password</label><input id="password" name="password" type="password" autoComplete={register ? "new-password" : "current-password"} required minLength={register ? 8 : 1} maxLength={128} aria-describedby={register ? "password-help" : undefined} />{register && <p id="password-help" className="mt-2 text-xs auth-muted">Use at least 8 characters. Your account may require a stronger password.</p>}</div>
          {register && <div><label htmlFor="confirmation">Confirm password</label><input id="confirmation" name="confirmation" type="password" autoComplete="new-password" required minLength={8} maxLength={128} /></div>}
          <button className="primary-button w-full" type="submit">{pending ? (register ? "Creating account…" : "Signing in…") : (register ? "Create account" : "Sign in")}<span aria-hidden="true">→</span></button>
        </fieldset>
        <div aria-live="polite" aria-atomic="true">
          {state.error && <p role="alert" className="notice">{state.error}</p>}
          {state.message && <p role="status" className="rounded-xl border auth-success p-4 text-sm leading-relaxed">{state.message}</p>}
        </div>
      </form>
      {!register && recoveryAvailable && <p className="mt-5 text-sm auth-muted"><Link className="text-link" href="/forgot-password">Forgot password?</Link></p>}
      {register && <p className="mt-5 text-sm leading-relaxed auth-muted">If asked to confirm your email, open the link in the same browser used to register. Check your spam folder if needed.</p>}
      <p className="mt-8 text-center text-sm auth-muted">{register ? "Already have an account?" : "New to ProjectFlow?"} <Link className="text-link" href={`${register ? "/login" : "/register"}${continueInvitation ? "?next=invitation" : ""}`}>{register ? "Sign in" : "Create an account"}</Link></p>
    </>
  );
}
