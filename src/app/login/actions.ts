"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { claimGuestRecords } from "@/lib/claim";
import { accountHomePath, type RoleOnly } from "@/lib/auth";

export interface AuthState {
  error?: string;
  /** What was typed, so a failed sign-in doesn't make them type it again. */
  email?: string;
}

/** Success flag for the flows that stay on the page (no redirect) after acting. */
export interface AuthResult extends AuthState {
  done?: boolean;
}

/** Best-effort origin for building absolute auth redirect links (email links). */
async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "http";
  return host ? `${proto}://${host}` : "";
}

/** The path we send a user to when they didn't ask for anywhere in particular. */
const DEFAULT_NEXT = "/account";

function safeNext(next: FormDataEntryValue | null): string {
  const n = typeof next === "string" ? next : "";
  // Only allow same-site relative paths. Reject protocol-relative ("//host") and
  // any backslash, which browsers normalise to "/" ("/\evil.com" -> "//evil.com").
  return n.startsWith("/") && !n.startsWith("//") && !n.includes("\\") ? n : DEFAULT_NEXT;
}

/**
 * Resolve where to land after authenticating. A `next` the user actually asked
 * for always wins (they clicked a link to get here); only the default is
 * re-pointed, so staff land in the admin instead of a portal they don't have.
 *
 * The role is read against the id we just authenticated rather than through
 * getProfile(), so it does not depend on the fresh session cookie being
 * readable again within this same request. Any failure falls back to the
 * customer default, and the /account layout still redirects staff on arrival.
 */
async function landingPath(next: string, userId: string): Promise<string> {
  if (next !== DEFAULT_NEXT) return next;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("profiles").select("role").eq("id", userId).single();
  return accountHomePath(data as RoleOnly | null);
}

export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(formData.get("next"));

  if (!email || !password) return { error: "Enter your email and password.", email };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message, email };

  // Attach any guest orders/designs left under this now-verified email.
  if (data.user?.email) await claimGuestRecords(data.user.id, data.user.email);

  redirect(data.user ? await landingPath(next, data.user.id) : next);
}

export async function signUpAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = safeNext(formData.get("next"));

  if (!name) return { error: "Tell us your name." };
  if (!email || !password) return { error: "Enter an email and password." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name, phone } },
  });
  if (error) return { error: error.message };

  // Attach any guest orders/designs left under this email, but only once the
  // email is confirmed (auto-confirm sets it immediately; with confirmation
  // required, /auth/confirm runs the claim instead). Claiming an unconfirmed
  // email would let anyone hijack a stranger's guest records by signing up
  // with their address.
  if (data.user?.email && data.user.email_confirmed_at) {
    await claimGuestRecords(data.user.id, data.user.email);
  }

  redirect(next);
}

/**
 * Sends a password-reset email. The link lands on /auth/confirm (which
 * establishes a short-lived recovery session) and forwards to /reset-password.
 * Always reports success even when the email is unknown, so the form never
 * reveals which addresses have accounts.
 *
 * NOTE: delivery depends on Supabase Auth SMTP being wired (see CLAUDE.md
 * pre-launch list) and this origin's /auth/confirm being in the project's
 * allowed redirect URLs. Neither is verifiable in local dev.
 */
export async function requestPasswordResetAction(
  _prev: AuthResult,
  formData: FormData,
): Promise<AuthResult> {
  const email = String(formData.get("email") ?? "").trim();
  if (!email) return { error: "Enter your email." };

  const origin = await requestOrigin();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: origin ? `${origin}/auth/confirm?next=/reset-password` : undefined,
  });
  // Surface only genuine failures (rate limits, config); never "no such user".
  if (error && error.status && error.status >= 500) return { error: error.message };

  return { done: true };
}

/**
 * Sets a new password for the user in the current (recovery) session. The
 * caller must already hold a session from the /auth/confirm recovery link;
 * /reset-password guards for that before rendering the form.
 */
export async function updatePasswordAction(
  _prev: AuthResult,
  formData: FormData,
): Promise<AuthResult> {
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) return { error: "Password must be at least 8 characters." };

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Your reset link has expired. Request a new one." };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };

  redirect("/account");
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/");
}
