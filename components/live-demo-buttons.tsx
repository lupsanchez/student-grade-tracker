import { demoLoginAction } from "@/lib/actions/auth";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Size = "default" | "lg" | "sm";

export function LiveDemoButtons({
  admin,
  teacher,
  size = "default",
  layout = "row",
  className,
}: {
  admin: boolean;
  teacher: boolean;
  size?: Size;
  layout?: "row" | "stack";
  className?: string;
}) {
  if (!admin && !teacher) return null;

  return (
    <div
      className={cn(
        "flex gap-3",
        layout === "stack" ? "w-full flex-col" : "flex-col sm:flex-row sm:flex-wrap",
        className,
      )}
    >
      {admin ? (
        <form action={demoLoginAction} className={layout === "stack" ? "w-full" : undefined}>
          <input type="hidden" name="role" value="admin" />
          <button
            type="submit"
            className={cn(
              buttonVariants({ size, variant: "default" }),
              layout === "stack" && "w-full",
            )}
          >
            Try Live Demo as Admin
          </button>
        </form>
      ) : null}
      {teacher ? (
        <form action={demoLoginAction} className={layout === "stack" ? "w-full" : undefined}>
          <input type="hidden" name="role" value="teacher" />
          <button
            type="submit"
            className={cn(
              buttonVariants({ size, variant: "outline" }),
              layout === "stack" && "w-full",
            )}
          >
            Try Live Demo as Teacher
          </button>
        </form>
      ) : null}
    </div>
  );
}
