import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function MetricCard({
  label,
  value,
  unit,
  hint,
  icon: Icon,
  href,
  className,
  tone = "default",
}: {
  label: string;
  value: string | number;
  unit?: string;
  hint?: string;
  icon?: LucideIcon;
  href?: string;
  className?: string;
  tone?: "default" | "good" | "ok" | "low" | "brand";
}) {
  const toneClass =
    tone === "good" ? "text-success"
    : tone === "ok" ? "text-warning"
    : tone === "low" ? "text-danger"
    : tone === "brand" ? "text-maroon"
    : "text-ink";

  const body = (
    <>
      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted sm:gap-1.5 sm:text-[11px]">
        {Icon ? <Icon size={13} strokeWidth={1.75} className="shrink-0" aria-hidden /> : null}
        <span className="min-w-0 truncate">{label}</span>
        {href ? <ChevronRight size={12} strokeWidth={2} className="ml-auto shrink-0 opacity-50" aria-hidden /> : null}
      </p>
      <p className={cn("metric mt-1 text-[1.375rem] font-bold tracking-tight sm:mt-1.5 sm:text-2xl", toneClass)}>
        {value}
        {unit ? <span className="ml-1 text-sm font-semibold text-muted">{unit}</span> : null}
      </p>
      {hint ? <p className="caption mt-1 line-clamp-2 break-words [overflow-wrap:anywhere]">{hint}</p> : null}
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className={cn(
          "app-card home-metric-tile block min-w-0 p-3 transition-[transform,background-color,border-color] duration-150 hover:border-maroon/30 hover:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-maroon sm:p-4",
          className,
        )}
        aria-label={`${label}: ${value}${unit ? ` ${unit}` : ""}${hint ? `. ${hint}` : ""}. Open details.`}
      >
        {body}
      </Link>
    );
  }

  return (
    <article className={cn("app-card min-w-0 p-3 sm:p-4", className)}>
      {body}
    </article>
  );
}
