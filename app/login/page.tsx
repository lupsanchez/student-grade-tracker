import { isSupabaseConfigured } from "@/lib/auth/config";
import { getLiveDemoAvailability } from "@/lib/auth/live-demo";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const demo = !isSupabaseConfigured();
  const liveDemo = getLiveDemoAvailability();

  return (
    <div className="flex min-h-full flex-col lg:flex-row">
      <div className="relative flex flex-1 flex-col justify-between bg-sidebar px-8 py-10 text-sidebar-foreground lg:max-w-lg lg:px-12">
        <div>
          <p className="text-sm tracking-wide text-sidebar-foreground/60 uppercase">
            Student Report Cards
          </p>
          <h1 className="font-heading mt-4 text-4xl leading-tight">
            Gradebooks that start from the report card.
          </h1>
          <p className="mt-4 max-w-sm text-sm text-sidebar-foreground/70">
            Schools set the year, the scale, and what is graded. Staff enroll
            students, teachers mark the grid, and families get a card in English
            or Spanish.
          </p>
        </div>
        <p className="text-xs text-sidebar-foreground/45">
          K–12 report cards · Live Demo School sandbox available
        </p>
      </div>
      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <h2 className="font-heading text-2xl">Sign in</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {demo
              ? "Demo mode is on. Use one-click Live Demo below, or pick a seeded account. Password is demo."
              : "Use the email and password for your Student Report Cards account, or try the Live Demo School sandbox."}
          </p>
          <LoginForm demo={demo} liveDemo={liveDemo} error={error} />
        </div>
      </div>
    </div>
  );
}
