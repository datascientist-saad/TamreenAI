"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, Circle } from "lucide-react";
import { SportIcon } from "@/components/ui/sport-icon";
import { statusLabel } from "@/features/plan/model";
import { readActiveWorkout } from "@/lib/active-workout";
import { workoutActionLinks } from "@/lib/workout-actions";
import { cn, formatDuration, intensityLabel, sportLabel } from "@/lib/utils";

export function WorkoutCard({
  id,
  sport,
  title,
  durationMin,
  intensity,
  status,
  objective,
  href,
  actionLabel,
  compact = false,
  showLogActions = true,
  returnTo = "/home",
}: {
  id: string;
  sport: string;
  title: string;
  durationMin?: number | null;
  intensity?: string | null;
  status?: string | null;
  objective?: string | null;
  href?: string;
  actionLabel?: string;
  compact?: boolean;
  /** When true, show Start + Log (or Resume) contextual actions. */
  showLogActions?: boolean;
  returnTo?: string;
}) {
  const [hasDraft, setHasDraft] = useState(false);
  useEffect(() => {
    const sync = () => {
      const draft = readActiveWorkout();
      setHasDraft(Boolean(draft && draft.workoutId === id));
    };
    sync();
    window.addEventListener("tamreen-active-workout", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("tamreen-active-workout", sync);
      window.removeEventListener("storage", sync);
    };
  }, [id]);

  const actions = workoutActionLinks({
    id,
    sport,
    title,
    intensity,
    status,
    hasLocalDraft: hasDraft,
    returnTo,
  });
  const destination = href ?? actions.primaryHref;
  const done = status === "completed";
  const skipped = status === "skipped" || status === "missed";
  const statusClass = status ? `status-${status}` : "status-planned";
  const primaryLabel = actionLabel ?? actions.primaryLabel;
  const secondaryLabel = showLogActions ? actions.secondaryLabel : null;
  const secondaryHref = showLogActions ? actions.secondaryHref : null;

  return (
    <article className={cn("app-card min-w-0 overflow-hidden", compact ? "p-3" : "p-3.5 sm:p-4")}>
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full", done ? "bg-success-soft text-success" : "bg-maroon-soft text-maroon")}>
          {done ? <CheckCircle2 size={18} strokeWidth={1.75} aria-hidden /> : <SportIcon sport={sport} size={18} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`chip sport-${sport}`}>{sportLabel(sport)}</span>
            {status ? <span className={cn("chip", statusClass)}>{statusLabel(status)}</span> : null}
            {hasDraft && !done ? <span className="chip">In progress</span> : null}
          </div>
          <h3 className={cn("mt-1.5 font-bold leading-snug", compact ? "text-base" : "text-lg")}>{title}</h3>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-muted">
            {durationMin != null ? <span className="metric">{formatDuration(durationMin)}</span> : null}
            {intensity ? <span>· {intensityLabel(intensity)}</span> : null}
          </p>
          {!compact && objective ? <p className="mt-1 line-clamp-2 text-sm text-muted">{objective}</p> : null}
          {skipped ? <p className="mt-1 text-sm text-muted">Skipped — the schedule can evaluate a make-up if recovery allows.</p> : null}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link className={cn("btn min-h-11 flex-1 sm:flex-none", done ? "btn-ghost" : "btn-primary")} href={destination}>
          {primaryLabel}
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
        </Link>
        {secondaryLabel && secondaryHref ? (
          <Link className="btn btn-ghost min-h-11 flex-1 sm:flex-none" href={secondaryHref}>
            {secondaryLabel}
          </Link>
        ) : null}
      </div>
    </article>
  );
}

export function WorkoutRow({
  id,
  sport,
  title,
  durationMin,
  status,
  href,
  intensity,
  returnTo = "/home",
  showLogActions = false,
}: {
  id: string;
  sport: string;
  title: string;
  durationMin?: number | null;
  status?: string | null;
  href?: string;
  intensity?: string | null;
  returnTo?: string;
  showLogActions?: boolean;
}) {
  const done = status === "completed";
  const actions = workoutActionLinks({ id, sport, title, intensity, status, returnTo });
  return (
    <div className="flex min-h-12 items-center gap-2 rounded-[var(--radius-md)] px-1 py-2">
      <Link
        href={href ?? actions.primaryHref}
        className="flex min-w-0 flex-1 items-center gap-3 transition-colors hover:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-maroon"
      >
        {done ? (
          <CheckCircle2 size={18} className="shrink-0 text-success" strokeWidth={1.75} aria-hidden />
        ) : (
          <Circle size={18} className="shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
        )}
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-maroon-soft text-maroon">
          <SportIcon sport={sport} size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{title}</span>
          <span className="caption">{sportLabel(sport)}{durationMin != null ? ` · ${formatDuration(durationMin)}` : ""}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-muted" strokeWidth={1.75} aria-hidden />
      </Link>
      {showLogActions && !done && actions.secondaryHref ? (
        <Link className="btn btn-ghost btn-sm shrink-0" href={actions.secondaryHref}>
          Log
        </Link>
      ) : null}
    </div>
  );
}
