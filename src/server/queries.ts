import { blankOnboardingDraft, type OnboardingDraft } from "@/lib/onboarding-draft";
import { goalOptions, sportSlugs, type SportSlug } from "@/lib/sports";
import { daysUntil, hourInTimeZone, shiftIsoDate, todayInTimeZone } from "@/lib/utils";
import { keepScheduledWorkout, localDateFromStart, type PolicyEvent } from "@/services/events/policy";
import {
  loadExternalActivitiesForDays,
  partitionDayActivities,
} from "@/services/wearables/day-activities";
import { loadGarminSnapshot } from "@/services/wearables/garmin-load";
import { loadStravaSnapshot } from "@/services/wearables/strava-load";
import { loadWhoopSnapshot } from "@/services/wearables/whoop-load";
import { requireUser } from "./guard";

export async function loadShell() {
  const { supabase, user } = await requireUser();
  const [{ data: profile }, { data: roles }, { data: settings }] = await Promise.all([
    supabase.from("profiles").select("full_name, onboarding_completed, is_demo, avatar_path").eq("id", user.id).single(),
    supabase.from("user_roles").select("role").eq("user_id", user.id).is("revoked_at", null),
    supabase.from("user_settings").select("unit_system, distance_unit, weight_unit, theme").eq("user_id", user.id).maybeSingle(),
  ]);
  const { data: athlete } = await supabase
    .from("athlete_profiles")
    .select("timezone, minutes_per_day, preferred_days, experience_level")
    .eq("user_id", user.id)
    .maybeSingle();
  return {
    supabase,
    user,
    profile,
    roles: (roles ?? []).map((row) => row.role as string),
    settings,
    timeZone: athlete?.timezone || "Asia/Qatar",
    minutesPerDay: athlete?.minutes_per_day ?? 60,
    preferredDays: athlete?.preferred_days ?? [1, 2, 3, 4, 5],
    experience: athlete?.experience_level ?? "intermediate",
  };
}

export async function loadHome() {
  const shell = await loadShell();
  const today = todayInTimeZone(shell.timeZone);
  const weekStart = new Date(`${today}T00:00:00Z`);
  weekStart.setUTCDate(weekStart.getUTCDate() - 6);
  const from = weekStart.toISOString().slice(0, 10);
  const weekEnd = shiftIsoDate(today, 6);
  const [
    todayWorkouts,
    weekWorkouts,
    readiness,
    scores,
    events,
    insight,
    conflicts,
    loads,
    recommendation,
    whoop,
    garmin,
    strava,
    primaryGoalRow,
    todayExternalActivities,
  ] = await Promise.all([
    shell.supabase
      .from("workouts")
      .select("id, sport, title, duration_min, intensity, objective, why_text, status, importance, expected_load, data_origin, is_event_session, workout_exercises(exercise_library(slug, live_supported))")
      .eq("user_id", shell.user.id)
      .eq("scheduled_date", today)
      .is("deleted_at", null)
      .order("importance"),
    shell.supabase
      .from("workouts")
      .select("id, scheduled_date, sport, title, duration_min, status, is_event_session")
      .eq("user_id", shell.user.id)
      .gte("scheduled_date", today)
      .lte("scheduled_date", weekEnd)
      .is("deleted_at", null)
      .order("scheduled_date"),
    shell.supabase
      .from("readiness_scores")
      .select("overall, sleep, recovery, recent_load, muscle_fatigue, cardio_fatigue, explanation, train_recommendation, blocked_for_safety, factors, data_origin, scored_on")
      .eq("user_id", shell.user.id)
      .order("scored_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
    shell.supabase
      .from("performance_scores")
      .select("dimension, score, explanation, factors, sample_size, data_origin, scored_on")
      .eq("user_id", shell.user.id)
      .order("scored_on", { ascending: false })
      .limit(20),
    shell.supabase
      .from("events")
      .select("id, name, event_type, starts_on, starts_at, ends_on, timezone, goal_time_seconds, data_origin, priority, status, distance_m, swim_m, bike_m, run_m, template_slug, discipline")
      .eq("owner_user_id", shell.user.id)
      .is("deleted_at", null)
      .or(`ends_on.gte.${today},starts_on.gte.${today}`)
      .neq("status", "cancelled")
      .neq("status", "completed")
      .order("starts_on")
      .limit(6),
    shell.supabase
      .from("ai_recommendations")
      .select("id, title, body, factors, proposed_changes, status, kind, data_origin")
      .eq("user_id", shell.user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    shell.supabase
      .from("training_conflicts")
      .select("id, title, explanation, severity, status, recommendation, data_origin")
      .eq("user_id", shell.user.id)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(3),
    shell.supabase
      .from("completed_workouts")
      .select("started_at, load, sport, data_origin")
      .eq("user_id", shell.user.id)
      .gte("started_at", `${from}T00:00:00Z`),
    shell.supabase
      .from("training_plans")
      .select("id, name, explanation, status")
      .eq("user_id", shell.user.id)
      .eq("status", "active")
      .is("deleted_at", null)
      .limit(1)
      .maybeSingle(),
    loadWhoopSnapshot(shell.supabase, shell.user.id, 1),
    loadGarminSnapshot(shell.supabase, shell.user.id, 5),
    loadStravaSnapshot(shell.supabase, shell.user.id),
    shell.supabase
      .from("athlete_goals")
      .select("is_primary, goals(slug, name)")
      .eq("user_id", shell.user.id)
      .eq("is_primary", true)
      .maybeSingle(),
    loadExternalActivitiesForDays(shell.supabase, shell.user.id, {
      fromDay: today,
      toDay: today,
      timeZone: shell.timeZone,
    }),
  ]);
  const latestScores = new Map<string, NonNullable<typeof scores.data>[number]>();
  for (const score of scores.data ?? []) {
    if (!latestScores.has(score.dimension)) latestScores.set(score.dimension, score);
  }

  const eventIds = (events.data ?? []).map((row) => row.id);
  const [{ data: phases }, { data: activeRecovery }, { data: prepRows }] = await Promise.all([
    eventIds.length
      ? shell.supabase
        .from("event_training_phases")
        .select("event_id, phase, start_date, end_date")
        .eq("user_id", shell.user.id)
        .in("event_id", eventIds)
        .lte("start_date", today)
        .gte("end_date", today)
      : Promise.resolve({ data: [] as Array<{ event_id: string; phase: string; start_date: string; end_date: string }> }),
    shell.supabase
      .from("event_recovery")
      .select("event_id, recovery_days, end_date, medical_guidance, recommendations, status, events(name)")
      .eq("user_id", shell.user.id)
      .in("status", ["active", "pending_checkin"])
      .gte("end_date", today)
      .order("end_date")
      .limit(1)
      .maybeSingle(),
    eventIds.length
      ? shell.supabase
        .from("event_preparation")
        .select("event_id, checklist, race_day_plan, fueling_plan")
        .eq("user_id", shell.user.id)
        .in("event_id", eventIds)
      : Promise.resolve({ data: [] as Array<{ event_id: string; checklist: unknown; race_day_plan: unknown; fueling_plan: unknown }> }),
  ]);
  const phaseByEvent = new Map((phases ?? []).map((row) => [row.event_id, row.phase]));
  const prepByEvent = new Map((prepRows ?? []).map((row) => [row.event_id, row]));

  let todayWorkoutRows = todayWorkouts.data ?? [];
  let weekWorkoutRows = weekWorkouts.data ?? [];

  // Heal race sessions that floated onto later days after the event finished.
  if (activeRecovery?.event_id) {
    const { data: completedEvent } = await shell.supabase
      .from("events")
      .select("id, starts_on, status")
      .eq("id", activeRecovery.event_id)
      .eq("owner_user_id", shell.user.id)
      .maybeSingle();
    if (completedEvent) {
      const { data: healed } = await shell.supabase
        .from("workouts")
        .update({
          status: "completed",
          scheduled_date: completedEvent.starts_on,
          why_text: "Event completed — race session marked done.",
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", shell.user.id)
        .eq("event_id", completedEvent.id)
        .eq("is_event_session", true)
        .neq("status", "completed")
        .is("deleted_at", null)
        .select("id");
      if ((healed ?? []).length) {
        const [healedToday, healedWeek] = await Promise.all([
          shell.supabase
            .from("workouts")
            .select("id, sport, title, duration_min, intensity, objective, why_text, status, importance, expected_load, data_origin, is_event_session, workout_exercises(exercise_library(slug, live_supported))")
            .eq("user_id", shell.user.id)
            .eq("scheduled_date", today)
            .is("deleted_at", null)
            .order("importance"),
          shell.supabase
            .from("workouts")
            .select("id, scheduled_date, sport, title, duration_min, status, is_event_session")
            .eq("user_id", shell.user.id)
            .gte("scheduled_date", today)
            .lte("scheduled_date", weekEnd)
            .is("deleted_at", null)
            .order("scheduled_date"),
        ]);
        todayWorkoutRows = healedToday.data ?? [];
        weekWorkoutRows = healedWeek.data ?? [];
      }
    }
  }

  const { buildRacePrepSnapshot, prepWindowOpen } = await import("@/services/events/race-prep");
  const { pickDominantEvent } = await import("@/services/events/policy");
  const mappedEvents = (events.data ?? []).map((row) => {
    const localStartsOn = localDateFromStart(row.starts_at, row.starts_on, row.timezone || shell.timeZone);
    const prep = prepByEvent.get(row.id);
    const checklist = Array.isArray(prep?.checklist) ? prep?.checklist as Array<{ id: string; label: string; section: "prepare" | "fuel" | "race_day" | "recover"; done: boolean }> : null;
    const raceDayPlan = prep?.race_day_plan && typeof prep.race_day_plan === "object"
      ? prep.race_day_plan as { timeline?: Array<{ id: string; label: string; at: string | null; offsetMin: number | null; done: boolean }> }
      : {};
    const fuelingPlan = prep?.fueling_plan && typeof prep.fueling_plan === "object"
      ? prep.fueling_plan as { slots?: Array<{ id: "day_before" | "race_morning" | "during" | "after"; title: string; suggestions: string[]; tried: string[] }> }
      : {};
    const snap = buildRacePrepSnapshot({
      event: {
        id: row.id,
        name: row.name,
        startsOn: row.starts_on,
        endsOn: row.ends_on,
        localStartsOn,
        priority: (row.priority as "primary" | "secondary" | "practice") || "primary",
        discipline: row.discipline || row.event_type || "other",
        distanceM: row.distance_m == null ? null : Number(row.distance_m),
        swimM: row.swim_m == null ? null : Number(row.swim_m),
        bikeM: row.bike_m == null ? null : Number(row.bike_m),
        runM: row.run_m == null ? null : Number(row.run_m),
        templateSlug: row.template_slug,
        timezone: row.timezone || shell.timeZone,
        startsAt: row.starts_at,
      },
      today,
      checklist,
      timeline: raceDayPlan.timeline ?? null,
      fuel: fuelingPlan.slots ?? null,
    });
    const open = prepWindowOpen({
      today,
      eventDate: localStartsOn,
      priority: (row.priority as "primary" | "secondary" | "practice") || "primary",
      discipline: row.discipline || row.event_type || "other",
      distanceM: row.distance_m == null ? null : Number(row.distance_m),
      templateSlug: row.template_slug,
    });
    return {
      ...row,
      localStartsOn,
      days: daysUntil(localStartsOn, today),
      phase: phaseByEvent.get(row.id) ?? null,
      racePrep: open ? snap : null,
    };
  });
  const homePolicyEvents: PolicyEvent[] = mappedEvents.map((row) => ({
    id: row.id,
    name: row.name,
    startsOn: row.localStartsOn,
    endsOn: row.ends_on,
    priority: row.priority === "secondary" || row.priority === "practice" ? row.priority : "primary",
    discipline: row.discipline || row.event_type || "other",
  }));
  todayWorkoutRows = todayWorkoutRows.filter((row) => keepScheduledWorkout(row, homePolicyEvents, today));
  weekWorkoutRows = weekWorkoutRows.filter((row) => keepScheduledWorkout(row, homePolicyEvents));
  const dominant = pickDominantEvent(
    mappedEvents
      .filter((row) => row.racePrep)
      .map((row) => ({
        id: row.id,
        name: row.name,
        startsOn: row.starts_on,
        priority: (row.priority as "primary" | "secondary" | "practice") || "primary",
        discipline: row.discipline || row.event_type || "other",
      })),
  );
  const racePrepEvent = mappedEvents.find((row) => row.id === dominant?.id) ?? mappedEvents.find((row) => row.racePrep) ?? null;
  const recoveryEvent = activeRecovery
    ? {
      eventId: activeRecovery.event_id,
      eventName: (Array.isArray(activeRecovery.events) ? activeRecovery.events[0]?.name : (activeRecovery.events as { name?: string } | null)?.name) || "Recent event",
      recoveryDays: activeRecovery.recovery_days,
      endDate: activeRecovery.end_date,
      medicalGuidance: activeRecovery.medical_guidance || undefined,
      recommendations: Array.isArray(activeRecovery.recommendations)
        ? activeRecovery.recommendations as Array<{ title: string; detail: string }>
        : [],
    }
    : null;

  const goalRelation = primaryGoalRow.data?.goals;
  const goalRow = Array.isArray(goalRelation) ? goalRelation[0] : goalRelation;
  const primaryGoal = goalRow && typeof goalRow === "object"
    ? {
      slug: typeof (goalRow as { slug?: string }).slug === "string" ? (goalRow as { slug: string }).slug : "general_hybrid",
      name: typeof (goalRow as { name?: string }).name === "string"
        ? (goalRow as { name: string }).name
        : "General hybrid",
    }
    : { slug: "general_hybrid", name: "General hybrid" };

  const primaryEvent = mappedEvents.find((row) => row.priority === "primary")
    ?? mappedEvents[0]
    ?? null;

  const todayActivityRollup = partitionDayActivities(
    todayExternalActivities,
    todayWorkoutRows.map((row) => ({
      id: row.id,
      sport: row.sport,
      scheduledDate: today,
      title: row.title,
      durationMin: row.duration_min == null ? null : Number(row.duration_min),
      status: row.status ?? "planned",
    })),
  );

  return {
    ...shell,
    today,
    hour: hourInTimeZone(shell.timeZone),
    todayWorkouts: todayWorkoutRows,
    weekWorkouts: weekWorkoutRows,
    weekEnd,
    readiness: readiness.data,
    scores: [...latestScores.values()],
    events: mappedEvents,
    event: primaryEvent,
    racePrepEvent,
    insight: insight.data,
    conflicts: conflicts.data ?? [],
    loads: loads.data ?? [],
    plan: recommendation.data,
    whoop,
    garmin,
    strava,
    primaryGoal,
    recovery: recoveryEvent,
    todayExtras: todayActivityRollup.extras,
    todayWorkoutCalories: todayActivityRollup.workoutCaloriesBurned,
    todayActivityCount: todayActivityRollup.activities.length,
  };
}

function severityOf(value: unknown): "mild" | "moderate" | "severe" {
  return value === "moderate" || value === "severe" ? value : "mild";
}

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function dateValue(value: unknown): string {
  const text = textValue(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : "";
}

function numberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function numberText(value: unknown): string {
  const parsed = numberValue(value);
  return parsed == null ? "" : String(parsed);
}

function joinedSlug(value: unknown): string {
  if (Array.isArray(value)) return joinedSlug(value[0]);
  if (value && typeof value === "object" && "slug" in value) {
    const slug = (value as { slug?: unknown }).slug;
    return typeof slug === "string" ? slug : "";
  }
  return "";
}

export async function loadOnboardingDraft(): Promise<OnboardingDraft> {
  const { supabase, user } = await requireUser();
  const draft = blankOnboardingDraft();
  const [{ data: profile }, { data: athlete }, { data: sports }, { data: goals }, { data: injuries }, { data: events }, { data: prefs }] = await Promise.all([
    supabase.from("profiles").select("full_name, date_of_birth, sex, onboarding_completed").eq("id", user.id).maybeSingle(),
    supabase.from("athlete_profiles").select("height_cm, weight_kg, body_fat_pct, experience_level, minutes_per_day, max_session_minutes, preferred_days, preferred_rest_days, multiple_sessions_per_day, gym_access, pool_access, bike_access, gym_attendance_per_week, reported_5k_seconds, reported_10k_seconds, reported_half_seconds, reported_marathon_seconds, weekly_run_km, ftp_watts, weekly_bike_km, swim_100m_seconds, swim_400m_seconds, weekly_swim_m, squat_kg, bench_kg, deadlift_kg").eq("user_id", user.id).maybeSingle(),
    supabase.from("athlete_sports").select("is_primary, experience_level, target_sessions_per_week, frequency_mode, preferred_days, strict_availability, sports(slug)").eq("user_id", user.id),
    supabase.from("athlete_goals").select("is_primary, custom_label, goals(slug)").eq("user_id", user.id),
    supabase.from("injuries").select("status, body_area, description, exercises_to_avoid, severity, red_flag").eq("user_id", user.id).eq("status", "current"),
    supabase.from("events").select("id, name, event_type, starts_on, distance_m, goal_time_seconds, description").eq("owner_user_id", user.id).is("deleted_at", null).order("starts_on"),
    supabase.from("athlete_preferences").select("dietary_pattern, allergies, nutrition_mode, scheduling_mode, sport_priority_mode, assessment_path, health_data_consent").eq("user_id", user.id).maybeSingle(),
  ]);
  const knownSports = new Set<string>(sportSlugs);
  const sportRows = (sports ?? []).flatMap((row) => {
    const slug = joinedSlug(row.sports);
    if (!knownSports.has(slug)) return [];
    const mode = row.frequency_mode === "fixed" || row.frequency_mode === "adaptive" || row.frequency_mode === "flexible"
      ? row.frequency_mode
      : "flexible";
    const sportExperience = row.experience_level === "beginner" || row.experience_level === "intermediate" || row.experience_level === "advanced" || row.experience_level === "elite"
      ? row.experience_level
      : "intermediate";
    const preferredDays = (Array.isArray(row.preferred_days) ? row.preferred_days as unknown[] : []).flatMap((day) => {
      const index = typeof day === "number" ? day : Number(day);
      return Number.isInteger(index) && index >= 0 && index <= 6 ? [index] : [];
    });
    return [{
      slug,
      primary: Boolean(row.is_primary),
      frequency: {
        sport: slug,
        sessionsPerWeek: numberValue(row.target_sessions_per_week),
        mode,
        experience: sportExperience,
        preferredDays: preferredDays.length ? preferredDays : null,
        strictAvailability: Boolean(row.strict_availability),
      },
    }];
  }).sort((a, b) => Number(b.primary) - Number(a.primary));
  const hasTriathlon = sportRows.some((row) => row.slug === "triathlon");
  const selectedSports = (hasTriathlon
    ? sportRows.filter((row) => row.slug === "triathlon" || !["running", "cycling", "swimming"].includes(row.slug))
    : sportRows
  ).map((row) => row.slug as SportSlug);
  const knownGoals = new Set<string>(goalOptions.map(([slug]) => slug));
  const goalRows = (goals ?? []).flatMap((row) => {
    const slug = joinedSlug(row.goals);
    if (!knownGoals.has(slug)) return [];
    const custom = textValue(row.custom_label);
    return [{ slug, primary: Boolean(row.is_primary), custom }];
  });
  const primaryGoal = goalRows.find((goal) => goal.primary)?.slug ?? goalRows[0]?.slug ?? "";
  const current = injuries ?? [];
  const severityRank = { mild: 0, moderate: 1, severe: 2 } as const;
  const severity = current.reduce<"mild" | "moderate" | "severe">((worst, injury) => {
    const next = severityOf(injury.severity);
    return severityRank[next] > severityRank[worst] ? next : worst;
  }, "mild");
  const event = (events ?? []).find((item) => item.description === "Training target created during onboarding.") ?? events?.[0] ?? null;
  const sex = profile?.sex === "female" || profile?.sex === "male" || profile?.sex === "other" || profile?.sex === "prefer_not_to_say"
    ? profile.sex
    : draft.sex;
  const experience = athlete?.experience_level === "beginner" || athlete?.experience_level === "advanced" || athlete?.experience_level === "elite" || athlete?.experience_level === "intermediate"
    ? athlete.experience_level
    : draft.experience;
  const preferred = (Array.isArray(athlete?.preferred_days) ? athlete.preferred_days as unknown[] : draft.preferredDays).flatMap((day) => {
    const index = typeof day === "number" ? day : Number(day);
    return Number.isInteger(index) && index >= 0 && index <= 6 ? [index] : [];
  });
  const preferredRest = (Array.isArray(athlete?.preferred_rest_days) ? athlete.preferred_rest_days as unknown[] : draft.preferredRestDays).flatMap((day) => {
    const index = typeof day === "number" ? day : Number(day);
    return Number.isInteger(index) && index >= 0 && index <= 6 ? [index] : [];
  });
  return {
    completed: profile?.onboarding_completed === true,
    fullName: textValue(profile?.full_name),
    dateOfBirth: dateValue(profile?.date_of_birth),
    sex,
    heightCm: numberText(athlete?.height_cm),
    weightKg: numberText(athlete?.weight_kg),
    bodyFat: numberText(athlete?.body_fat_pct),
    experience,
    sports: selectedSports,
    primaryGoal,
    goals: goalRows.map((goal) => goal.slug),
    customGoal: goalRows.find((goal) => goal.slug === "custom")?.custom ?? goalRows.find((goal) => goal.custom)?.custom ?? "",
    preferredDays: preferred.length ? [...new Set(preferred)].sort((a, b) => a - b) : [],
    minutesPerDay: numberText(athlete?.minutes_per_day) || draft.minutesPerDay,
    maxSessionMinutes: numberText(athlete?.max_session_minutes),
    multipleSessionsPerDay: typeof athlete?.multiple_sessions_per_day === "boolean" ? athlete.multiple_sessions_per_day : null,
    gymAccess: athlete?.gym_access ?? draft.gymAccess,
    poolAccess: athlete?.pool_access ?? draft.poolAccess,
    bikeAccess: athlete?.bike_access ?? draft.bikeAccess,
    gymAttendancePerWeek: numberValue(athlete?.gym_attendance_per_week),
    sportFrequencies: sportRows.map((row) => row.frequency),
    preferredRestDays: preferredRest.length ? [...new Set(preferredRest)].sort((a, b) => a - b) : [],
    injuryArea: current.map((injury) => injury.body_area).filter(Boolean).join(", "),
    injuryNote: current.map((injury) => textValue(injury.description)).filter(Boolean).join("\n"),
    avoid: [...new Set(current.flatMap((injury) => injury.exercises_to_avoid ?? []))].join(", "),
    severity,
    redFlag: current.some((injury) => injury.red_flag),
    training: Boolean(event),
    eventId: event?.id ?? null,
    eventName: textValue(event?.name),
    eventType: textValue(event?.event_type) || "race",
    eventDate: dateValue(event?.starts_on),
    distanceM: numberText(event?.distance_m),
    goalTimeSeconds: numberValue(event?.goal_time_seconds),
    benchmarks: {
      fiveKSeconds: numberValue(athlete?.reported_5k_seconds),
      tenKSeconds: numberValue(athlete?.reported_10k_seconds),
      halfSeconds: numberValue(athlete?.reported_half_seconds),
      marathonSeconds: numberValue(athlete?.reported_marathon_seconds),
      weeklyRunKm: numberValue(athlete?.weekly_run_km),
      ftpWatts: numberValue(athlete?.ftp_watts),
      weeklyBikeKm: numberValue(athlete?.weekly_bike_km),
      swim100Seconds: numberValue(athlete?.swim_100m_seconds),
      swim400Seconds: numberValue(athlete?.swim_400m_seconds),
      weeklySwimM: numberValue(athlete?.weekly_swim_m),
      squatKg: numberValue(athlete?.squat_kg),
      benchKg: numberValue(athlete?.bench_kg),
      deadliftKg: numberValue(athlete?.deadlift_kg),
    },
    preferences: {
      dietaryPattern:
        prefs?.dietary_pattern === "halal"
        || prefs?.dietary_pattern === "vegetarian"
        || prefs?.dietary_pattern === "vegan"
        || prefs?.dietary_pattern === "pescatarian"
        || prefs?.dietary_pattern === "kosher"
        || prefs?.dietary_pattern === "custom"
        || prefs?.dietary_pattern === "none"
          ? prefs.dietary_pattern
          : draft.preferences.dietaryPattern,
      allergies: Array.isArray(prefs?.allergies) ? prefs.allergies.join(", ") : draft.preferences.allergies,
      nutritionMode: prefs?.nutrition_mode === "structured" ? "structured" : "flexible",
      schedulingMode: prefs?.scheduling_mode === "fixed" ? "fixed" : "adaptive",
      sportPriorityMode: prefs?.sport_priority_mode === "athlete_controlled" ? "athlete_controlled" : "ai_recommended",
      assessmentPath:
        prefs?.assessment_path === "self_report" || prefs?.assessment_path === "benchmark" || prefs?.assessment_path === "hybrid"
          ? prefs.assessment_path
          : draft.preferences.assessmentPath,
      healthDataConsent: Boolean(prefs?.health_data_consent),
    },
  };
}
