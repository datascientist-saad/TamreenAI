/**
 * Day-scoped wearable activities for plan/home surfaces.
 * Tamreen planned workouts stay authoritative; unmatched uploads are "also performed".
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  matchActivityToWorkouts,
  type PlannedWorkoutCandidate,
} from "./processing/activity-matching";

function shiftIsoDate(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export type DayExternalActivity = {
  id: string;
  provider: string;
  sport: string;
  title: string | null;
  started_at: string;
  duration_seconds: number | null;
  distance_m: number | null;
  calories: number | null;
  match_status: string | null;
  matched_workout_id: string | null;
  local_day: string;
};

export type DayActivityRollup = {
  activities: DayExternalActivity[];
  matched: DayExternalActivity[];
  extras: DayExternalActivity[];
  workoutCaloriesBurned: number;
};

export function localDateOfInstant(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

export function sumActivityCalories(activities: Array<{ calories: number | null | undefined }>): number {
  return activities.reduce((sum, row) => {
    const value = Number(row.calories ?? 0);
    return sum + (Number.isFinite(value) && value > 0 ? value : 0);
  }, 0);
}

function isPersistedMatch(activity: DayExternalActivity): boolean {
  return Boolean(
    activity.matched_workout_id
    && (activity.match_status === "auto" || activity.match_status === "confirmed"),
  );
}

/**
 * Partition uploads for a day. Plan stays first-class; unmatched/ambiguous
 * activities surface as extras ("also performed"). Soft-match unmatched rows
 * against planned workouts for display so sync lag does not flood extras.
 */
export function partitionDayActivities(
  activities: DayExternalActivity[],
  planned: PlannedWorkoutCandidate[] = [],
): DayActivityRollup {
  const matched: DayExternalActivity[] = [];
  const extras: DayExternalActivity[] = [];
  const claimedWorkoutIds = new Set<string>();

  for (const activity of activities) {
    if (isPersistedMatch(activity) && activity.matched_workout_id) {
      matched.push(activity);
      claimedWorkoutIds.add(activity.matched_workout_id);
      continue;
    }

    if (planned.length) {
      const openPlanned = planned.filter((workout) => !claimedWorkoutIds.has(workout.id));
      const decision = matchActivityToWorkouts({
        id: activity.id,
        sport: activity.sport,
        startedAt: activity.started_at,
        durationSeconds: activity.duration_seconds,
        distanceM: activity.distance_m,
        title: activity.title,
      }, openPlanned);
      if (decision.status === "auto") {
        matched.push(activity);
        claimedWorkoutIds.add(decision.workoutId);
        continue;
      }
    }

    extras.push(activity);
  }

  return {
    activities,
    matched,
    extras,
    workoutCaloriesBurned: Math.round(sumActivityCalories(activities)),
  };
}

export function groupActivitiesByLocalDay(
  activities: DayExternalActivity[],
): Record<string, DayExternalActivity[]> {
  const byDay: Record<string, DayExternalActivity[]> = {};
  for (const activity of activities) {
    const list = byDay[activity.local_day] ?? [];
    list.push(activity);
    byDay[activity.local_day] = list;
  }
  return byDay;
}

export function rollupActivitiesByDay(
  activities: DayExternalActivity[],
  plannedByDay: Record<string, PlannedWorkoutCandidate[]> = {},
): Record<string, DayActivityRollup> {
  const byDay = groupActivitiesByLocalDay(activities);
  const days = new Set([...Object.keys(byDay), ...Object.keys(plannedByDay)]);
  const out: Record<string, DayActivityRollup> = {};
  for (const day of days) {
    out[day] = partitionDayActivities(byDay[day] ?? [], plannedByDay[day] ?? []);
  }
  return out;
}

type ActivityRow = {
  id: string;
  provider: string;
  sport: string;
  title: string | null;
  started_at: string;
  duration_seconds: number | null;
  distance_m: number | null;
  calories: number | null;
  match_status: string | null;
  matched_workout_id: string | null;
};

export async function loadExternalActivitiesForDays(
  supabase: SupabaseClient,
  userId: string,
  input: {
    fromDay: string;
    toDay: string;
    timeZone: string;
  },
): Promise<DayExternalActivity[]> {
  // Pad UTC query so timezone edges (e.g. Asia/Qatar UTC+3) still catch local midnights.
  const startIso = `${shiftIsoDate(input.fromDay, -1)}T00:00:00.000Z`;
  const endIso = `${shiftIsoDate(input.toDay, 2)}T00:00:00.000Z`;

  const { data } = await supabase
    .from("wearable_external_activities")
    .select("id, provider, sport, title, started_at, duration_seconds, distance_m, calories, match_status, matched_workout_id")
    .eq("user_id", userId)
    .is("duplicate_of_id", null)
    .gte("started_at", startIso)
    .lt("started_at", endIso)
    .order("started_at", { ascending: true });

  const rows = (data ?? []) as ActivityRow[];
  return rows
    .map((row) => ({
      ...row,
      local_day: localDateOfInstant(row.started_at, input.timeZone),
    }))
    .filter((row) => row.local_day >= input.fromDay && row.local_day <= input.toDay);
}
