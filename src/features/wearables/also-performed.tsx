import Link from "next/link";
import { Activity } from "lucide-react";
import { formatClock, sportLabel } from "@/lib/utils";
import type { DayExternalActivity } from "@/services/wearables/day-activities";

function providerLabel(provider: string): string {
  if (provider === "garmin") return "Garmin";
  if (provider === "strava") return "Strava";
  if (provider === "whoop") return "WHOOP";
  return provider;
}

function durationLabel(seconds: number | null): string | null {
  if (seconds == null || seconds <= 0) return null;
  return formatClock(seconds);
}

export function AlsoPerformedList({
  activities,
  compact = false,
}: {
  activities: DayExternalActivity[];
  compact?: boolean;
  /** Kept for call-site compatibility; activity detail does not consume returnTo yet. */
  returnTo?: string;
}) {
  if (!activities.length) return null;

  return (
    <div className={`grid gap-1.5 ${compact ? "" : "rounded-[var(--radius-md)] bg-paper/70 px-2.5 py-2"}`}>
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted">
        <Activity size={12} strokeWidth={1.75} aria-hidden />
        Also performed
      </p>
      <ul className="grid gap-1">
        {activities.map((activity) => {
          const duration = durationLabel(activity.duration_seconds);
          const calories = activity.calories != null && Number(activity.calories) > 0
            ? `${Math.round(Number(activity.calories))} kcal`
            : null;
          const meta = [providerLabel(activity.provider), duration, calories].filter(Boolean).join(" · ");
          return (
            <li key={activity.id}>
              <Link
                href={`/activities/${activity.id}`}
                className="flex min-w-0 items-start justify-between gap-2 rounded-[var(--radius-sm)] px-1 py-1 text-sm transition-colors hover:bg-elevated"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">
                    {activity.title?.trim() || sportLabel(activity.sport)}
                  </span>
                  <span className="caption">{meta || sportLabel(activity.sport)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function WorkoutCaloriesBurned({
  kcal,
  activityCount,
}: {
  kcal: number;
  activityCount: number;
}) {
  if (kcal <= 0 && activityCount <= 0) return null;
  return (
    <p className="caption px-0.5">
      {kcal > 0
        ? `Workout calories · ${Math.round(kcal)} kcal`
        : "Workout calories · waiting for watch sync"}
      {activityCount > 0 ? ` · ${activityCount} upload${activityCount === 1 ? "" : "s"}` : ""}
    </p>
  );
}
