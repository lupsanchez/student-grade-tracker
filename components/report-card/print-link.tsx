"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Fetches a report-card URL and either downloads the PDF or surfaces the
 * server's plain-language fit error (e.g. a student who won't fit on 2 pages).
 */
export function ReportCardPrintLink({
  href,
  children,
  className,
  variant = "link",
}: {
  href: string;
  children: React.ReactNode;
  className?: string;
  variant?: "button" | "button-outline" | "link";
}) {
  const [busy, setBusy] = useState(false);

  async function onClick(e: React.MouseEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(href, { credentials: "same-origin" });
      const contentType = res.headers.get("content-type") || "";
      if (!res.ok) {
        const message = (await res.text()).trim() || "Could not print report cards.";
        toast.error(message, { duration: 12_000 });
        return;
      }
      if (contentType.includes("text/html")) {
        const html = await res.text();
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank", "noopener,noreferrer");
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("content-disposition") || "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] || "report-cards.pdf";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not print report cards.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (variant === "link") {
    return (
      <a
        href={href}
        onClick={onClick}
        className={cn("text-sm text-primary hover:underline", busy && "opacity-60", className)}
        aria-busy={busy}
      >
        {busy ? "Preparing…" : children}
      </a>
    );
  }

  return (
    <Button
      type="button"
      size="sm"
      variant={variant === "button-outline" ? "outline" : "default"}
      disabled={busy}
      className={className}
      onClick={onClick}
    >
      {busy ? "Preparing…" : children}
    </Button>
  );
}
