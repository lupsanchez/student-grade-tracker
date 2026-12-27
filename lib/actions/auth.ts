"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  isSupabaseConfigured,
  SESSION_COOKIE,
  assertDemoModeAllowed,
} from "@/lib/auth/config";
import {
  getLiveDemoAdminEmail,
  getLiveDemoTeacherEmail,
  LOCAL_DEMO_PASSWORD,
  type LiveDemoRole,
} from "@/lib/auth/live-demo";
import { homePath } from "@/lib/auth/session";
import { loadState } from "@/lib/data/store";
import { createServerSupabase } from "@/lib/supabase/server";
import type { SessionUser } from "@/lib/types";

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 14,
  };
}

function redirectHome(user: SessionUser): never {
  redirect(homePath(user));
}

async function signInLocalDemo(email: string, password: string): Promise<never> {
  assertDemoModeAllowed();
  const state = loadState();
  const profile = state.profiles.find(
    (p) => p.email.toLowerCase() === email && p.password === password,
  );
  if (!profile) redirect("/login?error=invalid");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, profile.id, cookieOptions());
  redirectHome({
    id: profile.id,
    email: profile.email,
    fullName: profile.fullName,
    isSystemAdmin: profile.isSystemAdmin,
    memberships: state.memberships
      .filter((m) => m.profileId === profile.id)
      .map((m) => ({ siteId: m.siteId, role: m.role })),
  });
}

async function signInSupabase(email: string, password: string): Promise<never> {
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/login?error=invalid");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?error=invalid");
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, email, full_name, is_system_admin")
    .eq("id", user.id)
    .maybeSingle();
  const { data: memberships } = await supabase
    .from("site_memberships")
    .select("site_id, role")
    .eq("profile_id", user.id);
  redirectHome({
    id: user.id,
    email: profile?.email ?? email,
    fullName: profile?.full_name ?? email,
    isSystemAdmin: Boolean(profile?.is_system_admin),
    memberships: (memberships ?? []).map((m) => ({
      siteId: m.site_id as string,
      role: m.role as "site_admin" | "teacher",
    })),
  });
}

export async function loginAction(formData: FormData) {
  const email = String(formData.get("email") ?? "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) {
    redirect("/login?error=missing");
  }

  if (isSupabaseConfigured()) {
    await signInSupabase(email, password);
  }

  await signInLocalDemo(email, password);
}

/**
 * One-click Live Demo School login. Passwords come only from server env
 * (or the local seeded demo password). Never expose credentials to the client.
 */
export async function demoLoginAction(formData: FormData) {
  const role = String(formData.get("role") ?? "") as LiveDemoRole;
  if (role !== "admin" && role !== "teacher") {
    redirect("/login?error=invalid");
  }

  if (isSupabaseConfigured()) {
    const email =
      role === "admin" ? getLiveDemoAdminEmail() : getLiveDemoTeacherEmail();
    const password =
      role === "admin"
        ? process.env.DEMO_ADMIN_PASSWORD
        : process.env.DEMO_TEACHER_PASSWORD;
    if (!password) {
      redirect("/login?error=invalid");
    }
    await signInSupabase(email, password);
  }

  const email =
    role === "admin" ? getLiveDemoAdminEmail() : getLiveDemoTeacherEmail();
  await signInLocalDemo(email, LOCAL_DEMO_PASSWORD);
}

export async function logoutAction() {
  if (isSupabaseConfigured()) {
    const supabase = await createServerSupabase();
    await supabase.auth.signOut();
  }
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  redirect("/login");
}
