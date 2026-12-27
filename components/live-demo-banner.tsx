import { demoLoginAction, logoutAction } from "@/lib/actions/auth";
import {
  getLiveDemoAvailability,
  liveDemoRoleLabel,
  type LiveDemoRole,
} from "@/lib/auth/live-demo";
import { Button } from "@/components/ui/button";

export function LiveDemoBanner({ role }: { role: LiveDemoRole }) {
  const availability = getLiveDemoAvailability();
  const otherRole: LiveDemoRole = role === "admin" ? "teacher" : "admin";
  const canSwitch =
    otherRole === "admin" ? availability.admin : availability.teacher;

  return (
    <div className="border-b border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-50">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 text-sm md:px-6">
        <p className="min-w-0 flex-1 text-[0.8125rem] leading-snug sm:text-sm">
          <span className="font-medium">Live Demo School</span>
          <span className="text-amber-900/70 dark:text-amber-100/70">
            {" "}
            · Viewing as {liveDemoRoleLabel(role)}
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          {canSwitch ? (
            <form action={demoLoginAction}>
              <input type="hidden" name="role" value={otherRole} />
              <Button type="submit" size="xs" variant="outline" className="bg-background/70">
                Switch to {liveDemoRoleLabel(otherRole)}
              </Button>
            </form>
          ) : null}
          <form action={logoutAction}>
            <Button type="submit" size="xs" variant="ghost">
              Sign out
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
