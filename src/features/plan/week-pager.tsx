import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buildPlanHref, weekPosition, weekStartMonday } from "@/lib/navigation";
import { shiftIsoDate } from "@/lib/utils";

function formatWeekDay(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

export function WeekPager({
  today,
  currentWeek,
  view,
  hrefForWeek,
}: {
  today: string;
  currentWeek: string;
  view?: string | null;
  hrefForWeek?: (week: string) => string;
}) {
  const position = weekPosition(currentWeek, today);
  const weekEnd = shiftIsoDate(currentWeek, 6);
  const weekLabel = `${formatWeekDay(currentWeek)} – ${formatWeekDay(weekEnd)}`;
  const href = hrefForWeek ?? ((week: string) => buildPlanHref({ week, tab: "schedule", view }));
  const prevWeek = shiftIsoDate(currentWeek, -7);
  const nextWeek = shiftIsoDate(currentWeek, 7);
  const todayWeek = href(weekStartMonday(today));

  return (
    <nav className="flex flex-wrap items-center gap-2" aria-label="Week">
      <Link className="btn btn-ghost btn-sm min-h-11 px-2.5 sm:px-3" href={href(prevWeek)} aria-label="Previous week">
        <ChevronLeft size={16} strokeWidth={1.75} aria-hidden />
        <span className="hidden sm:inline">Previous</span>
      </Link>
      <div
        className={`grid min-w-[9.25rem] rounded-[var(--radius-md)] border px-3 py-1.5 text-center ${
          position.onThisWeek ? "border-maroon bg-maroon-soft" : "border-line bg-elevated"
        }`}
        aria-current={position.onThisWeek ? "date" : undefined}
      >
        <p className={`text-xs font-bold uppercase tracking-wide ${position.onThisWeek ? "text-maroon" : "text-gold"}`}>
          {position.label}
        </p>
        <p className="text-sm font-bold">{weekLabel}</p>
      </div>
      {position.onThisWeek ? (
        <span className="btn btn-primary btn-sm min-h-11" aria-current="date">
          Today
        </span>
      ) : (
        <Link className="btn btn-primary btn-sm min-h-11" href={todayWeek}>
          Today
        </Link>
      )}
      <Link className="btn btn-ghost btn-sm min-h-11 px-2.5 sm:px-3" href={href(nextWeek)} aria-label="Next week">
        <span className="hidden sm:inline">Next</span>
        <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
      </Link>
    </nav>
  );
}
