import Link from "next/link";
import { notFound } from "next/navigation";
import { Camera } from "lucide-react";
import { BackLink } from "@/components/back-link";
import { PageFrame } from "@/components/page";
import { SportIcon } from "@/components/ui/sport-icon";
import { RunForm, RideForm, SwimForm } from "@/features/endurance/log-forms";
import { StrengthLogger, type LoggerExercise } from "@/features/strength/logger";
import { SessionLogForm } from "@/features/training/session-log-form";
import { sanitizeReturnTo } from "@/lib/navigation";
import { formatDuration, intensityLabel, sportLabel, todayInTimeZone } from "@/lib/utils";
import { classifyDate, localDateFromStart, type PolicyEvent } from "@/services/events/policy";
import { GarminExportButton } from "@/features/garmin/export-button";
import { requireUser } from "@/server/guard";
import { liveSlugForLibrary } from "@/services/live/catalog";
import { garminServerConfig } from "@/services/wearables/garmin/config";
import type { ExperienceTier } from "@/services/training/logging-disclosure";

const ENDURANCE_LOG_SPORTS = new Set(["running", "brick", "cycling", "swimming", "mobility", "recovery"]);

export default async function TrainPage({
  params,
  searchParams,
}: {
  params: Promise<{ workoutId: string }>;
  searchParams: Promise<{ from?: string; mode?: string }>;
}) {
  const { workoutId } = await params;
  const { from, mode: rawMode } = await searchParams;
  const mode = rawMode === "log" || rawMode === "finish" || rawMode === "start" ? rawMode : "start";
  const returnTo = sanitizeReturnTo(from);
  const { supabase, user } = await requireUser();
  const garminConfig = garminServerConfig();
  const [{ data: workout }, { data: settings }, { data: history }, { data: athlete }, { data: sportRows }, { data: garminConnection }, { data: workoutExport }, { data: eventRows }] = await Promise.all([
    supabase
      .from("workouts")
      .select("id, scheduled_date, sport, title, objective, duration_min, intensity, why_text, status, structure, is_event_session, event_id, workout_exercises(exercise_id, sort_order, set_count, reps, prescribed_load, why_text, notes, exercise_library(name, slug, live_supported))")
      .eq("id", workoutId)
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase.from("user_settings").select("weight_unit").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("completed_workouts")
      .select("started_at, completed_sets(exercise_name, reps, weight_kg, is_warmup)")
      .eq("user_id", user.id)
      .eq("sport", "strength")
      .order("started_at", { ascending: false })
      .limit(12),
    supabase.from("athlete_profiles").select("timezone, experience_level").eq("user_id", user.id).maybeSingle(),
    supabase.from("athlete_sports").select("experience_level, logging_detail, sports(slug)").eq("user_id", user.id),
    supabase.from("wearable_connections").select("status").eq("user_id", user.id).eq("provider", "garmin").maybeSingle(),
    supabase.from("workout_exports").select("status").eq("user_id", user.id).eq("workout_id", workoutId).eq("provider", "garmin").maybeSingle(),
    supabase
      .from("events")
      .select("id, name, starts_on, starts_at, ends_on, timezone, priority, discipline, event_type, status")
      .eq("owner_user_id", user.id)
      .is("deleted_at", null)
      .neq("status", "cancelled")
      .order("starts_on")
      .limit(24),
  ]);
  if (!workout) notFound();
  const structure = (workout.structure ?? {}) as Record<string, unknown>;
  const isEventSession = Boolean(workout.is_event_session || workout.intensity === "race" || structure.isEventSession);
  if (workout.status !== "completed" && !isEventSession) {
    const zone = athlete?.timezone || "Asia/Qatar";
    const policyEvents: PolicyEvent[] = (eventRows ?? []).map((event) => ({
      id: event.id,
      name: event.name,
      startsOn: localDateFromStart(event.starts_at, event.starts_on, event.timezone || zone),
      endsOn: event.ends_on,
      priority: event.priority === "secondary" || event.priority === "practice" ? event.priority : "primary",
      discipline: event.discipline || event.event_type || "other",
    }));
    const protection = classifyDate(workout.scheduled_date, policyEvents);
    if (protection.role === "recovery_only" && protection.event) {
      return (
        <PageFrame title="Recovery, mobility, and rest" compact actions={<BackLink from={returnTo} kind="workout" />}>
          <p>The day before {protection.event.name} has no workout. Keep it to recovery, mobility, and rest.</p>
          <Link className="btn btn-primary w-fit" href="/plan">Back to the plan</Link>
        </PageFrame>
      );
    }
    if (protection.role === "event" && protection.event) {
      return (
        <PageFrame title={protection.event.name} compact actions={<BackLink from={returnTo} kind="workout" />}>
          <p>This day is only the event. There is no extra workout.</p>
          <Link className="btn btn-primary w-fit" href={`/events/${protection.event.id}`}>Open the event</Link>
        </PageFrame>
      );
    }
  }
  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const last = new Map<string, { weightKg: number; reps: number }>();
  for (const session of history ?? []) {
    for (const set of session.completed_sets ?? []) {
      if (set.is_warmup || last.has(set.exercise_name) || set.weight_kg == null || set.reps == null) continue;
      last.set(set.exercise_name, { weightKg: Number(set.weight_kg), reps: set.reps });
    }
  }
  const exercises: LoggerExercise[] = (workout.workout_exercises ?? []).map((row) => {
    const library = Array.isArray(row.exercise_library) ? row.exercise_library[0] : row.exercise_library;
    const name = library?.name || row.notes?.trim() || "Exercise";
    const prescribed = row.prescribed_load ? Number.parseFloat(String(row.prescribed_load)) : null;
    return {
      id: row.exercise_id,
      name,
      sets: row.set_count,
      reps: row.reps,
      why: row.why_text,
      last: last.get(name) ?? null,
      prescribedWeightKg: Number.isFinite(prescribed) ? prescribed : null,
    };
  });
  const strength = workout.sport === "strength" || workout.sport === "bodybuilding";
  const sportExperience = (sportRows ?? []).find((row) => {
    const joined = row.sports as { slug?: string } | { slug?: string }[] | null;
    const slug = Array.isArray(joined) ? joined[0]?.slug : joined?.slug;
    return slug === workout.sport || (workout.sport === "brick" && slug === "running");
  });
  const experience = (sportExperience?.experience_level
    ?? athlete?.experience_level
    ?? "intermediate") as ExperienceTier;
  const detailOverride = sportExperience?.logging_detail === "essential"
    || sportExperience?.logging_detail === "standard"
    || sportExperience?.logging_detail === "advanced"
    ? sportExperience.logging_detail
    : null;
  const cameras = workout.scheduled_date === today
    ? (workout.workout_exercises ?? []).flatMap((row) => {
      const library = Array.isArray(row.exercise_library) ? row.exercise_library[0] : row.exercise_library;
      const slug = library?.slug ? liveSlugForLibrary(library.slug, Boolean(library.live_supported)) : null;
      if (!slug) return [];
      return [{ slug, name: library?.name || row.notes?.trim() || "Exercise" }];
    })
    : [];
  const prescribedDistanceM = typeof structure.distanceM === "number" ? structure.distanceM : null;

  return (
    <PageFrame
      title={workout.title}
      compact
      actions={<BackLink from={returnTo} kind="workout" />}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={`chip sport-${workout.sport} inline-flex items-center gap-1`}>
          <SportIcon sport={workout.sport} size={12} />
          {sportLabel(workout.sport)}
        </span>
        <span className={`chip status-${workout.status}`}>{workout.status}</span>
        <span className="metric text-sm text-muted">
          {workout.duration_min != null ? formatDuration(workout.duration_min) : "—"}
          {workout.intensity ? ` · ${intensityLabel(workout.intensity)}` : ""}
        </span>
      </div>

      <GarminExportButton
        workoutId={workout.id}
        status={workoutExport?.status}
        enabled={Boolean(garminConfig?.workoutExportEnabled && garminConnection?.status === "connected")}
      />

      {strength ? (
        <StrengthLogger
          workoutId={workout.id}
          title={workout.title}
          exercises={exercises.length ? exercises : [{ id: null, name: workout.title, sets: 3, reps: "5", why: workout.why_text, last: last.get(workout.title) ?? null }]}
          weightUnit={settings?.weight_unit === "lb" ? "lb" : "kg"}
          mode={mode}
          experience={experience}
          detailOverride={detailOverride}
        />
      ) : mode === "log" || mode === "finish" ? (
        <div className="grid gap-3">
          {workout.sport === "running" || workout.sport === "brick" ? (
            <RunForm
              workoutId={workout.id}
              title={workout.title}
              plannedType={workout.intensity}
              experience={experience}
              prescribedDistanceM={prescribedDistanceM}
              prescribedDurationMin={workout.duration_min}
            />
          ) : null}
          {workout.sport === "cycling" ? (
            <RideForm
              workoutId={workout.id}
              title={workout.title}
              experience={experience}
              prescribedDistanceM={prescribedDistanceM}
              prescribedDurationMin={workout.duration_min}
            />
          ) : null}
          {workout.sport === "swimming" ? (
            <SwimForm
              workoutId={workout.id}
              title={workout.title}
              experience={experience}
              prescribedDistanceM={prescribedDistanceM}
              prescribedDurationMin={workout.duration_min}
            />
          ) : null}
          {workout.sport === "mobility" || workout.sport === "recovery" ? (
            <Link className="btn btn-primary min-h-11" href="/recovery">Log recovery</Link>
          ) : null}
          {!ENDURANCE_LOG_SPORTS.has(workout.sport) ? (
            <SessionLogForm
              workoutId={workout.id}
              sport={workout.sport}
              title={workout.title}
              prescribedDurationMin={workout.duration_min}
            />
          ) : null}
        </div>
      ) : (
        <div className="grid gap-3">
          {exercises.length ? (
            <ul className="app-card divide-y divide-line">
              {exercises.map((exercise) => (
                <li key={`${exercise.name}-${exercise.reps}`} className="px-4 py-3">
                  <p className="font-bold">{exercise.name}</p>
                  <p className="metric text-sm text-muted">{exercise.sets} × {exercise.reps}</p>
                </li>
              ))}
            </ul>
          ) : workout.objective ? (
            <p className="app-card p-4 text-sm">{workout.objective}</p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            {workout.sport === "running" || workout.sport === "brick" ? (
              <>
                <Link className="btn btn-primary min-h-11" href={`/log/run?workout=${workout.id}&title=${encodeURIComponent(workout.title)}&intensity=${encodeURIComponent(workout.intensity)}`}>Start / Log run</Link>
                <Link className="btn btn-ghost min-h-11" href={`/train/${workout.id}?mode=log`}>Quick log</Link>
              </>
            ) : null}
            {workout.sport === "cycling" || workout.sport === "brick" ? (
              <>
                <Link className="btn btn-primary min-h-11" href={`/log/ride?workout=${workout.id}&title=${encodeURIComponent(workout.title)}`}>Start / Log ride</Link>
                <Link className="btn btn-ghost min-h-11" href={`/train/${workout.id}?mode=log`}>Quick log</Link>
              </>
            ) : null}
            {workout.sport === "swimming" ? (
              <>
                <Link className="btn btn-primary min-h-11" href={`/log/swim?workout=${workout.id}&title=${encodeURIComponent(workout.title)}`}>Start / Log swim</Link>
                <Link className="btn btn-ghost min-h-11" href={`/train/${workout.id}?mode=log`}>Quick log</Link>
              </>
            ) : null}
            {workout.sport === "mobility" || workout.sport === "recovery" ? (
              <Link className="btn btn-primary min-h-11" href="/recovery">Log recovery</Link>
            ) : null}
            {!ENDURANCE_LOG_SPORTS.has(workout.sport) ? (
              <Link className="btn btn-primary min-h-11" href={`/train/${workout.id}?mode=log`}>
                Log {sportLabel(workout.sport).toLowerCase()} session
              </Link>
            ) : null}
          </div>
        </div>
      )}

      {cameras.length ? (
        <section className="grid gap-2">
          <h2 className="section-title">Live camera</h2>
          {cameras.map((exercise) => (
            <Link key={`${exercise.slug}-${exercise.name}`} className="btn btn-soft w-full justify-between" href={`/live/${exercise.slug}?workout=${workout.id}`}>
              <span className="inline-flex items-center gap-2">
                <Camera size={16} strokeWidth={1.75} aria-hidden />
                {exercise.name}
              </span>
              <span className="text-sm">Open</span>
            </Link>
          ))}
        </section>
      ) : null}

      {(workout.objective || workout.why_text) ? (
        <details className="app-card p-4">
          <summary className="cursor-pointer font-semibold">Why this workout</summary>
          <div className="mt-2 grid gap-2 text-sm text-muted">
            {workout.objective ? <p>{workout.objective}</p> : null}
            {workout.why_text ? <p>{workout.why_text}</p> : null}
          </div>
        </details>
      ) : null}

      {workout.scheduled_date !== today && strength ? (
        <p className="caption">Live camera opens on the day this session is scheduled.</p>
      ) : null}

      <Link
        className="text-sm font-bold text-maroon"
        href={`/ai?kind=workout&id=${encodeURIComponent(workout.id)}&workoutId=${encodeURIComponent(workout.id)}&context=${encodeURIComponent(workout.title)}&from=${encodeURIComponent(returnTo || `/train/${workout.id}`)}`}
      >
        Ask AI Coach about this session
      </Link>
    </PageFrame>
  );
}
