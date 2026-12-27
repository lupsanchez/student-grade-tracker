import { isSupabaseConfigured } from "@/lib/auth/config";

export type LiveDemoRole = "admin" | "teacher";

/** Default Live Demo School accounts in Supabase (overridable via env). */
export const DEFAULT_DEMO_ADMIN_EMAIL = "demo@studentreportcards.com";
export const DEFAULT_DEMO_TEACHER_EMAIL = "teacher@demo.academy";

/** Local file-store accounts used when Supabase is not configured. */
export const LOCAL_DEMO_ADMIN_EMAIL = "elena.voss@northside.edu";
export const LOCAL_DEMO_TEACHER_EMAIL = "priya.shah@maple.northside.edu";
export const LOCAL_DEMO_PASSWORD = "demo";

export function getLiveDemoAdminEmail() {
  if (!isSupabaseConfigured()) return LOCAL_DEMO_ADMIN_EMAIL;
  return (
    process.env.DEMO_ADMIN_EMAIL?.trim().toLowerCase() ||
    DEFAULT_DEMO_ADMIN_EMAIL
  );
}

export function getLiveDemoTeacherEmail() {
  if (!isSupabaseConfigured()) return LOCAL_DEMO_TEACHER_EMAIL;
  return (
    process.env.DEMO_TEACHER_EMAIL?.trim().toLowerCase() ||
    DEFAULT_DEMO_TEACHER_EMAIL
  );
}

export function getLiveDemoEmail(role: LiveDemoRole) {
  return role === "admin"
    ? getLiveDemoAdminEmail()
    : getLiveDemoTeacherEmail();
}

export function isLiveDemoAdminAvailable() {
  // Local file-store mode: always offer one-click into seeded admin/teacher.
  if (!isSupabaseConfigured()) return true;
  // Supabase mode: only expose the button when the server password is configured.
  return Boolean(process.env.DEMO_ADMIN_PASSWORD);
}

export function isLiveDemoTeacherAvailable() {
  if (!isSupabaseConfigured()) return true;
  return Boolean(process.env.DEMO_TEACHER_PASSWORD);
}

export function getLiveDemoAvailability() {
  const admin = isLiveDemoAdminAvailable();
  const teacher = isLiveDemoTeacherAvailable();
  return { admin, teacher, any: admin || teacher };
}

export function resolveLiveDemoRole(email: string): LiveDemoRole | null {
  const normalized = email.trim().toLowerCase();
  if (normalized === getLiveDemoAdminEmail()) return "admin";
  if (normalized === getLiveDemoTeacherEmail()) return "teacher";
  return null;
}

export function liveDemoRoleLabel(role: LiveDemoRole) {
  return role === "admin" ? "School Admin" : "Teacher";
}
