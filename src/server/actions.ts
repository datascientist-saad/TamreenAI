"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z, ZodError } from "zod";
import {
  adaptMissedSession,
  analyzeRun,
  isNoOpAdaptationChange,
  answerCoach,
  consistencyScore,
  cyclingScore,
  findConflicts,
  fitsDayCapacity,
  isPersonalRecord,
  maxSessionsPerDay,
  optimizeWeek,
  overallScore,
  recommendedWeeklyLoad,
  runningScore,
  scoreReadiness,
  sessionLoad,
  strengthScore,
  stretchLibrary,
  swimmingScore,
  type AthleteContext,
  type CatalogSport,
  type Intensity,
  type PlannedSession,
  type Sport,
} from "@/services/training/engine";
import { openAIConfigured, requestChatDraft } from "@/services/ai/openai";
import { planInputs, resolvePlan, type StoredSelections } from "@/services/ai/plan";
import { sportSlugs } from "@/lib/sports";
import { shiftIsoDate, todayInTimeZone } from "@/lib/utils";
import { classifyDate, localDateFromStart, type PolicyEvent } from "@/services/events/policy";
import { MIN_POSE_FRAMES } from "@/services/live/geometry";
import { LIVE_EXERCISES, POSE_MODEL_NAME, type ModelFormPayload } from "@/services/live/pose";
import { matchScheduleChanges, optimizeExplanation } from "@/services/training/schedule";
import { requireUser } from "./guard";

async function limit(action: string, maxCalls: number, windowSeconds: number) {
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase.rpc("consume_rate_limit", {
    action,
    max_calls: maxCalls,
    window_seconds: windowSeconds,
  });
  if (error || data !== true) {
    throw new Error("Too many requests. Wait a moment and try again.");
  }
  return { supabase, user };
}

type Database = Awaited<ReturnType<typeof requireUser>>["supabase"];

function isRedirect(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const digest = "digest" in error ? error.digest : undefined;
  if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) return true;
  return "cause" in error ? isRedirect(error.cause) : false;
}

function savedMessage(error: unknown, fallback: string) {
  if (isRedirect(error)) return "Your session expired. Sign in again, then save the plan.";
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    if (!issue) return fallback;
    const field = issue.path.join(".");
    return field ? `${field}: ${issue.message}` : issue.message;
  }
  if (
    error instanceof Error
    && error.message
    && !error.message.includes("Minified React error")
    && !error.message.includes("Server Components render")
  ) {
    return error.message;
  }
  return fallback;
}

function safeRevalidate(path: string, type?: "page" | "layout") {
  try {
    revalidatePath(path, type);
  } catch {
    // The plan is already stored. A cache refresh must not turn the save into a failed action.
  }
}

function refreshTraining() {
  safeRevalidate("/home");
  safeRevalidate("/plan");
  safeRevalidate("/calendar");
  safeRevalidate("/live");
  safeRevalidate("/conflicts");
}

/** Soft-delete a planned session that would collide with workouts_one_planned_title. */
async function clearPlannedWorkoutConflict(
  supabase: Database,
  userId: string,
  key: { date: string; sport: string; title: string },
) {
  const { error } = await supabase
    .from("workouts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("scheduled_date", key.date)
    .eq("sport", key.sport)
    .eq("title", key.title)
    .eq("status", "planned")
    .is("deleted_at", null);
  return error?.message ?? null;
}

function refreshProfile() {
  safeRevalidate("/profile", "layout");
  safeRevalidate("/home", "layout");
  safeRevalidate("/more");
}

const frequencyModeSchema = z.enum(["fixed", "flexible", "adaptive"]);
const experienceSchema = z.enum(["beginner", "intermediate", "advanced", "elite"]);

const onboardingSchema = z.object({
  fullName: z.string().trim().min(1).max(80),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sex: z.enum(["female", "male", "other", "prefer_not_to_say"]),
  heightCm: z.number().min(50).max(260),
  weightKg: z.number().min(20).max(400),
  bodyFat: z.number().min(2).max(70).nullable(),
  experience: experienceSchema,
  sports: z.array(z.enum(sportSlugs)).min(1),
  primaryGoal: z.string().min(1),
  goals: z.array(z.string()).min(1),
  customGoal: z.string().max(160).optional(),
  preferredDays: z.array(z.number().int().min(0).max(6)).min(1),
  minutesPerDay: z.number().int().min(15).max(360),
  maxSessionMinutes: z.number().int().min(15).max(360).nullable().optional(),
  multipleSessionsPerDay: z.boolean(),
  gymAccess: z.boolean(),
  poolAccess: z.boolean(),
  bikeAccess: z.boolean(),
  gymAttendancePerWeek: z.number().int().min(0).max(7).nullable().optional(),
  preferredRestDays: z.array(z.number().int().min(0).max(6)).optional(),
  sportFrequencies: z.array(z.object({
    sport: z.string().min(1),
    sessionsPerWeek: z.number().int().min(0).max(7).nullable(),
    mode: frequencyModeSchema.default("flexible"),
    experience: experienceSchema.optional(),
    preferredDays: z.array(z.number().int().min(0).max(6)).nullable().optional(),
    strictAvailability: z.boolean().optional(),
  })).optional(),
  injuries: z.array(z.object({
    status: z.enum(["current", "previous"]),
    bodyArea: z.string().min(1).max(80),
    description: z.string().max(400),
    avoid: z.array(z.string()).max(12),
    severity: z.enum(["mild", "moderate", "severe"]),
    redFlag: z.boolean(),
  })).max(12),
  eventId: z.string().uuid().nullable(),
  event: z.object({
    name: z.string().min(1).max(120),
    eventType: z.string().min(1).max(80),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    distanceM: z.number().positive().nullable(),
    goalTimeSeconds: z.number().int().positive().nullable(),
  }).nullable(),
  benchmarks: z.object({
    fiveKSeconds: z.number().int().positive().nullable(),
    tenKSeconds: z.number().int().positive().nullable(),
    halfSeconds: z.number().int().positive().nullable(),
    marathonSeconds: z.number().int().positive().nullable(),
    weeklyRunKm: z.number().nonnegative().nullable(),
    ftpWatts: z.number().int().positive().nullable(),
    weeklyBikeKm: z.number().nonnegative().nullable(),
    swim100Seconds: z.number().int().positive().nullable(),
    swim400Seconds: z.number().int().positive().nullable(),
    weeklySwimM: z.number().nonnegative().nullable(),
    squatKg: z.number().positive().nullable(),
    benchKg: z.number().positive().nullable(),
    deadliftKg: z.number().positive().nullable(),
  }),
  preferences: z.object({
    dietaryPattern: z.enum(["none", "halal", "vegetarian", "vegan", "pescatarian", "kosher", "custom"]).default("none"),
    allergies: z.array(z.string().max(60)).max(20).default([]),
    nutritionMode: z.enum(["flexible", "structured"]).default("flexible"),
    schedulingMode: z.enum(["adaptive", "fixed"]).default("adaptive"),
    sportPriorityMode: z.enum(["ai_recommended", "athlete_controlled"]).default("ai_recommended"),
    assessmentPath: z.enum(["self_report", "benchmark", "hybrid"]).default("hybrid"),
    healthDataConsent: z.boolean().default(false),
  }).default({
    dietaryPattern: "none",
    allergies: [],
    nutritionMode: "flexible",
    schedulingMode: "adaptive",
    sportPriorityMode: "ai_recommended",
    assessmentPath: "hybrid",
    healthDataConsent: false,
  }),
  activateImmediately: z.boolean().default(false),
});

function onboardingIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Check the form and try again.";
  const field = issue.path.join(".");
  const labels: Record<string, string> = {
    fullName: "Name",
    dateOfBirth: "Date of birth",
    heightCm: "Height",
    weightKg: "Weight",
    minutesPerDay: "Minutes per day",
    multipleSessionsPerDay: "Workouts per day",
    sports: "Sports",
    goals: "Goals",
    "event.name": "Event name",
    "event.date": "Event date",
    "event.distanceM": "Distance",
    "event.goalTimeSeconds": "Goal time",
  };
  const label = labels[field] ?? "That answer";
  return `${label} needs a correction. ${issue.message}`;
}

export async function saveOnboarding(input: z.infer<typeof onboardingSchema>) {
  try {
  const parsedResult = onboardingSchema.safeParse(input);
  if (!parsedResult.success) return { ok: false as const, message: onboardingIssue(parsedResult.error) };
  const parsed = parsedResult.data;
  const { supabase, user } = await limit("onboarding", 12, 3600);
  const [{ data: sports }, { data: goals }] = await Promise.all([
    supabase.from("sports").select("id, slug"),
    supabase.from("goals").select("id, slug"),
  ]);
  const sportId = new Map((sports ?? []).map((sport) => [sport.slug, sport.id]));
  const goalId = new Map((goals ?? []).map((goal) => [goal.slug, goal.id]));
  const missingSports = parsed.sports.filter((slug) => !sportId.has(slug));
  if (missingSports.length) {
    return { ok: false as const, message: `These sports are not in the catalog yet: ${missingSports.join(", ")}.` };
  }
  const selectedGoals = [...new Set([parsed.primaryGoal, ...parsed.goals])];
  const missingGoals = selectedGoals.filter((slug) => !goalId.has(slug));
  if (missingGoals.length) {
    return { ok: false as const, message: `These goals are not in the catalog yet: ${missingGoals.join(", ")}.` };
  }

  const [profileResult, athleteResult, sportWrite, goalWrite, injuryWrite, eventWrite] = await Promise.all([
    supabase.from("profiles").update({
      full_name: parsed.fullName,
      date_of_birth: parsed.dateOfBirth,
      sex: parsed.sex,
    }).eq("id", user.id),
    supabase.from("athlete_profiles").update({
      height_cm: parsed.heightCm,
      weight_kg: parsed.weightKg,
      body_fat_pct: parsed.bodyFat,
      experience_level: parsed.experience,
      days_available: parsed.preferredDays.length,
      minutes_per_day: parsed.minutesPerDay,
      max_session_minutes: parsed.maxSessionMinutes ?? null,
      multiple_sessions_per_day: parsed.multipleSessionsPerDay,
      preferred_days: parsed.preferredDays,
      preferred_rest_days: parsed.preferredRestDays ?? [],
      gym_access: parsed.gymAccess,
      pool_access: parsed.poolAccess,
      bike_access: parsed.bikeAccess,
      gym_attendance_per_week: parsed.gymAttendancePerWeek ?? null,
      reported_5k_seconds: parsed.benchmarks.fiveKSeconds,
      reported_10k_seconds: parsed.benchmarks.tenKSeconds,
      reported_half_seconds: parsed.benchmarks.halfSeconds,
      reported_marathon_seconds: parsed.benchmarks.marathonSeconds,
      weekly_run_km: parsed.benchmarks.weeklyRunKm,
      ftp_watts: parsed.benchmarks.ftpWatts,
      weekly_bike_km: parsed.benchmarks.weeklyBikeKm,
      swim_100m_seconds: parsed.benchmarks.swim100Seconds,
      swim_400m_seconds: parsed.benchmarks.swim400Seconds,
      weekly_swim_m: parsed.benchmarks.weeklySwimM,
      squat_kg: parsed.benchmarks.squatKg,
      bench_kg: parsed.benchmarks.benchKg,
      deadlift_kg: parsed.benchmarks.deadliftKg,
    }).eq("user_id", user.id),
    (async () => {
      const { error: clearError } = await supabase.from("athlete_sports").delete().eq("user_id", user.id);
      if (clearError) return clearError.message;
      const frequencyBySport = new Map((parsed.sportFrequencies ?? []).map((row) => [row.sport, row]));
      const selected = new Set(parsed.sports);
      const frequencyOnly = (parsed.sportFrequencies ?? [])
        .map((row) => row.sport)
        .filter((slug) => sportId.has(slug) && !selected.has(slug as typeof parsed.sports[number]));
      // Persist expanded triathlon discipline frequencies as athlete_sports rows while keeping selected sports primary.
      const insertSlugs = [...parsed.sports, ...frequencyOnly.filter((slug) => ["running", "cycling", "swimming"].includes(slug))];
      const uniqueSlugs = [...new Set(insertSlugs)];
      const { error } = await supabase.from("athlete_sports").insert(uniqueSlugs.map((slug) => {
        const frequency = frequencyBySport.get(slug);
        return {
          user_id: user.id,
          sport_id: sportId.get(slug),
          is_primary: slug === parsed.sports[0],
          experience_level: frequency?.experience ?? parsed.experience,
          target_sessions_per_week: frequency?.sessionsPerWeek ?? null,
          frequency_mode: frequency?.mode ?? "flexible",
          preferred_days: frequency?.preferredDays ?? null,
          strict_availability: frequency?.strictAvailability ?? false,
        };
      }));
      return error?.message ?? null;
    })(),
    (async () => {
      const { error: clearError } = await supabase.from("athlete_goals").delete().eq("user_id", user.id);
      if (clearError) return clearError.message;
      const goalRows = selectedGoals.flatMap((slug) => {
        const id = goalId.get(slug);
        return id ? [{
          user_id: user.id,
          goal_id: id,
          is_primary: slug === parsed.primaryGoal,
          custom_label: slug === "custom" ? parsed.customGoal ?? "Custom goal" : null,
        }] : [];
      });
      if (!goalRows.length) return null;
      const { error } = await supabase.from("athlete_goals").insert(goalRows);
      return error?.message ?? null;
    })(),
    (async () => {
      const { error: clearError } = await supabase.from("injuries").delete().eq("user_id", user.id).eq("status", "current");
      if (clearError) return clearError.message;
      if (!parsed.injuries.length) return null;
      const { error } = await supabase.from("injuries").insert(parsed.injuries.map((injury) => ({
        user_id: user.id,
        status: injury.status,
        body_area: injury.bodyArea,
        description: injury.description,
        exercises_to_avoid: injury.avoid,
        severity: injury.severity,
        red_flag: injury.redFlag || injury.severity === "severe",
      })));
      return error?.message ?? null;
    })(),
    (async () => {
      if (!parsed.event) {
        if (parsed.eventId) {
          const { error } = await supabase.from("events").update({ deleted_at: new Date().toISOString() }).eq("id", parsed.eventId).eq("owner_user_id", user.id);
          if (error) return error.message;
        }
        const { error } = await supabase.from("events").delete().eq("owner_user_id", user.id).eq("description", "Training target created during onboarding.");
        return error?.message ?? null;
      }
      if (parsed.eventId) {
        const { data, error } = await supabase.from("events").update({
          name: parsed.event.name,
          event_type: parsed.event.eventType,
          discipline: parsed.event.eventType,
          starts_on: parsed.event.date,
          distance_m: parsed.event.distanceM,
          goal_time_seconds: parsed.event.goalTimeSeconds,
          deleted_at: null,
        }).eq("id", parsed.eventId).eq("owner_user_id", user.id).select("id");
        if (error) return error.message;
        if (data?.length) return null;
      }
      const { error: clearEventError } = await supabase.from("events").delete().eq("owner_user_id", user.id).eq("description", "Training target created during onboarding.");
      if (clearEventError) return clearEventError.message;
      const { error } = await supabase.from("events").insert({
        owner_user_id: user.id,
        name: parsed.event.name,
        event_type: parsed.event.eventType,
        discipline: parsed.event.eventType,
        starts_on: parsed.event.date,
        distance_m: parsed.event.distanceM,
        goal_time_seconds: parsed.event.goalTimeSeconds,
        description: "Training target created during onboarding.",
      });
      return error?.message ?? null;
    })(),
  ]);
  const profileMessage = profileResult.error?.message ?? athleteResult.error?.message ?? sportWrite ?? goalWrite ?? injuryWrite ?? eventWrite;
  if (profileMessage) return { ok: false as const, message: profileMessage };

  const prefs = parsed.preferences;
  const { error: prefsError } = await supabase.from("athlete_preferences").upsert({
    user_id: user.id,
    dietary_pattern: prefs.dietaryPattern,
    allergies: prefs.allergies,
    nutrition_mode: prefs.nutritionMode,
    scheduling_mode: prefs.schedulingMode,
    sport_priority_mode: prefs.sportPriorityMode,
    assessment_path: prefs.assessmentPath,
    health_data_consent: prefs.healthDataConsent,
    health_data_consent_at: prefs.healthDataConsent ? new Date().toISOString() : null,
  });
  if (prefsError) return { ok: false as const, message: prefsError.message };

  const { data: existingProfile } = await supabase.from("profiles").select("onboarding_completed").eq("id", user.id).maybeSingle();
  const activateNow = parsed.activateImmediately || Boolean(existingProfile?.onboarding_completed);
  const written = await writePlan(supabase, user.id, {
    status: activateNow ? "active" : "draft",
    archiveActive: activateNow,
  });
  if (!written.ok) return written;

  if (activateNow) {
    const { error: doneError } = await supabase.from("profiles").update({ onboarding_completed: true }).eq("id", user.id);
    if (doneError) return { ok: false as const, message: doneError.message };
  }

  safeRevalidate("/home");
  safeRevalidate("/plan");
  safeRevalidate("/onboarding");
  safeRevalidate("/nutrition");
  safeRevalidate("/health");
  return { ok: true as const, needsConfirmation: !activateNow };
  } catch (error) {
    return { ok: false as const, message: savedMessage(error, "The plan could not be saved.") };
  }
}

async function contextFor(userId: string, supabase: Awaited<ReturnType<typeof requireUser>>["supabase"]): Promise<AthleteContext> {
  return (await loadPlanningContext(userId, supabase)).ctx;
}

async function loadPlanningContext(userId: string, supabase: Awaited<ReturnType<typeof requireUser>>["supabase"]): Promise<{ ctx: AthleteContext; selections: StoredSelections }> {
  const eventLookback = shiftIsoDate(new Date().toISOString().slice(0, 10), -2);
  const [{ data: profile }, { data: athlete }, { data: sports }, { data: goals }, { data: injuries }, { data: eventRows }] = await Promise.all([
    supabase.from("profiles").select("sex").eq("id", userId).single(),
    supabase.from("athlete_profiles").select("*").eq("user_id", userId).single(),
    supabase.from("athlete_sports").select("experience_level, target_sessions_per_week, frequency_mode, preferred_days, strict_availability, sports(slug)").eq("user_id", userId),
    supabase.from("athlete_goals").select("is_primary, custom_label, goals(slug)").eq("user_id", userId),
    supabase.from("injuries").select("body_area, exercises_to_avoid, red_flag, status").eq("user_id", userId),
    supabase
      .from("events")
      .select("id, name, starts_on, starts_at, ends_on, timezone, distance_m, swim_m, bike_m, run_m, goal_time_seconds, priority, status, discipline, event_type, course")
      .eq("owner_user_id", userId)
      .is("deleted_at", null)
      .neq("status", "cancelled")
      .or(`starts_on.gte.${eventLookback},ends_on.gte.${eventLookback}`)
      .order("starts_on")
      .limit(24),
  ]);
  const sportRows = (sports ?? []).flatMap((row) => {
    const joined = row.sports as { slug?: string } | { slug?: string }[] | null;
    const slug = Array.isArray(joined) ? joined[0]?.slug : joined?.slug;
    if (!slug) return [];
    const mode = row.frequency_mode === "fixed" || row.frequency_mode === "adaptive" || row.frequency_mode === "flexible"
      ? row.frequency_mode
      : "flexible";
    const experience = row.experience_level === "beginner" || row.experience_level === "intermediate" || row.experience_level === "advanced" || row.experience_level === "elite"
      ? row.experience_level
      : undefined;
    const preferredDays = Array.isArray(row.preferred_days)
      ? (row.preferred_days as unknown[]).flatMap((day) => {
        const index = typeof day === "number" ? day : Number(day);
        return Number.isInteger(index) && index >= 0 && index <= 6 ? [index] : [];
      })
      : null;
    return [{
      slug: slug as CatalogSport,
      frequency: {
        sport: slug,
        sessionsPerWeek: typeof row.target_sessions_per_week === "number" ? row.target_sessions_per_week : null,
        mode,
        preferredDays,
        strictAvailability: Boolean(row.strict_availability),
        experience,
      },
    }];
  });
  const hasTriathlon = sportRows.some((row) => row.slug === "triathlon");
  // Keep triathlon as the selected sport; discipline rows exist only to store frequency prefs.
  const sportSlugs = (hasTriathlon
    ? sportRows.filter((row) => row.slug === "triathlon" || !["running", "cycling", "swimming"].includes(row.slug))
    : sportRows
  ).map((row) => row.slug);
  const goalRows = (goals ?? []).map((row) => {
    const joined = row.goals as { slug?: string } | { slug?: string }[] | null;
    const slug = Array.isArray(joined) ? joined[0]?.slug : joined?.slug;
    const customLabel = typeof row.custom_label === "string" && row.custom_label.trim() ? row.custom_label.trim() : null;
    return { slug: slug ?? "general_hybrid", primary: Boolean(row.is_primary), customLabel };
  });
  const primary = goalRows.find((goal) => goal.primary)?.slug ?? goalRows[0]?.slug ?? "general_hybrid";
  const current = (injuries ?? []).filter((injury) => injury.status === "current");
  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const avoidExercises = current.flatMap((injury) => injury.exercises_to_avoid ?? []);
  const injuryAreas = current.map((injury) => injury.body_area);
  const redFlag = current.some((injury) => injury.red_flag);
  const { pickAnchorEvent, toPlanningEvents } = await import("@/services/events/multi-event");
  const planningEvents = toPlanningEvents(eventRows ?? [], today, athlete?.timezone);
  const anchor = pickAnchorEvent(planningEvents);
  const preferredRestDays = Array.isArray(athlete?.preferred_rest_days)
    ? (athlete.preferred_rest_days as unknown[]).flatMap((day) => {
      const index = typeof day === "number" ? day : Number(day);
      return Number.isInteger(index) && index >= 0 && index <= 6 ? [index] : [];
    })
    : [];
  const ctx: AthleteContext = {
    startDate: today,
    sports: sportSlugs.length ? sportSlugs : sportRows.map((row) => row.slug),
    primaryGoal: primary,
    goals: goalRows.map((goal) => goal.slug),
    experience: athlete?.experience_level ?? "intermediate",
    preferredDays: athlete?.preferred_days ?? [1, 2, 3, 4, 5, 6],
    minutesPerDay: athlete?.minutes_per_day ?? 60,
    maxSessionMinutes: typeof athlete?.max_session_minutes === "number" ? athlete.max_session_minutes : null,
    multipleSessionsPerDay: athlete?.multiple_sessions_per_day === true,
    gymAttendancePerWeek: typeof athlete?.gym_attendance_per_week === "number" ? athlete.gym_attendance_per_week : null,
    sportFrequencies: sportRows.map((row) => row.frequency),
    preferredRestDays,
    gymAccess: athlete?.gym_access ?? true,
    poolAccess: athlete?.pool_access ?? false,
    bikeAccess: athlete?.bike_access ?? false,
    eventDate: anchor?.startsOn ?? null,
    eventName: anchor?.name ?? null,
    events: planningEvents,
    avoidExercises,
    currentInjuryAreas: injuryAreas,
    redFlag,
    weightKg: athlete?.weight_kg ?? null,
    sex: profile?.sex ?? null,
    reported: {
      fiveKSeconds: athlete?.reported_5k_seconds,
      tenKSeconds: athlete?.reported_10k_seconds,
      ftpWatts: athlete?.ftp_watts,
      swim100Seconds: athlete?.swim_100m_seconds,
      squatKg: athlete?.squat_kg,
      benchKg: athlete?.bench_kg,
      deadliftKg: athlete?.deadlift_kg,
    },
  };
  const customGoal = goalRows.find((goal) => goal.slug === "custom")?.customLabel ?? goalRows.find((goal) => goal.customLabel)?.customLabel ?? null;
  const selections: StoredSelections = {
    sports: ctx.sports,
    primaryGoal: ctx.primaryGoal,
    goals: ctx.goals,
    customGoal,
    experience: ctx.experience,
    preferredDays: ctx.preferredDays,
    minutesPerDay: ctx.minutesPerDay,
    multipleSessionsPerDay: ctx.multipleSessionsPerDay === true,
    gymAccess: ctx.gymAccess,
    poolAccess: ctx.poolAccess,
    bikeAccess: ctx.bikeAccess,
    eventName: ctx.eventName,
    eventDate: ctx.eventDate,
    eventDistanceM: finiteNumber(anchor?.distanceM),
    goalTimeSeconds: finiteNumber(anchor?.goalTimeSeconds),
    events: planningEvents.map((event) => ({
      id: event.id,
      name: event.name,
      startsOn: event.startsOn,
      priority: event.priority,
      discipline: event.discipline,
      distanceM: event.distanceM,
      swimM: event.swimM,
      bikeM: event.bikeM,
      runM: event.runM,
    })),
    avoidExercises,
    injuryAreas,
    redFlag,
    sex: ctx.sex,
    benchmarks: {
      fiveKSeconds: finiteNumber(athlete?.reported_5k_seconds),
      tenKSeconds: finiteNumber(athlete?.reported_10k_seconds),
      halfSeconds: finiteNumber(athlete?.reported_half_seconds),
      marathonSeconds: finiteNumber(athlete?.reported_marathon_seconds),
      weeklyRunKm: finiteNumber(athlete?.weekly_run_km),
      ftpWatts: finiteNumber(athlete?.ftp_watts),
      weeklyBikeKm: finiteNumber(athlete?.weekly_bike_km),
      swim100Seconds: finiteNumber(athlete?.swim_100m_seconds),
      swim400Seconds: finiteNumber(athlete?.swim_400m_seconds),
      weeklySwimM: finiteNumber(athlete?.weekly_swim_m),
      squatKg: finiteNumber(athlete?.squat_kg),
      benchKg: finiteNumber(athlete?.bench_kg),
      deadliftKg: finiteNumber(athlete?.deadlift_kg),
      weightKg: finiteNumber(athlete?.weight_kg),
    },
  };
  return { ctx, selections };
}

function persistedEventId(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null;
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

async function writePlan(supabase: Database, userId: string, options: { status?: "draft" | "active"; archiveActive?: boolean } = {}) {
  const planStatus = options.status ?? "active";
  const archiveActive = options.archiveActive ?? planStatus === "active";
  const [{ ctx, selections }, { data: library, error: libraryError }] = await Promise.all([
    loadPlanningContext(userId, supabase),
    supabase.from("exercise_library").select("id, slug, name"),
  ]);
  if (libraryError) return { ok: false as const, message: libraryError.message };
  const exerciseMap = new Map<string, { slug: string; name: string }>();
  for (const exercise of library ?? []) {
    if (exercise.slug && exercise.name) exerciseMap.set(exercise.slug, { slug: exercise.slug, name: exercise.name });
  }
  for (const stretch of stretchLibrary()) {
    if (!exerciseMap.has(stretch.slug)) exerciseMap.set(stretch.slug, stretch);
  }
  const exercises = [...exerciseMap.values()];
  let resolved;
  try {
    resolved = await resolvePlan({
      ctx,
      selections,
      exercises,
      complete: openAIConfigured()
        ? async (repair) => {
          try {
            return await requestChatDraft(ctx, selections, exercises, repair);
          } catch (error) {
            const message = error instanceof Error ? error.message : "Plan generation failed.";
            console.error(message.replace(/sk-[A-Za-z0-9_-]+/g, "sk-redacted").slice(0, 300));
            throw error;
          }
        }
        : null,
    });
  } catch (error) {
    return { ok: false as const, message: savedMessage(error, "The plan could not be rebuilt.") };
  }
  const plan = resolved.plan;
  const today = ctx.startDate;
  if (archiveActive) {
    const { error: archiveError } = await supabase.from("training_plans").update({ status: "archived" }).eq("user_id", userId).eq("status", "active");
    if (archiveError) return { ok: false as const, message: archiveError.message };
  }
  const { error: clearDraftError } = await supabase.from("training_plans").update({ status: "archived" }).eq("user_id", userId).eq("status", "draft");
  if (clearDraftError) return { ok: false as const, message: clearDraftError.message };
  // Clear every future non-completed session, including ones marked "moved".
  // Leaving moved leftovers after a rebuild stacks them on top of the new plan
  // and can exceed onboarding minutes and the two-workouts-per-day cap.
  const { error: clearError } = await supabase
    .from("workouts")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", userId)
    .in("status", ["planned", "moved", "skipped", "missed"])
    .gte("scheduled_date", today)
    .is("deleted_at", null);
  if (clearError) return { ok: false as const, message: clearError.message };

  const { data: created, error } = await supabase.from("training_plans").insert({
    user_id: userId,
    name: plan.name,
    status: planStatus,
    start_date: plan.startDate,
    end_date: plan.endDate,
    primary_goal_slug: ctx.primaryGoal,
    inputs: planInputs(selections, resolved.source),
    explanation: plan.explanation,
  }).select("id").single();
  if (error || !created) return { ok: false as const, message: error?.message ?? "Plan was not saved." };

  const { data: blocks, error: blockError } = await supabase.from("training_blocks").insert(plan.blocks.map((block) => ({
    plan_id: created.id,
    user_id: userId,
    phase: block.phase,
    name: block.name,
    start_date: block.startDate,
    end_date: block.endDate,
    focus: block.focus,
    sort_order: block.sortOrder,
  }))).select("id, phase, start_date, end_date");
  if (blockError) return { ok: false as const, message: blockError.message };

  const blockId = (date: string) => (blocks ?? []).find((block) => date >= block.start_date && date <= block.end_date)?.id ?? null;
  const exerciseId = new Map((library ?? []).map((exercise) => [exercise.slug, exercise.id]));
  const seenSessions = new Set<string>();
  const sessions = plan.sessions.filter((session) => {
    const key = `${session.date}|${session.sport}|${session.title}`;
    if (seenSessions.has(key)) return false;
    seenSessions.add(key);
    return true;
  });
  if (!sessions.length) return { ok: false as const, message: "Choose at least one day you can train." };
  const workoutRows = sessions.map((session, index) => {
    const structure = session.structure as {
      isEventSession?: boolean;
      eventId?: string;
      supportsEventIds?: string[];
    };
    const eventId = structure.isEventSession
      ? persistedEventId(structure.eventId ?? structure.supportsEventIds?.[0] ?? null)
      : null;
    return {
      plan_id: created.id,
      block_id: blockId(session.date),
      user_id: userId,
      scheduled_date: session.date,
      sport: session.sport,
      title: session.title,
      objective: session.objective,
      duration_min: session.durationMin,
      intensity: session.intensity,
      expected_load: session.expectedLoad,
      importance: session.importance,
      recovery_hours: session.recoveryHours,
      status: "planned",
      structure: { ...session.structure, clientKey: index },
      zones: session.zones,
      why_text: session.why,
      is_event_session: Boolean(structure.isEventSession),
      event_id: eventId,
    };
  });
  // Exact-key clear covers races where another request re-inserted planned rows
  // between the broad soft-delete above and this insert.
  for (const row of workoutRows) {
    const conflict = await clearPlannedWorkoutConflict(supabase, userId, {
      date: row.scheduled_date,
      sport: row.sport,
      title: row.title,
    });
    if (conflict) return { ok: false as const, message: conflict };
  }
  let { data: workouts, error: workoutError } = await supabase.from("workouts").insert(workoutRows).select("id, structure");
  if (workoutError?.message?.includes("workouts_one_planned_title")) {
    for (const row of workoutRows) {
      const conflict = await clearPlannedWorkoutConflict(supabase, userId, {
        date: row.scheduled_date,
        sport: row.sport,
        title: row.title,
      });
      if (conflict) return { ok: false as const, message: conflict };
    }
    ({ data: workouts, error: workoutError } = await supabase.from("workouts").insert(workoutRows).select("id, structure"));
  }
  if (workoutError) return { ok: false as const, message: workoutError.message };
  const byKey = new Map((workouts ?? []).map((workout) => [Number((workout.structure as { clientKey?: number }).clientKey), workout.id]));
  const exerciseRows = sessions.flatMap((session, index) => {
    const workoutId = byKey.get(index);
    if (!workoutId) return [];
    // Event sessions are competitions — no prescribed gym exercises.
    if ((session.structure as { isEventSession?: boolean }).isEventSession) return [];
    return session.exercises.map((exercise, sort) => ({
      workout_id: workoutId,
      exercise_id: exerciseId.get(exercise.slug) ?? null,
      sort_order: sort,
      set_count: exercise.sets,
      reps: exercise.reps,
      target_rpe: exercise.targetRpe,
      rest_seconds: exercise.restSeconds,
      tempo: exercise.tempo,
      technique: exercise.technique,
      why_text: exercise.why,
      notes: exercise.name,
    }));
  });
  if (exerciseRows.length) {
    const { error: exerciseError } = await supabase.from("workout_exercises").insert(exerciseRows);
    if (exerciseError) return { ok: false as const, message: exerciseError.message };
  }
  const eventLinks = sessions.flatMap((session, index) => {
    const workoutId = byKey.get(index);
    if (!workoutId) return [];
    const structure = session.structure as {
      isEventSession?: boolean;
      eventId?: string;
      supportsEventIds?: string[];
      supportsEventNames?: string[];
    };
    const ids = (structure.isEventSession && structure.eventId
      ? [structure.eventId]
      : Array.isArray(structure.supportsEventIds)
        ? structure.supportsEventIds
        : []).flatMap((eventId) => {
      const id = persistedEventId(eventId);
      return id ? [id] : [];
    });
    return ids.map((eventId, order) => ({
      workout_id: workoutId,
      event_id: eventId,
      user_id: userId,
      contribution: structure.isEventSession ? "primary" : order === 0 ? "primary" : "shared",
      rationale: structure.isEventSession
        ? "Event day competition session"
        : Array.isArray(structure.supportsEventNames)
          ? `Supports ${structure.supportsEventNames.join(", ")}`
          : "Shared multi-event stimulus",
    }));
  });
  if (eventLinks.length) {
    const { error: linkError } = await supabase.from("session_event_links").insert(eventLinks);
    if (linkError) console.error("session_event_links", linkError.message);
  }

  const conflicts = findConflicts(plan.sessions);
  await Promise.all([
    conflicts.length
      ? supabase.from("training_conflicts").insert(conflicts.slice(0, 12).map((conflict) => ({
        user_id: userId,
        workout_a_id: byKey.get(conflict.sessionA) ?? null,
        workout_b_id: byKey.get(conflict.sessionB) ?? null,
        severity: conflict.severity,
        title: conflict.title,
        explanation: conflict.explanation,
        recommendation: { factors: conflict.factors },
      })))
      : Promise.resolve(),
    supabase.from("notifications").insert({
      user_id: userId,
      kind: "plan",
      title: planStatus === "draft" ? "Plan preview ready" : "Training plan ready",
      body: plan.explanation.slice(0, 180),
      href: planStatus === "draft" ? "/onboarding/preview" : "/plan",
    }),
    supabase.from("plan_revisions").insert({
      user_id: userId,
      plan_id: created.id,
      reason: planStatus === "draft" ? "onboarding_preview" : "plan_generated",
      change_summary: plan.explanation.slice(0, 240),
      snapshot: { source: resolved.source, sessionCount: sessions.length },
      requires_approval: planStatus === "draft",
    }),
  ]);
  return { ok: true as const, recommendedLoad: recommendedWeeklyLoad(ctx), planId: created.id, status: planStatus };
}

export async function generatePlan(input: { multipleSessionsPerDay: boolean }) {
  try {
    const multipleSessionsPerDay = input?.multipleSessionsPerDay === true;
    const { supabase, user } = await limit("generate_plan", 8, 3600);
    const { error: preferenceError } = await supabase
      .from("athlete_profiles")
      .update({ multiple_sessions_per_day: multipleSessionsPerDay })
      .eq("user_id", user.id);
    if (preferenceError) return { ok: false as const, message: preferenceError.message };
    const written = await writePlan(supabase, user.id);
    if (!written.ok) return written;
    safeRevalidate("/home");
    safeRevalidate("/plan");
    return written;
  } catch (error) {
    return { ok: false as const, message: savedMessage(error, "The plan could not be rebuilt.") };
  }
}

export async function respondToRecommendation(id: string, accept: boolean) {
  const { supabase, user } = await limit("recommendation", 30, 3600);
  const { data: row } = await supabase.from("ai_recommendations").select("id, proposed_changes, status, kind").eq("id", id).eq("user_id", user.id).single();
  if (!row || row.status !== "pending") throw new Error("That proposal is no longer pending.");
  if (!accept) {
    await supabase.from("ai_recommendations").update({ status: "rejected" }).eq("id", id);
    await supabase.from("training_adaptations").update({ approval_status: "rejected" })
      .eq("user_id", user.id)
      .eq("recommendation_id", id)
      .eq("approval_status", "pending");
    revalidatePath("/home");
    return { ok: true };
  }
  if (row.kind === "event_edit" || row.kind === "event_create") {
    // Apply pending training_adaptations for this recommendation, then rebuild future plan.
    const { data: adaptations } = await supabase
      .from("training_adaptations")
      .select("id, adaptation_type, original_workout_id, proposed_workout, approval_status")
      .eq("user_id", user.id)
      .eq("recommendation_id", id)
      .eq("approval_status", "pending");
    for (const adaptation of adaptations ?? []) {
      const proposed = (adaptation.proposed_workout ?? {}) as {
        date?: string;
        title?: string;
        sport?: string;
        durationMin?: number;
        intensity?: string;
        why?: string;
        isEventSession?: boolean;
        eventId?: string;
      };
      if (
        (adaptation.adaptation_type === "reduce_volume"
          || adaptation.adaptation_type === "reduce_intensity"
          || adaptation.adaptation_type === "replace")
        && adaptation.original_workout_id
        && proposed.date
        && proposed.title
        && proposed.sport
        && proposed.durationMin
        && proposed.intensity
      ) {
        await supabase.from("workouts").update({
          title: proposed.title,
          sport: proposed.sport,
          duration_min: proposed.durationMin,
          intensity: proposed.intensity,
          expected_load: sessionLoad(proposed.durationMin, proposed.intensity as Intensity, proposed.sport as Sport),
          why_text: proposed.why ?? "Accepted event taper adjustment",
          updated_at: new Date().toISOString(),
        }).eq("id", adaptation.original_workout_id).eq("user_id", user.id).neq("status", "completed");
      } else if (adaptation.adaptation_type === "remove" && adaptation.original_workout_id) {
        await supabase.from("workouts").update({
          deleted_at: new Date().toISOString(),
          why_text: "Removed by accepted event adaptation",
          updated_at: new Date().toISOString(),
        }).eq("id", adaptation.original_workout_id).eq("user_id", user.id).neq("status", "completed");
      }
      await supabase.from("training_adaptations").update({
        approval_status: "applied",
        applied_at: new Date().toISOString(),
      }).eq("id", adaptation.id);
    }
    const written = await writePlan(supabase, user.id, { status: "active", archiveActive: true });
    if (!written.ok) throw new Error(written.message);
    await supabase.from("ai_recommendations").update({ status: "accepted" }).eq("id", id);
    await supabase.from("notifications").insert({
      user_id: user.id,
      kind: "plan_adjustment",
      title: "Event-aware plan updated",
      body: "Future sessions were adapted around your events. Completed workouts stayed unchanged.",
      href: "/plan",
    });
    revalidatePath("/home");
    revalidatePath("/plan");
    revalidatePath("/events");
    return { ok: true };
  }
  if (row.kind === "event_cancel") {
    await supabase.from("training_adaptations").update({
      approval_status: "applied",
      applied_at: new Date().toISOString(),
    }).eq("user_id", user.id).eq("recommendation_id", id).eq("approval_status", "pending");
    await supabase.from("ai_recommendations").update({ status: "accepted" }).eq("id", id);
    revalidatePath("/home");
    revalidatePath("/plan");
    revalidatePath("/events");
    return { ok: true };
  }
  const changes = (row.proposed_changes ?? []) as Array<{ date: string; title: string; sport: Sport; durationMin: number; intensity: Intensity; why?: string }>;
  let applied = 0;
  for (const change of changes) {
    if (isNoOpAdaptationChange(change)) continue;
    if (!change.sport || !change.date || !change.title || !change.durationMin || !change.intensity) continue;
    const conflict = await clearPlannedWorkoutConflict(supabase, user.id, {
      date: change.date,
      sport: change.sport,
      title: change.title,
    });
    if (conflict) throw new Error(conflict);
    const { error: insertError } = await supabase.from("workouts").insert({
      user_id: user.id,
      scheduled_date: change.date,
      sport: change.sport,
      title: change.title,
      objective: "Accepted plan adjustment",
      duration_min: change.durationMin,
      intensity: change.intensity,
      expected_load: sessionLoad(change.durationMin, change.intensity, change.sport),
      importance: "supporting",
      why_text: change.why,
      status: "planned",
    });
    if (insertError) throw new Error(insertError.message);
    applied += 1;
  }
  await supabase.from("ai_recommendations").update({ status: "accepted" }).eq("id", id);
  await supabase.from("notifications").insert({
    user_id: user.id,
    kind: "plan_adjustment",
    title: applied ? "Plan adjustment accepted" : "Plan left unchanged",
    body: applied
      ? "Tamreen added the sessions you accepted. The previous proposal was not applied silently."
      : "Nothing on the schedule needed to move. The proposal was closed without adding sessions.",
    href: "/plan",
  });
  revalidatePath("/home");
  revalidatePath("/plan");
  return { ok: true };
}

const setSchema = z.object({
  exerciseName: z.string().min(1),
  exerciseId: z.string().uuid().nullable(),
  reps: z.number().int().positive(),
  weightKg: z.number().nonnegative(),
  rpe: z.number().min(1).max(10).nullable(),
  rir: z.number().min(0).max(10).nullable(),
  restSeconds: z.number().int().nonnegative().nullable(),
  tempo: z.string().max(20).nullable(),
  warmup: z.boolean(),
  notes: z.string().max(400),
});

export async function logStrength(input: {
  workoutId: string | null;
  title: string;
  rpe: number;
  fatigue: number;
  notes: string;
  sets: z.infer<typeof setSchema>[];
  completedAsPlanned?: boolean;
  fatigueAfter?: number | null;
  painReported?: boolean;
  athleteFeedback?: string;
  feeling?: string | null;
  difficultyLabel?: string | null;
  sorenessAreas?: string[];
  painAreas?: string[];
}): Promise<{ ok: true; volume?: number; alreadySaved?: boolean } | { ok: false; message: string }> {
  try {
  const { supabase, user } = await limit("log_strength", 60, 3600);
  const sets = z.array(setSchema).min(1).parse(input.sets);
  const rpe = Number.isFinite(input.rpe) ? Math.min(10, Math.max(1, input.rpe)) : 7;
  const fatigue = Number.isFinite(input.fatigue) ? Math.min(10, Math.max(1, input.fatigue)) : 5;
  const fatigueAfter = input.fatigueAfter != null && Number.isFinite(input.fatigueAfter)
    ? Math.min(5, Math.max(1, Math.round(input.fatigueAfter)))
    : null;
  const started = new Date();
  const volume = sets.reduce((sum, set) => sum + (set.warmup ? 0 : set.reps * set.weightKg), 0);
  const load = Math.round(sets.filter((set) => !set.warmup).length * 8 * (rpe / 10));
  const feedbackNote = [
    input.notes,
    input.athleteFeedback ? `Feedback: ${input.athleteFeedback}` : "",
    input.painReported ? "Pain or discomfort reported after the session." : "",
  ].filter(Boolean).join("\n");
  let sport: string = "strength";
  if (input.workoutId) {
    const [{ data: existingLog }, { data: planned }] = await Promise.all([
      supabase
        .from("completed_workouts")
        .select("id")
        .eq("workout_id", input.workoutId)
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("workouts")
        .select("sport")
        .eq("id", input.workoutId)
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);
    if (existingLog) return { ok: true, alreadySaved: true };
    if (planned?.sport === "strength" || planned?.sport === "bodybuilding") {
      sport = planned.sport;
    }
  }
  const feeling = input.feeling === "exhausted" || input.feeling === "okay" || input.feeling === "good" || input.feeling === "great"
    ? input.feeling
    : null;
  const difficultyLabel = input.difficultyLabel === "easy" || input.difficultyLabel === "moderate"
    || input.difficultyLabel === "hard" || input.difficultyLabel === "very_hard"
    ? input.difficultyLabel
    : null;
  const { data: completed, error } = await supabase.from("completed_workouts").insert({
    workout_id: input.workoutId,
    user_id: user.id,
    sport,
    title: input.title,
    started_at: started.toISOString(),
    ended_at: new Date().toISOString(),
    duration_min: Math.max(20, sets.length * 3),
    rpe,
    fatigue,
    load,
    notes: feedbackNote,
    completed_as_planned: input.completedAsPlanned ?? true,
    fatigue_after: fatigueAfter,
    pain_reported: input.painReported ?? false,
    athlete_feedback: input.athleteFeedback ?? "",
    feeling,
    difficulty_label: difficultyLabel,
    soreness_areas: input.sorenessAreas ?? [],
    pain_areas: input.painAreas ?? [],
  }).select("id").single();
  if (error || !completed) {
    if (error?.code === "23505") return { ok: true, alreadySaved: true };
    return { ok: false, message: error?.message ?? "Workout was not saved." };
  }
  if (input.painReported) {
    await supabase.from("notifications").insert({
      user_id: user.id,
      kind: "recovery",
      title: "Pain reported after training",
      body: "Tamreen will keep upcoming recommendations conservative. Seek professional care if pain persists or worsens.",
      href: "/recovery",
    });
  }
  const { error: setsError } = await supabase.from("completed_sets").insert(sets.map((set, index) => ({
    completed_workout_id: completed.id,
    exercise_id: set.exerciseId,
    exercise_name: set.exerciseName,
    set_number: index + 1,
    reps: set.reps,
    weight_kg: set.weightKg,
    rpe: set.rpe,
    rir: set.rir,
    rest_seconds: set.restSeconds,
    tempo: set.tempo,
    is_warmup: set.warmup,
    notes: set.notes,
  })));
  if (setsError) {
    await supabase.from("completed_workouts").delete().eq("id", completed.id).eq("user_id", user.id);
    throw new Error(setsError.message || "Sets were not saved. Try again.");
  }
  const { error: sessionError } = await supabase.from("strength_sessions").insert({
    completed_workout_id: completed.id,
    user_id: user.id,
    total_sets: sets.filter((set) => !set.warmup).length,
    total_reps: sets.reduce((sum, set) => sum + (set.warmup ? 0 : set.reps), 0),
    total_volume_kg: volume,
    focus: input.title,
  });
  if (sessionError) {
    await supabase.from("completed_workouts").delete().eq("id", completed.id).eq("user_id", user.id);
    throw new Error(sessionError.message || "Strength session summary was not saved.");
  }
  if (input.workoutId) {
    const { error: statusError } = await supabase
      .from("workouts")
      .update({ status: "completed" })
      .eq("id", input.workoutId)
      .eq("user_id", user.id);
    if (statusError) {
      throw new Error(statusError.message || "Workout status was not updated.");
    }
  }
  try {
    await recordLiftPrs(supabase, user.id, sets);
  } catch {
    // Session already saved — a PR write must not turn the save into a failure.
  }
  try {
    await refreshScores(supabase, user.id);
  } catch {
    // Session already saved — score refresh must not turn the save into a failure.
  }
  try {
    await maybeProposePostLogAdaptation(supabase, user.id, {
      sport,
      title: input.title,
      durationMin: Math.max(20, sets.length * 3),
      rpe,
      strengthVolumeKg: volume,
      setsCompleted: sets.filter((set) => !set.warmup).length,
      exerciseSlugs: sets.map((set) => set.exerciseName),
      completedAsPlanned: input.completedAsPlanned ?? true,
      painReported: input.painReported,
      partial: !(input.completedAsPlanned ?? true),
    });
  } catch {
    // Session already saved — plan notes must not turn the save into a failure.
  }
  safeRevalidate("/home");
  safeRevalidate("/records");
  safeRevalidate("/plan");
  return { ok: true, volume };
  } catch (error) {
    return { ok: false, message: savedMessage(error, "The session was not saved. Try again.") };
  }
}

async function maybeProposePostLogAdaptation(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  userId: string,
  input: {
    sport: string;
    title: string;
    intensity?: string;
    durationMin?: number | null;
    rpe?: number | null;
    distanceM?: number | null;
    strengthVolumeKg?: number | null;
    setsCompleted?: number | null;
    setsPrescribed?: number | null;
    exerciseSlugs?: string[];
    completedAsPlanned?: boolean;
    painReported?: boolean;
    skipped?: boolean;
    partial?: boolean;
  },
) {
  const { adaptationCopy, evaluatePostWorkoutAdaptation } = await import("@/services/training/adapt-after-log");
  const decision = evaluatePostWorkoutAdaptation(input);
  if (!decision.adapt) return;

  // Persist normalized load for recovery estimates (non-blocking best effort).
  await supabase.from("session_load_records").insert({
    user_id: userId,
    sport: input.sport,
    session_date: new Date().toISOString().slice(0, 10),
    muscular_load: decision.load.muscular,
    cardiovascular_load: decision.load.cardiovascular,
    mechanical_load: decision.load.mechanical,
    systemic_load: decision.load.systemic,
    source: "actual",
    confidence: decision.load.confidence,
  });

  const body = adaptationCopy({
    completedTitle: input.title,
    reason: decision.explanation,
  });

  if (decision.major) {
    await supabase.from("ai_recommendations").insert({
      user_id: userId,
      kind: "plan_adjustment",
      title: "Training plan review after workout",
      body,
      status: "pending",
      factors: decision.load.notes.map((detail) => ({ label: "load", detail })),
      proposed_changes: [{
        reason: decision.reason,
        impact: "Upcoming sessions only. Completed history stays unchanged.",
        detail: body,
      }],
    });
    await supabase.from("notifications").insert({
      user_id: userId,
      kind: "plan_adjustment",
      title: "Review suggested plan change",
      body,
      href: "/home",
    });
    return;
  }

  // Minor adaptations: notify without forcing a rebuild; existing engines stay in charge.
  await supabase.from("notifications").insert({
    user_id: userId,
    kind: "plan_adjustment",
    title: "Plan noted your session",
    body,
    href: "/plan",
  });
}

async function recordLiftPrs(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  userId: string,
  sets: z.infer<typeof setSchema>[],
) {
  const best = new Map<string, number>();
  for (const set of sets) {
    if (set.warmup) continue;
    const epley = set.weightKg * (1 + set.reps / 30);
    best.set(set.exerciseName, Math.max(best.get(set.exerciseName) ?? 0, epley));
  }
  for (const [name, estimate] of best) {
    const { data: existing } = await supabase.from("personal_records").select("value").eq("user_id", userId).eq("sport", "strength").eq("record_type", name).order("value", { ascending: false }).limit(1).maybeSingle();
    if (isPersonalRecord(existing?.value ?? null, estimate, true)) {
      await supabase.from("personal_records").insert({
        user_id: userId,
        sport: "strength",
        record_type: name,
        value: Math.round(estimate * 10) / 10,
        unit: "kg e1rm",
        achieved_on: new Date().toISOString().slice(0, 10),
      });
    }
  }
}

const workoutFeedbackSchema = z.object({
  completedAsPlanned: z.boolean().optional(),
  fatigueAfter: z.number().min(1).max(5).nullable().optional(),
  painReported: z.boolean().optional(),
  athleteFeedback: z.string().max(500).optional(),
});

const runSchema = z.object({
  workoutId: z.string().uuid().nullable(),
  title: z.string().min(1),
  sessionType: z.string().min(1),
  distanceM: z.number().positive(),
  durationSeconds: z.number().int().positive(),
  avgHr: z.number().int().positive().nullable(),
  hrStart: z.number().int().positive().nullable(),
  hrEnd: z.number().int().positive().nullable(),
  cadence: z.number().int().positive().nullable(),
  elevationM: z.number().nullable(),
  splits: z.array(z.number().positive()).max(60),
  rpe: z.number().min(1).max(10),
  notes: z.string().max(500),
}).merge(workoutFeedbackSchema);

export async function logRun(input: z.infer<typeof runSchema>) {
  const parsed = runSchema.parse(input);
  const { supabase, user } = await limit("log_run", 40, 3600);
  const analysis = analyzeRun({
    distanceM: parsed.distanceM,
    durationSeconds: parsed.durationSeconds,
    splitsSecPerKm: parsed.splits,
    hrStart: parsed.hrStart,
    hrEnd: parsed.hrEnd,
  });
  const intensity = parsed.sessionType === "intervals" || parsed.sessionType === "vo2" ? "vo2" : parsed.sessionType === "tempo" || parsed.sessionType === "threshold" ? "threshold" : "easy";
  const notes = [
    parsed.notes,
    parsed.athleteFeedback ? `Feedback: ${parsed.athleteFeedback}` : "",
    parsed.painReported ? "Pain or discomfort reported after the session." : "",
  ].filter(Boolean).join("\n");
  const { data: completed, error } = await supabase.from("completed_workouts").insert({
    workout_id: parsed.workoutId,
    user_id: user.id,
    sport: "running",
    title: parsed.title,
    started_at: new Date(Date.now() - parsed.durationSeconds * 1000).toISOString(),
    ended_at: new Date().toISOString(),
    duration_min: Math.round(parsed.durationSeconds / 60),
    rpe: parsed.rpe,
    load: sessionLoad(Math.round(parsed.durationSeconds / 60), intensity, "running"),
    notes,
    completed_as_planned: parsed.completedAsPlanned ?? true,
    fatigue_after: parsed.fatigueAfter ?? null,
    pain_reported: parsed.painReported ?? false,
    athlete_feedback: parsed.athleteFeedback ?? "",
  }).select("id").single();
  if (error || !completed) throw new Error(error?.message ?? "Run was not saved.");
  if (parsed.painReported) {
    await supabase.from("notifications").insert({
      user_id: user.id,
      kind: "recovery",
      title: "Pain reported after training",
      body: "Tamreen will keep upcoming recommendations conservative. Seek professional care if pain persists or worsens.",
      href: "/recovery",
    });
  }
  await supabase.from("running_sessions").insert({
    completed_workout_id: completed.id,
    user_id: user.id,
    session_type: parsed.sessionType,
    distance_m: parsed.distanceM,
    duration_seconds: parsed.durationSeconds,
    avg_pace_sec_per_km: analysis.paceSecPerKm,
    avg_hr: parsed.avgHr,
    cadence: parsed.cadence,
    elevation_m: parsed.elevationM,
    splits: parsed.splits,
    consistency: analysis.consistency,
    aerobic_efficiency: analysis.aerobicEfficiency,
    insight: analysis.insight,
  });
  if (parsed.workoutId) await supabase.from("workouts").update({ status: "completed" }).eq("id", parsed.workoutId).eq("user_id", user.id);
  await maybeDistancePr(supabase, user.id, "running", parsed.distanceM, parsed.durationSeconds);
  await refreshScores(supabase, user.id);
  safeRevalidate("/home");
  return { id: completed.id, analysis };
}

async function maybeDistancePr(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  userId: string,
  sport: string,
  distanceM: number,
  durationSeconds: number,
) {
  const buckets: Array<[string, number]> = [["1k", 1000], ["5k", 5000], ["10k", 10000], ["half", 21097], ["marathon", 42195]];
  const match = buckets.find(([, meters]) => Math.abs(distanceM - meters) / meters < 0.03);
  if (!match) return;
  const { data: existing } = await supabase.from("personal_records").select("value").eq("user_id", userId).eq("sport", sport).eq("record_type", match[0]).order("value").limit(1).maybeSingle();
  if (isPersonalRecord(existing?.value ?? null, durationSeconds, false)) {
    await supabase.from("personal_records").insert({
      user_id: userId,
      sport,
      record_type: match[0],
      value: durationSeconds,
      unit: "seconds",
      achieved_on: new Date().toISOString().slice(0, 10),
    });
  }
}

export async function logRide(input: {
  title: string;
  sessionType: string;
  distanceM: number;
  durationSeconds: number;
  avgPower: number | null;
  normalizedPower: number | null;
  ftp: number | null;
  cadence: number | null;
  avgHr: number | null;
  elevationM: number | null;
  rpe: number;
  notes: string;
  workoutId: string | null;
}) {
  const { supabase, user } = await limit("log_ride", 40, 3600);
  const intensity: Intensity = input.sessionType === "vo2" ? "vo2" : input.sessionType === "threshold" || input.sessionType === "sweet_spot" ? "threshold" : "easy";
  const { data: completed, error } = await supabase.from("completed_workouts").insert({
    workout_id: input.workoutId,
    user_id: user.id,
    sport: "cycling",
    title: input.title,
    started_at: new Date(Date.now() - input.durationSeconds * 1000).toISOString(),
    ended_at: new Date().toISOString(),
    duration_min: Math.max(1, Math.round(input.durationSeconds / 60)),
    rpe: input.rpe,
    load: sessionLoad(Math.round(input.durationSeconds / 60), intensity, "cycling"),
    notes: input.notes,
  }).select("id").single();
  if (error || !completed) throw new Error(error?.message ?? "Ride was not saved.");
  await supabase.from("cycling_sessions").insert({
    completed_workout_id: completed.id,
    user_id: user.id,
    session_type: input.sessionType,
    distance_m: input.distanceM,
    duration_seconds: input.durationSeconds,
    avg_speed_kph: input.durationSeconds > 0 ? (input.distanceM / 1000) / (input.durationSeconds / 3600) : null,
    avg_power: input.avgPower,
    normalized_power: input.normalizedPower,
    ftp: input.ftp,
    cadence: input.cadence,
    avg_hr: input.avgHr,
    elevation_m: input.elevationM,
  });
  if (input.ftp) {
    const { data: existing } = await supabase.from("personal_records").select("value").eq("user_id", user.id).eq("sport", "cycling").eq("record_type", "ftp").order("value", { ascending: false }).limit(1).maybeSingle();
    if (isPersonalRecord(existing?.value ?? null, input.ftp, true)) {
      await supabase.from("personal_records").insert({
        user_id: user.id,
        sport: "cycling",
        record_type: "ftp",
        value: input.ftp,
        unit: "watts",
        achieved_on: new Date().toISOString().slice(0, 10),
      });
    }
  }
  if (input.workoutId) await supabase.from("workouts").update({ status: "completed" }).eq("id", input.workoutId);
  await refreshScores(supabase, user.id);
  safeRevalidate("/home");
  return { ok: true };
}

export async function logSwim(input: {
  title: string;
  sessionType: string;
  distanceM: number;
  durationSeconds: number;
  laps: number | null;
  strokeRate: number | null;
  strokeCount: number | null;
  swolf: number | null;
  rpe: number;
  notes: string;
  workoutId: string | null;
}) {
  const { supabase, user } = await limit("log_swim", 40, 3600);
  const pace = input.distanceM > 0 ? input.durationSeconds / (input.distanceM / 100) : null;
  const { data: completed, error } = await supabase.from("completed_workouts").insert({
    workout_id: input.workoutId,
    user_id: user.id,
    sport: "swimming",
    title: input.title,
    started_at: new Date(Date.now() - input.durationSeconds * 1000).toISOString(),
    ended_at: new Date().toISOString(),
    duration_min: Math.max(1, Math.round(input.durationSeconds / 60)),
    rpe: input.rpe,
    load: sessionLoad(Math.round(input.durationSeconds / 60), input.sessionType === "threshold" ? "threshold" : "easy", "swimming"),
    notes: input.notes,
  }).select("id").single();
  if (error || !completed) throw new Error(error?.message ?? "Swim was not saved.");
  await supabase.from("swimming_sessions").insert({
    completed_workout_id: completed.id,
    user_id: user.id,
    session_type: input.sessionType,
    distance_m: input.distanceM,
    duration_seconds: input.durationSeconds,
    pace_sec_per_100m: pace,
    laps: input.laps,
    stroke_rate: input.strokeRate,
    stroke_count: input.strokeCount,
    swolf: input.swolf,
  });
  if (input.workoutId) await supabase.from("workouts").update({ status: "completed" }).eq("id", input.workoutId);
  await refreshScores(supabase, user.id);
  safeRevalidate("/home");
  return { ok: true };
}

const COURT_FIELD_SPORTS = new Set([
  "football",
  "padel",
  "basketball",
  "tennis",
  "volleyball",
  "pickleball",
  "badminton",
  "cricket",
]);

const genericSessionSchema = z.object({
  workoutId: z.string().uuid().nullable(),
  sport: z.string().min(1),
  title: z.string().min(1),
  durationMin: z.number().int().positive().max(600),
  rpe: z.number().min(1).max(10),
  notes: z.string().max(500),
  completedAsPlanned: z.boolean().optional(),
  fatigueAfter: z.number().min(1).max(5).nullable().optional(),
  painReported: z.boolean().optional(),
  athleteFeedback: z.string().max(500).optional(),
  feeling: z.string().nullable().optional(),
  difficultyLabel: z.string().nullable().optional(),
});

/** Log court/field (and other non-specialty) sessions into completed_workouts. */
export async function logGenericSession(input: z.infer<typeof genericSessionSchema>) {
  const parsed = genericSessionSchema.parse(input);
  const { supabase, user } = await limit("log_session", 40, 3600);
  let sport = parsed.sport;
  if (parsed.workoutId) {
    const [{ data: existingLog }, { data: planned }] = await Promise.all([
      supabase
        .from("completed_workouts")
        .select("id")
        .eq("workout_id", parsed.workoutId)
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("workouts")
        .select("sport")
        .eq("id", parsed.workoutId)
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);
    if (existingLog) {
      throw new Error("This prescribed workout was already logged. Duplicate saves are blocked.");
    }
    if (planned?.sport) sport = planned.sport;
  }
  if (sport === "strength" || sport === "bodybuilding") {
    throw new Error("Use the strength logger for gym sessions.");
  }
  if (sport === "running" || sport === "cycling" || sport === "swimming" || sport === "brick") {
    throw new Error("Use the sport-specific endurance form for this session.");
  }
  const feeling = parsed.feeling === "exhausted" || parsed.feeling === "okay" || parsed.feeling === "good" || parsed.feeling === "great"
    ? parsed.feeling
    : null;
  const difficultyLabel = parsed.difficultyLabel === "easy" || parsed.difficultyLabel === "moderate"
    || parsed.difficultyLabel === "hard" || parsed.difficultyLabel === "very_hard"
    ? parsed.difficultyLabel
    : null;
  const notes = [
    parsed.notes,
    parsed.athleteFeedback ? `Feedback: ${parsed.athleteFeedback}` : "",
    parsed.painReported ? "Pain or discomfort reported after the session." : "",
  ].filter(Boolean).join("\n");
  const load = Math.round(parsed.durationMin * (parsed.rpe / 10) * (COURT_FIELD_SPORTS.has(sport) ? 1.1 : 1));
  const { data: completed, error } = await supabase.from("completed_workouts").insert({
    workout_id: parsed.workoutId,
    user_id: user.id,
    sport,
    title: parsed.title,
    started_at: new Date(Date.now() - parsed.durationMin * 60_000).toISOString(),
    ended_at: new Date().toISOString(),
    duration_min: parsed.durationMin,
    rpe: parsed.rpe,
    fatigue: parsed.fatigueAfter ?? null,
    load,
    notes,
    completed_as_planned: parsed.completedAsPlanned ?? true,
    fatigue_after: parsed.fatigueAfter ?? null,
    pain_reported: parsed.painReported ?? false,
    athlete_feedback: parsed.athleteFeedback ?? "",
    feeling,
    difficulty_label: difficultyLabel,
  }).select("id").single();
  if (error || !completed) {
    if (error?.code === "23505") {
      throw new Error("This prescribed workout was already logged. Duplicate saves are blocked.");
    }
    throw new Error(error?.message ?? "Session was not saved.");
  }
  if (parsed.workoutId) {
    const { error: statusError } = await supabase
      .from("workouts")
      .update({ status: "completed" })
      .eq("id", parsed.workoutId)
      .eq("user_id", user.id);
    if (statusError) throw new Error(statusError.message || "Workout status was not updated.");
  }
  if (parsed.painReported) {
    await supabase.from("notifications").insert({
      user_id: user.id,
      kind: "recovery",
      title: "Pain reported after training",
      body: "Tamreen will keep upcoming recommendations conservative. Seek professional care if pain persists or worsens.",
      href: "/recovery",
    });
  }
  try {
    await maybeProposePostLogAdaptation(supabase, user.id, {
      sport,
      title: parsed.title,
      durationMin: parsed.durationMin,
      rpe: parsed.rpe,
      completedAsPlanned: parsed.completedAsPlanned ?? true,
      painReported: parsed.painReported,
      partial: !(parsed.completedAsPlanned ?? true),
    });
  } catch {
    // best-effort
  }
  safeRevalidate("/home");
  safeRevalidate("/records");
  safeRevalidate("/plan");
  return { ok: true, id: completed.id };
}

export async function logRecovery(input: {
  sleepHours: number;
  sleepQuality: number;
  soreness: number;
  fatigue: number;
  motivation: number;
  stress: number;
  restingHr: number | null;
  hrv: number | null;
  notes: string;
  severeSymptoms: string[];
}) {
  const { supabase, user } = await limit("recovery", 20, 3600);
  const { data: athlete } = await supabase.from("athlete_profiles").select("timezone").eq("user_id", user.id).single();
  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const scale = (value: number) => Math.min(5, Math.max(1, Math.round(value)));
  const { error } = await supabase.from("recovery_logs").upsert({
    user_id: user.id,
    logged_on: today,
    sleep_hours: input.sleepHours,
    sleep_quality: scale(input.sleepQuality),
    soreness: scale(input.soreness),
    fatigue: scale(input.fatigue),
    motivation: scale(input.motivation),
    stress: scale(input.stress),
    resting_hr: input.restingHr,
    hrv: input.hrv,
    notes: input.notes,
    severe_symptoms: input.severeSymptoms,
  }, { onConflict: "user_id,logged_on" });
  if (error) throw new Error(error.message);
  await refreshScores(supabase, user.id);
  const { data: readiness } = await supabase.from("readiness_scores").select("train_recommendation, blocked_for_safety").eq("user_id", user.id).eq("scored_on", today).maybeSingle();
  if (readiness && (readiness.blocked_for_safety || readiness.train_recommendation === "easy_only" || readiness.train_recommendation === "rest")) {
    await supabase.from("notifications").insert({
      user_id: user.id,
      kind: "recovery",
      title: "Recovery check",
      body: readiness.blocked_for_safety
        ? "Today's check-in includes a safety flag. Training guidance is paused."
        : "Your recovery is lower than a normal training day. Review today's session before you start.",
      href: "/recovery",
    });
  }
  revalidatePath("/home");
  revalidatePath("/recovery");
  return { ok: true };
}

const fitnessMetricSchema = z.object({
  vo2Max: z.number().min(10).max(90).nullable(),
  maxHr: z.number().int().min(100).max(230).nullable(),
  restingHr: z.number().int().min(30).max(220).nullable(),
  hrv: z.number().min(1).max(300).nullable(),
  bodyWeight: z.number().min(20).max(400).nullable(),
  bodyFat: z.number().min(2).max(70).nullable(),
  ftpWatts: z.number().int().min(50).max(600).nullable(),
  source: z.enum(["manual", "estimate", "lab", "device", "other"]).default("manual"),
});

export async function saveFitnessMetrics(input: z.infer<typeof fitnessMetricSchema>) {
  const parsed = fitnessMetricSchema.safeParse(input);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Those fitness metrics could not be saved.");
  const { supabase, user } = await limit("fitness_metrics", 30, 3600);
  const measuredAt = new Date().toISOString();
  const rows: Array<{
    user_id: string;
    metric_slug: string;
    value: number;
    unit: string;
    measured_at: string;
    method: string | null;
    source: string;
    data_origin: string;
  }> = [];

  const push = (slug: string, value: number | null, unit: string, method: string | null = null) => {
    if (value == null || !Number.isFinite(value)) return;
    rows.push({
      user_id: user.id,
      metric_slug: slug,
      value,
      unit,
      measured_at: measuredAt,
      method,
      source: parsed.data.source,
      data_origin: "user",
    });
  };

  push("vo2_max", parsed.data.vo2Max, "ml/kg/min", parsed.data.source === "estimate" ? "5k_estimate" : null);
  push("max_hr", parsed.data.maxHr, "bpm");
  push("resting_hr", parsed.data.restingHr, "bpm");
  push("hrv", parsed.data.hrv, "ms", "rmssd");
  push("body_weight", parsed.data.bodyWeight, "kg");
  push("body_fat_pct", parsed.data.bodyFat, "%");
  push("cycling_ftp", parsed.data.ftpWatts, "W");

  if (!rows.length) throw new Error("Enter at least one metric to save.");

  const { error } = await supabase.from("health_measurements").insert(rows);
  if (error) throw new Error(error.message);

  const profilePatch: Record<string, number> = {};
  if (parsed.data.bodyWeight != null) profilePatch.weight_kg = parsed.data.bodyWeight;
  if (parsed.data.bodyFat != null) profilePatch.body_fat_pct = parsed.data.bodyFat;
  if (parsed.data.ftpWatts != null) profilePatch.ftp_watts = parsed.data.ftpWatts;
  if (Object.keys(profilePatch).length) {
    await supabase.from("athlete_profiles").update(profilePatch).eq("user_id", user.id);
  }

  if (parsed.data.ftpWatts != null) {
    const { data: existing } = await supabase
      .from("personal_records")
      .select("value")
      .eq("user_id", user.id)
      .eq("sport", "cycling")
      .eq("record_type", "ftp")
      .order("value", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!existing || Number(existing.value) < parsed.data.ftpWatts) {
      const { data: athlete } = await supabase.from("athlete_profiles").select("timezone").eq("user_id", user.id).maybeSingle();
      await supabase.from("personal_records").insert({
        user_id: user.id,
        sport: "cycling",
        record_type: "ftp",
        value: parsed.data.ftpWatts,
        unit: "watts",
        achieved_on: todayInTimeZone(athlete?.timezone || "Asia/Qatar"),
        data_origin: "user",
      });
    }
  }

  revalidatePath("/recovery");
  revalidatePath("/records");
  revalidatePath("/home");
  revalidatePath("/progress");
  return { ok: true as const, saved: rows.length };
}

export async function moveWorkout(id: string, date: string, confirm: boolean) {
  const { supabase, user } = await limit("move_workout", 120, 3600);
  const { data: workout } = await supabase.from("workouts").select("*").eq("id", id).eq("user_id", user.id).single();
  if (!workout) throw new Error("Workout not found.");
  if (workout.status === "completed") throw new Error("Completed sessions stay on the day they were done.");
  if (workout.is_event_session || workout.intensity === "race") {
    throw new Error("Event days stay on the competition date. Mark the event completed instead of moving it.");
  }
  const { data: eventRows } = await supabase
    .from("events")
    .select("id, name, starts_on, starts_at, ends_on, timezone, priority, discipline, event_type, status")
    .eq("owner_user_id", user.id)
    .is("deleted_at", null)
    .neq("status", "cancelled")
    .order("starts_on")
    .limit(24);
  const { data: athleteZone } = await supabase.from("athlete_profiles").select("timezone").eq("user_id", user.id).maybeSingle();
  const policyEvents: PolicyEvent[] = (eventRows ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    startsOn: localDateFromStart(row.starts_at, row.starts_on, row.timezone || athleteZone?.timezone),
    endsOn: row.ends_on,
    priority: row.priority === "secondary" || row.priority === "practice" ? row.priority : "primary",
    discipline: row.discipline || row.event_type || "other",
  }));
  const protection = classifyDate(date, policyEvents);
  if (protection.role === "event" && protection.event) {
    throw new Error(`${protection.event.name} is the only session on this day.`);
  }
  if (protection.role === "recovery_only" && protection.event) {
    throw new Error(`The day before ${protection.event.name} is recovery, mobility, and rest. No workout.`);
  }
  const ctx = await contextFor(user.id, supabase);
  const { data: nearby } = await supabase
    .from("workouts")
    .select("*")
    .eq("user_id", user.id)
    .in("status", ["planned", "moved"])
    .is("deleted_at", null)
    .eq("scheduled_date", date);
  const others = (nearby ?? []).filter((row) => row.id !== id);
  const capacity = fitsDayCapacity(
    others.map((row) => ({ durationMin: row.duration_min ?? 0 })),
    { durationMin: workout.duration_min ?? 0 },
    ctx.minutesPerDay,
    maxSessionsPerDay(ctx),
  );
  if (!capacity.ok) {
    return { ok: false as const, message: capacity.reason, conflicts: [] as ReturnType<typeof findConflicts> };
  }
  const draft: PlannedSession[] = [toPlanned({ ...workout, scheduled_date: date }), ...others.map(toPlanned)];
  const conflicts = findConflicts(draft);
  if (conflicts.length && !confirm) {
    return { ok: false, conflicts };
  }
  const { error } = await supabase.from("workouts").update({ scheduled_date: date, moved_from: workout.scheduled_date, status: "moved" }).eq("id", id);
  if (error) throw new Error(error.message);
  refreshTraining();
  return { ok: true, conflicts };
}

export async function setWorkoutStatus(id: string, status: "skipped" | "completed" | "missed" | "planned") {
  const { supabase, user } = await limit("workout_status", 80, 3600);
  const { data: workout } = await supabase.from("workouts").select("*").eq("id", id).eq("user_id", user.id).single();
  if (!workout) throw new Error("Workout not found.");
  // Event sessions are competitions — never treat them as missed training.
  if (workout.is_event_session && status === "missed") {
    throw new Error("Event days are not counted as missed workouts. Mark the event completed or update the event status instead.");
  }
  const { error } = await supabase.from("workouts").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  if ((status === "missed" || status === "skipped") && !workout.is_event_session) {
    const { data: upcoming } = await supabase.from("workouts").select("*").eq("user_id", user.id).eq("status", "planned").is("deleted_at", null).gt("scheduled_date", workout.scheduled_date).order("scheduled_date").limit(4);
    const { data: recovery } = await supabase.from("readiness_scores").select("overall").eq("user_id", user.id).order("scored_on", { ascending: false }).limit(1).maybeSingle();
    const adaptation = adaptMissedSession(toPlanned(workout), (upcoming ?? []).map(toPlanned), (recovery?.overall ?? 70) < 55);
    await supabase.from("ai_recommendations").insert({
      user_id: user.id,
      kind: "missed_session",
      title: adaptation.title,
      body: adaptation.body,
      factors: adaptation.factors.map((factor) => ({ label: "Factor", detail: factor })),
      proposed_changes: adaptation.changes,
      status: "pending",
    });
  }
  refreshTraining();
  return { ok: true, status };
}

export async function proposeOptimization() {
  const { supabase, user } = await limit("optimize", 12, 3600);
  const ctx = await contextFor(user.id, supabase);
  const today = ctx.startDate;
  const end = shiftIsoDate(today, 13);
  const { data: rows } = await supabase
    .from("workouts")
    .select("*")
    .eq("user_id", user.id)
    .in("status", ["planned", "moved"])
    .is("deleted_at", null)
    .gte("scheduled_date", today)
    .lte("scheduled_date", end)
    .order("scheduled_date");
  // Event / race sessions are fixed to competition day and must not enter optimize.
  const source = (rows ?? []).filter((row) => !row.is_event_session && row.intensity !== "race");
  if (!source.length) {
    return { ok: true as const, proposal: null, explanation: "There are no upcoming sessions to move.", changes: [], remaining: 0, violations: [], feasible: true };
  }
  const sessions = source.map(toPlanned);
  const before = findConflicts(sessions);
  const optimized = optimizeWeek(ctx, sessions, 13);
  const proposed = matchScheduleChanges(source, optimized.changes);
  const projected = source.map((row) => {
    const move = proposed.find((item) => item.id === row.id);
    return move ? { ...row, scheduled_date: move.toDate } : row;
  });
  const after = findConflicts(projected.map(toPlanned));
  const explanation = optimizeExplanation({
    beforeCount: before.length,
    afterCount: after.length,
    changeCount: proposed.length,
    engineExplanation: optimized.explanation,
  });

  if (!proposed.length && !optimized.violations.length) {
    return { ok: true as const, proposal: null, explanation, changes: [], remaining: after.length, violations: [], feasible: optimized.feasible };
  }

  const { data: recommendation, error: recError } = await supabase.from("ai_recommendations").insert({
    user_id: user.id,
    kind: "schedule_optimization",
    title: proposed.length ? "Schedule proposal ready" : "No moves needed",
    body: explanation,
    factors: proposed.map((change) => ({ label: change.title, detail: `${change.fromDate} → ${change.toDate}. ${change.reason}` })),
    proposed_changes: proposed,
    status: "pending",
  }).select("id").single();
  if (recError || !recommendation) throw new Error(recError?.message ?? "Proposal was not saved.");

  refreshTraining();
  return { ok: true as const, proposal: recommendation.id, explanation, changes: proposed, remaining: after.length, violations: optimized.violations, feasible: optimized.feasible };
}

export async function acceptOptimizeProposal(proposalId: string) {
  const { supabase, user } = await limit("optimize_accept", 20, 3600);
  const { data: row } = await supabase
    .from("ai_recommendations")
    .select("id, proposed_changes, status")
    .eq("id", proposalId)
    .eq("user_id", user.id)
    .single();
  if (!row || row.status !== "pending") throw new Error("That proposal is no longer pending.");

  const changes = (row.proposed_changes ?? []) as Array<{ id: string; fromDate: string; toDate: string; title: string; reason: string }>;
  for (const change of changes) {
    const { error } = await supabase
      .from("workouts")
      .update({ scheduled_date: change.toDate, moved_from: change.fromDate, status: "moved" })
      .eq("id", change.id)
      .eq("user_id", user.id)
      .neq("status", "completed")
      .eq("is_event_session", false)
      .neq("intensity", "race");
    if (error) throw new Error(error.message);
  }

  await supabase.from("ai_recommendations").update({ status: "applied" }).eq("id", proposalId);
  await supabase.from("audit_logs").insert({
    actor_id: user.id,
    action: "accept_optimize_proposal",
    entity: "ai_recommendations",
    entity_id: proposalId,
    metadata: { change_count: changes.length },
  });

  const afterIds = changes.map((c) => c.id);
  if (afterIds.length) {
    const { data: movedWorkouts } = await supabase
      .from("workouts")
      .select("id, scheduled_date, sport, title, intensity, duration_min, expected_load, importance, recovery_hours, why_text")
      .in("id", afterIds)
      .eq("user_id", user.id);
    const afterSessions = (movedWorkouts ?? []).map(toPlanned);
    const after = findConflicts(afterSessions);
    if (after.length === 0) {
      await supabase.from("training_conflicts").update({ status: "optimized" }).eq("user_id", user.id).eq("status", "open");
    } else {
      await supabase.from("training_conflicts").update({ status: "optimized" }).eq("user_id", user.id).eq("status", "open");
    }
  }

  refreshTraining();
  return { ok: true as const, applied: changes.length };
}

export async function rejectOptimizeProposal(proposalId: string) {
  const { supabase, user } = await limit("optimize_reject", 20, 3600);
  const { data: row } = await supabase
    .from("ai_recommendations")
    .select("id, status")
    .eq("id", proposalId)
    .eq("user_id", user.id)
    .single();
  if (!row || row.status !== "pending") throw new Error("That proposal is no longer pending.");
  await supabase.from("ai_recommendations").update({ status: "rejected" }).eq("id", proposalId);
  refreshTraining();
  return { ok: true as const };
}

/** Backward-compatible alias: now returns a pending proposal instead of applying immediately. */
export async function optimizeOpenConflicts() {
  return proposeOptimization();
}

export async function updateDisplayName(name: string) {
  const { supabase, user } = await limit("profile_name", 30, 3600);
  const fullName = z.string().trim().min(1).max(80).parse(name);
  const { error } = await supabase.from("profiles").update({ full_name: fullName }).eq("id", user.id);
  if (error) throw new Error(error.message);
  refreshProfile();
  return { ok: true as const, name: fullName };
}

/** Persist an avatar path after the browser uploaded the file to Storage. */
export async function saveAvatarPath(path: string) {
  const { supabase, user } = await limit("avatar", 20, 3600);
  const cleaned = z.string().trim().min(1).max(200).parse(path);
  const allowed = [`${user.id}/avatar.jpg`, `${user.id}/avatar.png`, `${user.id}/avatar.webp`];
  if (!allowed.includes(cleaned)) throw new Error("That photo path is not valid for this account.");
  const { error } = await supabase.from("profiles").update({ avatar_path: cleaned }).eq("id", user.id);
  if (error) throw new Error(error.message);
  refreshProfile();
  return { ok: true as const, path: cleaned };
}

export async function clearAvatar() {
  const { supabase, user } = await limit("avatar", 20, 3600);
  await supabase.storage.from("avatars").remove([
    `${user.id}/avatar.jpg`,
    `${user.id}/avatar.png`,
    `${user.id}/avatar.webp`,
  ]);
  const { error } = await supabase.from("profiles").update({ avatar_path: null }).eq("id", user.id);
  if (error) throw new Error(error.message);
  refreshProfile();
  return { ok: true as const };
}

export async function askCoach(
  question: string,
  context?: { kind?: string; id?: string; label?: string; detail?: string } | null,
) {
  const { supabase, user } = await limit("coach", 40, 3600);
  const ctx = await contextFor(user.id, supabase);
  const today = ctx.startDate;
  const contextKind = context?.kind?.trim() || null;
  const contextId = context?.id?.trim() || null;
  const [{ data: profile }, { data: workout }, { data: readinessRow }, { data: conflicts }, { data: nutrition }, { data: health }, { data: prefs }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).single(),
    contextKind === "workout" && contextId
      ? supabase.from("workouts").select("*").eq("user_id", user.id).eq("id", contextId).is("deleted_at", null).maybeSingle()
      : supabase.from("workouts").select("*").eq("user_id", user.id).eq("scheduled_date", today).is("deleted_at", null).limit(1).maybeSingle(),
    supabase.from("readiness_scores").select("*").eq("user_id", user.id).order("scored_on", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("training_conflicts").select("title, explanation, severity").eq("user_id", user.id).eq("status", "open").limit(5),
    supabase.from("nutrition_targets").select("calories_kcal, protein_g, day_type, explanation").eq("user_id", user.id).eq("target_date", today).maybeSingle(),
    supabase.from("health_measurements").select("metric_slug, value, unit, source, measured_at").eq("user_id", user.id).is("deleted_at", null).order("measured_at", { ascending: false }).limit(6),
    supabase.from("athlete_preferences").select("nutrition_mode, dietary_pattern, scheduling_mode").eq("user_id", user.id).maybeSingle(),
  ]);

  // Authorized wearable tools — aggregated only; never dump full history into the model.
  const { runCoachTool } = await import("@/services/wearables/integrations/ai-coach-tools");
  const [garminHealth, garminReadiness, garminActivities, garminLoad] = await Promise.all([
    runCoachTool(supabase, user.id, { tool: "get_latest_health_metrics", userId: user.id }),
    runCoachTool(supabase, user.id, { tool: "get_readiness_assessment", userId: user.id }),
    runCoachTool(supabase, user.id, { tool: "get_recent_activities", userId: user.id }),
    runCoachTool(supabase, user.id, { tool: "get_training_load", userId: user.id }),
  ]);

  const answer = answerCoach({
    name: profile?.full_name ?? "Athlete",
    primaryGoal: ctx.primaryGoal,
    today: workout ? toPlanned(workout) : null,
    readiness: readinessRow ? {
      blockedForSafety: readinessRow.blocked_for_safety,
      trainRecommendation: readinessRow.train_recommendation,
      overall: readinessRow.overall,
      sleep: readinessRow.sleep,
      recovery: readinessRow.recovery,
      recentLoad: readinessRow.recent_load,
      muscleFatigue: readinessRow.muscle_fatigue,
      cardioFatigue: readinessRow.cardio_fatigue,
      explanation: readinessRow.explanation,
      factors: Array.isArray(readinessRow.factors) ? readinessRow.factors : [],
    } : null,
    conflicts: (conflicts ?? []).map((conflict, index) => ({
      severity: conflict.severity,
      title: conflict.title,
      explanation: conflict.explanation,
      factors: [],
      sessionA: index,
      sessionB: index,
    })),
    recentMiss: null,
    eventName: ctx.eventName,
    daysToEvent: ctx.eventDate ? Math.round((Date.parse(ctx.eventDate) - Date.parse(today)) / 86_400_000) : null,
    consistency: null,
    question,
  });
  const contextFactor = context?.label
    ? [{
      label: "Attached context",
      detail: [context.kind, context.label, context.detail].filter(Boolean).join(" · "),
    }]
    : [];
  const assessment = garminReadiness.ok && garminReadiness.data && typeof garminReadiness.data === "object"
    ? (garminReadiness.data as { tamreenAssessment?: { score?: number | null; explanation?: string; confidence?: string } | null }).tamreenAssessment
    : null;
  const latestDaily = garminHealth.ok && garminHealth.data && typeof garminHealth.data === "object"
    ? (garminHealth.data as { latestDaily?: Record<string, unknown> | null }).latestDaily
    : null;
  const activityCount = garminActivities.ok && Array.isArray((garminActivities.data as unknown[] | undefined))
    ? (garminActivities.data as unknown[]).length
    : 0;
  const loadRows = garminLoad.ok && Array.isArray(garminLoad.data) ? garminLoad.data as Array<{ load_day?: string; acute_load?: number | null }> : [];
  const extraFactors = [
    ...contextFactor,
    nutrition
      ? { label: "Nutrition target", detail: `${nutrition.calories_kcal} kcal (${nutrition.day_type}). ${nutrition.explanation}` }
      : { label: "Nutrition target", detail: "No target for today yet." },
    prefs
      ? { label: "Preferences", detail: `Diet ${prefs.dietary_pattern}; nutrition ${prefs.nutrition_mode}; schedule ${prefs.scheduling_mode}.` }
      : { label: "Preferences", detail: "Preferences not set." },
    ...(health ?? []).slice(0, 3).map((row) => ({
      label: `Health · ${row.metric_slug}`,
      detail: `${row.value ?? "—"} ${row.unit} (${row.source})`,
    })),
    assessment
      ? {
        label: "Tamreen Readiness Score",
        detail: assessment.score == null
          ? `Unavailable (${assessment.confidence ?? "insufficient"}). ${assessment.explanation ?? ""}`
          : `${assessment.score}/100 · ${assessment.confidence ?? "unknown"} confidence. Not Garmin Training Readiness.`,
      }
      : { label: "Tamreen Readiness Score", detail: "No wearable-enhanced assessment stored yet." },
    latestDaily
      ? {
        label: "Garmin daily summary",
        detail: [
          latestDaily.resting_heart_rate != null ? `RHR ${latestDaily.resting_heart_rate}` : null,
          (latestDaily.body_battery_current ?? latestDaily.body_battery_highest) != null
            ? `Body Battery ${latestDaily.body_battery_current ?? latestDaily.body_battery_highest}`
            : null,
          latestDaily.steps != null ? `Steps ${latestDaily.steps}` : null,
        ].filter(Boolean).join(" · ") || "Connected but fields unavailable for the latest day.",
      }
      : { label: "Garmin daily summary", detail: "No Garmin daily summary imported." },
    { label: "Recent Garmin activities", detail: `${activityCount} recent imported activities (tool-scoped).` },
    loadRows[0]
      ? { label: "Training load", detail: `Latest acute load ${loadRows[0].acute_load ?? "—"} on ${loadRows[0].load_day ?? "—"}.` }
      : { label: "Training load", detail: "No dimensional training load computed yet." },
  ];
  const factors = [...answer.factors, ...extraFactors];
  const enriched = { ...answer, factors };
  const { data: inserted, error } = await supabase.from("ai_recommendations").insert({
    user_id: user.id,
    kind: "coach",
    title: enriched.title,
    body: enriched.answer,
    factors,
    proposed_changes: enriched.proposedChanges,
    status: enriched.proposedChanges.length ? "pending" : "accepted",
  }).select("id").single();
  if (error) throw new Error(error.message);
  revalidatePath("/ai");
  revalidatePath("/home");
  revalidatePath("/plan");
  return { ...enriched, id: inserted?.id };
}

export async function saveLiveSession(input: {
  exerciseSlug: string;
  durationSeconds: number;
  manualReps: number;
  manualSets: number;
  cameraUsed: boolean;
  savePlaceholder: boolean;
  notes: string;
  model?: ModelFormPayload | null;
}) {
  const { supabase, user } = await limit("live_session", 30, 3600);
  if (!LIVE_EXERCISES.some((exercise) => exercise.slug === input.exerciseSlug)) {
    throw new Error("That exercise is not in the live library.");
  }
  const model = acceptedPose(input.model);
  const scored = Boolean(model && model.overall != null && model.metrics.length);
  const placeholder = !scored && input.savePlaceholder && input.exerciseSlug === "squat";
  const reps = clampInt(input.manualReps, 0, 2000);
  const analysisSource = scored || (model && !placeholder) ? "model" : placeholder ? "placeholder_demo" : reps > 0 ? "manual" : "unavailable";
  const { data, error } = await supabase.from("live_training_sessions").insert({
    user_id: user.id,
    exercise_slug: input.exerciseSlug,
    started_at: new Date(Date.now() - clampInt(input.durationSeconds, 0, 86_400) * 1000).toISOString(),
    ended_at: new Date().toISOString(),
    duration_seconds: clampInt(input.durationSeconds, 0, 86_400),
    camera_used: input.cameraUsed,
    manual_reps: reps,
    manual_sets: clampInt(input.manualSets, 1, 100),
    analysis_source: analysisSource,
    notes: input.notes.slice(0, 2000),
  }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "Live session was not saved.");
  if (scored && model) {
    const metrics = Object.fromEntries(model.metrics.map((metric) => [metric.key, { score: metric.score, label: metric.label, detail: metric.detail }]));
    await supabase.from("form_analysis").insert({
      session_id: data.id,
      exercise_slug: input.exerciseSlug,
      source: "model",
      is_placeholder: false,
      overall_score: model.overall,
      metrics,
      best_note: model.best,
      improve_note: model.improve,
    });
  } else if (placeholder) {
    await supabase.from("form_analysis").insert({
      session_id: data.id,
      exercise_slug: input.exerciseSlug,
      source: "placeholder_demo",
      is_placeholder: true,
      overall_score: 84,
      metrics: { depth: 92, knee_tracking: 78, torso: 85, tempo: 81 },
      best_note: "Placeholder example: consistent squat depth.",
      improve_note: "Placeholder example, not a measurement of this session.",
    });
  }
  if (model) {
    await supabase.from("pose_analysis").insert({
      session_id: data.id,
      source: "model",
      model_name: POSE_MODEL_NAME,
      frame_count: model.frameCount,
      payload: {
        reps: model.reps,
        visible_frames: model.frameCount,
        metrics: model.metrics,
        note: "2D camera estimate from pose_landmarker_lite. Not a lab or medical measurement.",
      },
    });
  }
  revalidatePath("/live");
  return { id: data.id };
}

function acceptedPose(input: ModelFormPayload | null | undefined) {
  if (!input || input.modelName !== POSE_MODEL_NAME) return null;
  if (!Number.isInteger(input.frameCount) || input.frameCount < MIN_POSE_FRAMES || input.frameCount > 20_000) return null;
  if (!Number.isInteger(input.reps) || input.reps < 0 || input.reps > 500) return null;
  if (!Array.isArray(input.metrics) || input.metrics.length > 8) return null;
  const metrics: ModelFormPayload["metrics"] = [];
  for (const metric of input.metrics) {
    if (!metric || typeof metric.key !== "string" || !/^[a-z0-9_]{1,40}$/.test(metric.key)) return null;
    if (typeof metric.label !== "string" || metric.label.length > 80) return null;
    if (typeof metric.detail !== "string" || metric.detail.length > 240) return null;
    if (typeof metric.score !== "number" || !Number.isFinite(metric.score) || metric.score < 0 || metric.score > 100) return null;
    metrics.push({ key: metric.key, label: metric.label, detail: metric.detail, score: Math.round(metric.score) });
  }
  const overall = metrics.length ? Math.round(metrics.reduce((sum, metric) => sum + metric.score, 0) / metrics.length) : null;
  return {
    frameCount: input.frameCount,
    reps: input.reps,
    metrics,
    best: typeof input.best === "string" ? input.best.slice(0, 240) : "",
    improve: typeof input.improve === "string" ? input.improve.slice(0, 240) : "",
    overall,
  };
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export async function updateTheme(theme: "system" | "light" | "dark") {
  if (theme !== "system" && theme !== "light" && theme !== "dark") return { ok: false };
  const { supabase, user } = await limit("settings", 60, 3600);
  const { error } = await supabase.from("user_settings").update({ theme }).eq("user_id", user.id);
  if (error) throw new Error(error.message);
  revalidatePath("/settings");
  return { ok: true };
}

export async function updateSettings(input: {
  unitSystem: "metric" | "imperial";
  distanceUnit: "km" | "mi";
  weightUnit: "kg" | "lb";
  theme: "system" | "light" | "dark";
  notifications: Record<string, boolean>;
}) {
  const { supabase, user } = await limit("settings", 30, 3600);
  const { error } = await supabase.from("user_settings").update({
    unit_system: input.unitSystem,
    distance_unit: input.distanceUnit,
    weight_unit: input.weightUnit,
    theme: input.theme,
    notify_workout: input.notifications.workout ?? true,
    notify_recovery: input.notifications.recovery ?? true,
    notify_conflicts: input.notifications.conflicts ?? true,
    notify_prs: input.notifications.prs ?? true,
    notify_events: input.notifications.events ?? true,
    notify_coach: input.notifications.coach ?? true,
    notify_plan_changes: input.notifications.plan ?? true,
  }).eq("user_id", user.id);
  if (error) throw new Error(error.message);
  revalidatePath("/settings");
  return { ok: true };
}

type PersonalEventInput = {
  name: string;
  category?: string;
  preset?: string;
  eventType?: string;
  date: string;
  /** Local wall-clock time HH:MM; combined with date + timezone into starts_at. */
  startTime?: string | null;
  timezone?: string | null;
  waveLabel?: string | null;
  checkInClosesAt?: string | null;
  bibPickup?: string | null;
  travelMinutes?: number | null;
  arrivalBufferMin?: number | null;
  distanceM: number | null;
  swimM?: number | null;
  bikeM?: number | null;
  runM?: number | null;
  goalTimeSeconds: number | null;
  location: string;
  priority?: "primary" | "secondary" | "practice";
  experienceLevel?: string | null;
  notes?: string;
  status?: "active" | "completed" | "cancelled";
};

function combineStartsAt(date: string, startTime: string | null | undefined, timeZone: string | null | undefined): string | null {
  if (!startTime || !/^\d{2}:\d{2}$/.test(startTime)) return null;
  // Interpret as wall time in the event timezone by building an ISO-like local and letting Postgres store timestamptz.
  // For deterministic storage we encode as UTC offset-naive ISO tagged with Z after converting via Intl when possible.
  const zone = timeZone || "Asia/Qatar";
  try {
    const probe = new Date(`${date}T${startTime}:00`);
    // Prefer storing the wall-clock as a timestamptz by composing from parts in the zone.
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    // Find UTC instant whose wall time in zone equals date+startTime.
    let guess = Date.parse(`${date}T${startTime}:00Z`);
    for (let i = 0; i < 4; i += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
      const asWall = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
      const target = `${date}T${startTime}`;
      const deltaMin = (Date.parse(`${target}:00Z`) - Date.parse(`${asWall}:00Z`)) / 60_000;
      if (!Number.isFinite(deltaMin) || Math.abs(deltaMin) < 1) break;
      guess += deltaMin * 60_000;
    }
    void probe;
    return new Date(guess).toISOString();
  } catch {
    return `${date}T${startTime}:00.000Z`;
  }
}

function eventTypeFromInput(input: PersonalEventInput) {
  return input.preset || input.eventType || input.category || "race";
}

function eventCoursePayload(input: PersonalEventInput, templateSlug: string | null) {
  return {
    swim_m: input.swimM ?? null,
    bike_m: input.bikeM ?? null,
    run_m: input.runM ?? null,
    template_slug: templateSlug,
    priority: input.priority ?? "primary",
    experience_level: input.experienceLevel ?? null,
    notes: input.notes ?? "",
    category: input.category ?? null,
  };
}

async function upsertEventPreparation(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  userId: string,
  eventId: string,
  startsOn: string,
  name: string,
  templateSlug: string | null,
  extras?: {
    fuelingPractice?: Record<string, unknown> | null;
    phasePlan?: unknown;
    priority?: "primary" | "secondary" | "practice";
    scheduleNotes?: string[];
  },
) {
  const { resolveEventTemplate } = await import("@/services/events/catalog");
  const { buildPhasePlan, readinessEvidence } = await import("@/services/events/templates");
  const template = templateSlug ? resolveEventTemplate(templateSlug) : null;
  const { data: athlete } = await supabase.from("athlete_profiles").select("timezone").eq("user_id", userId).maybeSingle();
  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const weeks = Math.max(1, Math.ceil((new Date(`${startsOn}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / (7 * 86400000)));
  const phasePlan = extras?.phasePlan
    ?? (template ? buildPhasePlan(template, weeks) : []);
  const { defaultChecklist } = await import("@/services/events/race-prep");
  const { data: existingPrep } = await supabase
    .from("event_preparation")
    .select("checklist, fueling_plan, race_day_plan, offline_revision")
    .eq("user_id", userId)
    .eq("event_id", eventId)
    .maybeSingle();
  const priority = extras?.priority ?? "primary";
  const checklist = Array.isArray(existingPrep?.checklist) && (existingPrep?.checklist as unknown[]).length
    ? existingPrep?.checklist
    : defaultChecklist(priority);

  await supabase.from("event_preparation").upsert({
    user_id: userId,
    event_id: eventId,
    template_slug: template?.slug ?? templateSlug,
    objective: name,
    phase_plan: phasePlan,
    readiness_evidence: template ? readinessEvidence(template, {}) : [],
    current_capabilities: template
      ? { weeksAvailable: weeks, minPrepWeeks: template.minPrepWeeks, shortPrep: weeks < template.minPrepWeeks }
      : { weeksAvailable: weeks },
    fueling_practice: extras?.fuelingPractice ?? {},
    checklist,
    schedule_notes: extras?.scheduleNotes ?? [],
    notes: template && weeks < template.minPrepWeeks
      ? "Preparation window is shorter than the template minimum. Volume stays conservative."
      : "",
  }, { onConflict: "user_id,event_id" });
}

/** Persist dated phases, adaptations, and an approval recommendation for an event change. */
async function runEventAwareRecalculation(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  userId: string,
  input: {
    trigger: "event_create" | "event_edit" | "event_cancel" | "event_complete" | "priority_change";
    eventId: string;
    endsOn?: string | null;
    templateSlug?: string | null;
    createProposal?: boolean;
    checkIn?: import("@/services/events/recovery").PostEventCheckIn | null;
    resultInput?: import("@/services/events/results-analysis").EventResultInput | null;
  },
) {
  const { recalculateForEvent, adaptationsToProposedChanges, planningEventsFromRows } = await import("@/services/events/recalculate");
  const { data: athlete } = await supabase.from("athlete_profiles").select("timezone, experience_level").eq("user_id", userId).maybeSingle();
  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const [{ data: eventRows }, { data: workouts }, { data: subjectEventSessions }, { data: readiness }, { data: prefs }] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, starts_on, ends_on, distance_m, swim_m, bike_m, run_m, goal_time_seconds, priority, status, discipline, event_type, course, template_slug")
      .eq("owner_user_id", userId)
      .is("deleted_at", null)
      .neq("status", "cancelled"),
    supabase
      .from("workouts")
      .select("id, scheduled_date, sport, title, duration_min, intensity, importance, status, expected_load, is_event_session, event_id")
      .eq("user_id", userId)
      .gte("scheduled_date", today)
      .is("deleted_at", null)
      .neq("status", "completed")
      .limit(200),
    // Keep completed / moved race sessions visible so recalculation never re-inserts them on later days.
    supabase
      .from("workouts")
      .select("id, scheduled_date, sport, title, duration_min, intensity, importance, status, expected_load, is_event_session, event_id")
      .eq("user_id", userId)
      .eq("event_id", input.eventId)
      .eq("is_event_session", true)
      .is("deleted_at", null)
      .limit(20),
    supabase
      .from("readiness_scores")
      .select("overall")
      .eq("user_id", userId)
      .order("scored_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("athlete_preferences")
      .select("dietary_pattern, allergies")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  const planning = planningEventsFromRows(eventRows ?? [], today);
  // Include subject even if just cancelled or completed (filtered out of active future events).
  // Keep the real starts_on — never rewrite a past race onto "today" or it will float forward.
  let events = planning;
  if (!events.some((row) => row.id === input.eventId) && (input.trigger === "event_cancel" || input.trigger === "event_complete")) {
    const subjectRaw = (eventRows ?? []).find((row) => row.id === input.eventId)
      ?? (await supabase.from("events").select("id, name, starts_on, ends_on, distance_m, swim_m, bike_m, run_m, goal_time_seconds, priority, status, discipline, event_type, course, template_slug").eq("id", input.eventId).maybeSingle()).data;
    if (subjectRaw) {
      const subject = planningEventsFromRows(
        [{ ...subjectRaw, status: "active" }],
        subjectRaw.starts_on,
      )[0];
      if (subject) {
        events = [...planning.filter((row) => row.id !== subject.id), subject];
      }
    }
  }
  if (!events.some((row) => row.id === input.eventId)) {
    return { ok: false as const, message: "Event not available for recalculation.", proposalCreated: false };
  }

  const subjectRow = (eventRows ?? []).find((row) => row.id === input.eventId);
  const result = recalculateForEvent({
    today,
    trigger: input.trigger,
    athlete: {
      experienceLevel: athlete?.experience_level ?? null,
      readinessOverall: readiness?.overall == null ? null : Number(readiness.overall),
      dietaryPattern: prefs?.dietary_pattern ?? null,
      allergies: prefs?.allergies ?? null,
    },
    events,
    subjectEventId: input.eventId,
    templateSlug: input.templateSlug ?? subjectRow?.template_slug ?? null,
    endsOn: input.endsOn ?? subjectRow?.ends_on ?? null,
    checkIn: input.checkIn ?? null,
    resultInput: input.resultInput ?? null,
    upcomingWorkouts: (() => {
      const byId = new Map<string, {
        id: string;
        date: string;
        sport: string;
        title: string;
        durationMin: number;
        intensity: string;
        importance: string;
        status: string;
        expectedLoad?: number;
        isEventSession: boolean;
        eventId?: string;
      }>();
      for (const row of [...(workouts ?? []), ...(subjectEventSessions ?? [])]) {
        byId.set(row.id, {
          id: row.id,
          date: row.scheduled_date,
          sport: row.sport,
          title: row.title,
          durationMin: row.duration_min,
          intensity: row.intensity,
          importance: row.importance ?? "supporting",
          status: row.status,
          expectedLoad: row.expected_load == null ? undefined : Number(row.expected_load),
          isEventSession: Boolean(row.is_event_session),
          eventId: row.event_id ?? undefined,
        });
      }
      return [...byId.values()];
    })(),
  });

  // Persist dated phases (replace set for this event).
  await supabase.from("event_training_phases").delete().eq("user_id", userId).eq("event_id", input.eventId);
  if (result.phases.length && input.trigger !== "event_cancel") {
    await supabase.from("event_training_phases").insert(
      result.phases.map((phase) => ({
        user_id: userId,
        event_id: input.eventId,
        phase: phase.phase,
        start_date: phase.startDate,
        end_date: phase.endDate,
        objectives: phase.objectives,
        adjustments: phase.adjustments,
        sort_order: phase.sortOrder,
      })),
    );
  }

  await upsertEventPreparation(
    supabase,
    userId,
    input.eventId,
    result.subject.startsOn,
    result.subject.name,
    input.templateSlug ?? subjectRow?.template_slug ?? null,
    {
      fuelingPractice: result.fuelingPractice,
      priority: result.subject.priority,
      phasePlan: result.phases.map((phase) => ({
        phase: phase.phase,
        focus: phase.objectives,
        startDate: phase.startDate,
        endDate: phase.endDate,
        weeksHint: Math.max(1, Math.ceil((Date.parse(`${phase.endDate}T00:00:00Z`) - Date.parse(`${phase.startDate}T00:00:00Z`)) / (7 * 86400000) + 1)),
      })),
      scheduleNotes: result.adaptations.slice(0, 12).map((row) => row.explanation),
    },
  );

  // Supersede prior pending adaptations for this event to keep recalculation idempotent.
  await supabase
    .from("training_adaptations")
    .update({ approval_status: "superseded" })
    .eq("user_id", userId)
    .eq("event_id", input.eventId)
    .eq("approval_status", "pending");

  // Date protection (event day / recovery day / unrelated pause) applies immediately.
  // Post-event recovery inserts and softening also apply immediately on complete.
  // Broader volume/intensity taper changes still need athlete approval.
  const isImmediateProtection = (key: string, type: string) =>
    type === "event_day_replace"
    || type === "add_recovery"
    || key.startsWith("recovery-day:")
    || key.startsWith("post-recovery-")
    || key.startsWith("taper-pause:")
    || (input.trigger === "event_complete" && (type === "reduce_intensity" || type === "reduce_volume" || type === "replace"));
  const approvalAdaptations = result.adaptations.filter((row) => !isImmediateProtection(row.idempotencyKey, row.adaptationType));
  const immediateAdaptations = result.adaptations.filter((row) => isImmediateProtection(row.idempotencyKey, row.adaptationType));

  let recommendationId: string | null = null;
  let proposalCreated = false;
  if (input.createProposal !== false && approvalAdaptations.length) {
    const { data: proposal } = await supabase.from("ai_recommendations").insert({
      user_id: userId,
      kind: input.trigger === "event_create" ? "event_create" : input.trigger === "event_cancel" ? "event_cancel" : "event_edit",
      title: result.summary.title,
      body: `${result.summary.body} Event day, day-before recovery, and unrelated taper pauses already apply.`,
      factors: result.summary.factors,
      proposed_changes: adaptationsToProposedChanges(approvalAdaptations),
      status: "pending",
    }).select("id").single();
    recommendationId = proposal?.id ?? null;
    proposalCreated = Boolean(recommendationId);
    if (recommendationId) {
      await supabase.from("notifications").insert({
        user_id: userId,
        kind: "plan",
        title: result.summary.title,
        body: result.compatibility.status === "Compatible"
          ? "Review proposed training adjustments for your event. Protected dates already apply."
          : `Event compatibility: ${result.compatibility.status}. Review proposed changes.`,
        href: "/home",
      });
    }
  }

  if (result.adaptations.length) {
    await supabase.from("training_adaptations").insert(
      result.adaptations.map((row) => ({
        user_id: userId,
        event_id: input.eventId,
        recommendation_id: recommendationId,
        original_workout_id: row.originalWorkoutId,
        original_snapshot: row.original ?? {},
        proposed_workout: row.proposed ?? {},
        adaptation_type: row.adaptationType,
        explanation: row.explanation,
        expected_impact: row.expectedImpact,
        approval_status: isImmediateProtection(row.idempotencyKey, row.adaptationType) ? "applied" : "pending",
        applied_at: isImmediateProtection(row.idempotencyKey, row.adaptationType) ? new Date().toISOString() : null,
        idempotency_key: row.idempotencyKey,
      })),
    );
  }
  void immediateAdaptations;

  // Apply date protection immediately: event day, day-before recovery, unrelated taper pauses.
  // On complete: apply post-event recovery day + soften hard sessions in the recovery window.
  // Broader volume/intensity taper proposals still require approval.
  if (input.trigger !== "event_cancel") {
    const immediateRemoveIds = result.adaptations
      .filter((row) =>
        (row.adaptationType === "event_day_replace" && row.originalWorkoutId && !row.proposed)
        || (row.adaptationType === "remove"
          && (row.idempotencyKey.startsWith("taper-pause:") || row.idempotencyKey.startsWith("recovery-day:"))
          && row.originalWorkoutId)
        || (row.adaptationType === "replace"
          && (row.idempotencyKey.startsWith("recovery-day:") || row.idempotencyKey.startsWith("post-recovery-day:"))
          && row.originalWorkoutId))
      .map((row) => row.originalWorkoutId!)
      .filter(Boolean);
    if (immediateRemoveIds.length) {
      await supabase
        .from("workouts")
        .update({
          deleted_at: new Date().toISOString(),
          why_text: input.trigger === "event_complete"
            ? "Replaced with post-event recovery — not a missed workout."
            : "Paused for event protection — not a missed workout.",
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", userId)
        .in("id", immediateRemoveIds)
        .neq("status", "completed")
        .is("deleted_at", null);
    }

    // Soften hard sessions that stay on the calendar (post-event adjust/soft only — not day replacements).
    const softUpdates = input.trigger === "event_complete"
      ? result.adaptations.filter((row) =>
        row.proposed
        && row.originalWorkoutId
        && (row.idempotencyKey.startsWith("post-recovery-adjust:") || row.idempotencyKey.startsWith("post-recovery-soft:"))
        && (row.adaptationType === "reduce_intensity" || row.adaptationType === "reduce_volume" || row.adaptationType === "replace"))
      : [];
    for (const row of softUpdates) {
      const proposed = row.proposed!;
      await supabase.from("workouts").update({
        title: proposed.title,
        sport: proposed.sport,
        duration_min: proposed.durationMin,
        intensity: proposed.intensity,
        expected_load: sessionLoad(proposed.durationMin, proposed.intensity as Intensity, proposed.sport as Sport),
        why_text: proposed.why ?? row.explanation,
        updated_at: new Date().toISOString(),
      }).eq("id", row.originalWorkoutId!).eq("user_id", userId).neq("status", "completed").is("deleted_at", null);
    }

    // Insert the event itself, and post-event recovery. The day before stays empty.
    const inserts = result.adaptations.filter((row) =>
      (row.adaptationType === "event_day_replace" && row.proposed?.isEventSession && row.proposed)
      || (row.adaptationType === "add_recovery" && row.proposed)
      || (row.adaptationType === "replace" && row.idempotencyKey.startsWith("post-recovery-day:") && row.proposed));
    for (const row of inserts) {
      const proposed = row.proposed!;
      const isEvent = Boolean(proposed.isEventSession);
      const isPostRecovery = input.trigger === "event_complete" || row.idempotencyKey.startsWith("post-recovery-");
      let existingQuery = supabase
        .from("workouts")
        .select("id")
        .eq("user_id", userId)
        .eq("scheduled_date", proposed.date)
        .is("deleted_at", null);
      if (isEvent) {
        existingQuery = existingQuery.eq("is_event_session", true).eq("event_id", input.eventId);
      } else if (isPostRecovery) {
        existingQuery = existingQuery.in("sport", ["recovery", "mobility"]);
      } else {
        existingQuery = existingQuery.eq("sport", "recovery").eq("title", "Recovery day");
      }
      const { data: existingSession } = await existingQuery.maybeSingle();
      if (existingSession) {
        if (!isEvent && isPostRecovery) {
          const { error: updateError } = await supabase.from("workouts").update({
            title: proposed.title,
            sport: proposed.sport,
            duration_min: proposed.durationMin,
            intensity: proposed.intensity,
            expected_load: Math.round(proposed.durationMin * 0.2),
            why_text: proposed.why ?? row.explanation,
            updated_at: new Date().toISOString(),
          }).eq("id", existingSession.id).eq("user_id", userId).neq("status", "completed");
          if (updateError) return { ok: false as const, message: updateError.message };
        }
        continue;
      }
      const conflict = await clearPlannedWorkoutConflict(supabase, userId, {
        date: proposed.date,
        sport: proposed.sport,
        title: proposed.title,
      });
      if (conflict) return { ok: false as const, message: conflict };
      const { error: insertError } = await supabase.from("workouts").insert({
        user_id: userId,
        scheduled_date: proposed.date,
        sport: proposed.sport,
        title: proposed.title,
        objective: proposed.objective ?? (isEvent ? "Event day" : "Recovery day"),
        duration_min: proposed.durationMin,
        intensity: proposed.intensity,
        expected_load: Math.round(proposed.durationMin * (isEvent ? 0.85 : 0.2)),
        importance: isEvent ? "key" : "optional",
        why_text: proposed.why ?? row.explanation,
        status: "planned",
        is_event_session: isEvent,
        event_id: isEvent ? input.eventId : null,
        structure: {
          isEventSession: isEvent,
          eventId: input.eventId,
          recoveryOnly: !isEvent,
          postEventRecovery: isPostRecovery,
          supportsEventIds: [input.eventId],
        },
      });
      if (insertError) return { ok: false as const, message: insertError.message };
    }
  }

  if (input.trigger === "event_complete") {
    const subjectStartsOn = result.subject.startsOn;
    // Pin any moved race session back to the competition date and mark it done so it
    // cannot keep appearing as Start/Moved on later Today views.
    await supabase
      .from("workouts")
      .update({
        status: "completed",
        scheduled_date: subjectStartsOn,
        why_text: "Event completed — race session marked done.",
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", userId)
      .eq("event_id", input.eventId)
      .eq("is_event_session", true)
      .is("deleted_at", null);
  }

  if (input.trigger === "event_cancel") {
    await supabase
      .from("workouts")
      .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("event_id", input.eventId)
      .eq("is_event_session", true)
      .neq("status", "completed")
      .is("deleted_at", null);
    await supabase.from("event_training_phases").delete().eq("user_id", userId).eq("event_id", input.eventId);
  }

  return {
    ok: true as const,
    proposalCreated,
    compatibility: result.compatibility.status,
    adaptationCount: result.adaptations.length,
    priorityRecommendation: result.priorityRecommendation,
  };
}

export async function createPersonalEvent(input: PersonalEventInput) {
  const { supabase, user } = await limit("event", 20, 3600);
  const { resolveEventTemplate } = await import("@/services/events/catalog");
  const { recommendEventPriority } = await import("@/services/events/priority");
  const eventType = eventTypeFromInput(input);
  const template = resolveEventTemplate(eventType);
  const distanceM = input.distanceM ?? template?.distanceM ?? null;
  const swimM = input.swimM ?? template?.swimM ?? null;
  const bikeM = input.bikeM ?? template?.bikeM ?? null;
  const runM = input.runM ?? template?.runM ?? null;
  const templateSlug = template?.slug ?? null;
  const course = eventCoursePayload({ ...input, swimM, bikeM, runM }, templateSlug);

  const { data: athlete } = await supabase.from("athlete_profiles").select("timezone, experience_level").eq("user_id", user.id).maybeSingle();
  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const { data: otherEvents } = await supabase
    .from("events")
    .select("name, starts_on, priority, distance_m")
    .eq("owner_user_id", user.id)
    .eq("status", "active")
    .is("deleted_at", null);
  const priorityAdvice = recommendEventPriority({
    distanceM,
    swimM,
    bikeM,
    runM,
    discipline: template?.discipline ?? input.category ?? eventType,
    templateSlug,
    experienceLevel: input.experienceLevel || athlete?.experience_level || null,
    otherEvents: (otherEvents ?? []).map((row) => ({
      startsOn: row.starts_on,
      priority: (row.priority as "primary" | "secondary" | "practice") || "primary",
      distanceM: row.distance_m == null ? null : Number(row.distance_m),
      name: row.name,
    })),
    eventDate: input.date,
    today,
  });
  const priority = input.priority ?? priorityAdvice.recommended;

  const eventTimezone = input.timezone || athlete?.timezone || "Asia/Qatar";
  const startsAt = combineStartsAt(input.date, input.startTime, eventTimezone);
  const { data: created, error } = await supabase.from("events").insert({
    owner_user_id: user.id,
    name: input.name,
    event_type: eventType,
    discipline: template?.discipline ?? input.category ?? eventType,
    starts_on: input.date,
    ends_on: input.date,
    starts_at: startsAt,
    timezone: eventTimezone,
    wave_label: input.waveLabel || null,
    check_in_closes_at: input.checkInClosesAt || null,
    bib_pickup: input.bibPickup || "",
    travel_minutes: input.travelMinutes ?? null,
    arrival_buffer_min: input.arrivalBufferMin ?? null,
    distance_m: distanceM,
    swim_m: swimM,
    bike_m: bikeM,
    run_m: runM,
    template_slug: templateSlug,
    priority,
    status: input.status ?? "active",
    experience_level: input.experienceLevel || null,
    athlete_notes: input.notes ?? "",
    goal_time_seconds: input.goalTimeSeconds,
    location: input.location,
    course: { ...course, priority_recommendation: priorityAdvice },
    description: template ? `Template: ${template.slug}` : (input.notes ?? ""),
  }).select("id, starts_on").single();
  if (error || !created) {
    return { ok: false as const, message: error?.message ?? "Event was not saved." };
  }
  let proposalCreated = false;
  let compatibility: string | null = null;
  try {
    const recalc = await runEventAwareRecalculation(supabase, user.id, {
      trigger: "event_create",
      eventId: created.id,
      endsOn: input.date,
      templateSlug,
      createProposal: true,
    });
    proposalCreated = recalc.ok ? Boolean(recalc.proposalCreated) : false;
    compatibility = recalc.ok ? recalc.compatibility : null;
  } catch (caught) {
    return {
      ok: false as const,
      message: caught instanceof Error ? caught.message : "Event saved, but adaptation setup failed.",
      id: created.id,
    };
  }
  revalidatePath("/events");
  revalidatePath("/home");
  revalidatePath("/plan");
  revalidatePath("/nutrition");
  return {
    ok: true as const,
    id: created.id,
    proposalCreated,
    compatibility,
    priorityRecommended: priorityAdvice.recommended,
    priorityRationale: priorityAdvice.rationale,
  };
}

export async function updatePersonalEvent(input: PersonalEventInput & { id: string }) {
  const { supabase, user } = await limit("event_update", 20, 3600);
  const { resolveEventTemplate } = await import("@/services/events/catalog");
  const { data: existing, error: existingError } = await supabase
    .from("events")
    .select("id, name, starts_on, distance_m, swim_m, bike_m, run_m, priority, goal_time_seconds, event_type, status")
    .eq("id", input.id)
    .eq("owner_user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (existingError || !existing) {
    return { ok: false as const, message: existingError?.message ?? "Event not found.", proposalCreated: false };
  }

  const eventType = eventTypeFromInput(input);
  const template = resolveEventTemplate(eventType);
  const distanceM = input.distanceM ?? template?.distanceM ?? null;
  const swimM = input.swimM ?? template?.swimM ?? null;
  const bikeM = input.bikeM ?? template?.bikeM ?? null;
  const runM = input.runM ?? template?.runM ?? null;
  const templateSlug = template?.slug ?? null;
  const course = eventCoursePayload({ ...input, swimM, bikeM, runM }, templateSlug);
  const { data: athleteForTz } = await supabase.from("athlete_profiles").select("timezone").eq("user_id", user.id).maybeSingle();
  const eventTimezone = input.timezone || athleteForTz?.timezone || "Asia/Qatar";
  const startsAt = combineStartsAt(input.date, input.startTime, eventTimezone);
  const materialChange = existing.starts_on !== input.date
    || Number(existing.distance_m ?? 0) !== Number(distanceM ?? 0)
    || Number(existing.swim_m ?? 0) !== Number(swimM ?? 0)
    || Number(existing.bike_m ?? 0) !== Number(bikeM ?? 0)
    || Number(existing.run_m ?? 0) !== Number(runM ?? 0)
    || (existing.priority ?? "primary") !== (input.priority ?? "primary")
    || existing.event_type !== eventType
    || (existing.status ?? "active") !== (input.status ?? "active")
    || Boolean(input.startTime)
    || Boolean(input.timezone);

  const nextStatus = input.status ?? "active";
  const { error } = await supabase.from("events").update({
    name: input.name,
    event_type: eventType,
    discipline: template?.discipline ?? input.category ?? eventType,
    starts_on: input.date,
    ends_on: input.date,
    starts_at: startsAt,
    timezone: eventTimezone,
    wave_label: input.waveLabel || null,
    check_in_closes_at: input.checkInClosesAt || null,
    bib_pickup: input.bibPickup || "",
    travel_minutes: input.travelMinutes ?? null,
    arrival_buffer_min: input.arrivalBufferMin ?? null,
    distance_m: distanceM,
    swim_m: swimM,
    bike_m: bikeM,
    run_m: runM,
    template_slug: templateSlug,
    priority: input.priority ?? "primary",
    status: nextStatus,
    experience_level: input.experienceLevel || null,
    athlete_notes: input.notes ?? "",
    goal_time_seconds: input.goalTimeSeconds,
    location: input.location,
    course,
    description: template ? `Template: ${template.slug}` : (input.notes ?? ""),
    updated_at: new Date().toISOString(),
  }).eq("id", input.id).eq("owner_user_id", user.id);
  if (error) return { ok: false as const, message: error.message, proposalCreated: false };

  let proposalCreated = false;
  try {
    if (nextStatus === "cancelled") {
      const recalc = await runEventAwareRecalculation(supabase, user.id, {
        trigger: "event_cancel",
        eventId: input.id,
        templateSlug,
        createProposal: true,
      });
      proposalCreated = recalc.ok ? Boolean(recalc.proposalCreated) : false;
    } else if (materialChange) {
      const recalc = await runEventAwareRecalculation(supabase, user.id, {
        trigger: nextStatus === "completed" ? "event_complete" : "event_edit",
        eventId: input.id,
        endsOn: input.date,
        templateSlug,
        createProposal: nextStatus !== "completed",
      });
      proposalCreated = recalc.ok ? Boolean(recalc.proposalCreated) : false;
    } else {
      await upsertEventPreparation(supabase, user.id, input.id, input.date, input.name, templateSlug);
    }
  } catch (caught) {
    return {
      ok: false as const,
      message: caught instanceof Error ? caught.message : "Event updated, but preparation setup failed.",
      proposalCreated: false,
    };
  }

  revalidatePath("/events");
  revalidatePath(`/events/${input.id}`);
  revalidatePath(`/events/${input.id}/prep`);
  revalidatePath("/home");
  revalidatePath("/plan");
  revalidatePath("/nutrition");
  return { ok: true as const, proposalCreated };
}

export async function saveRacePrepState(input: {
  eventId: string;
  checklist?: unknown;
  raceDayPlan?: unknown;
  fuelingPlan?: unknown;
  offlineRevision?: number | null;
  clearOfflinePending?: boolean;
}) {
  const { supabase, user } = await limit("race_prep", 60, 3600);
  const { data: event } = await supabase
    .from("events")
    .select("id, name, starts_on, priority")
    .eq("id", input.eventId)
    .eq("owner_user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!event) return { ok: false as const, message: "Event not found." };

  const { data: existing } = await supabase
    .from("event_preparation")
    .select("id, offline_revision, checklist, race_day_plan, fueling_plan")
    .eq("user_id", user.id)
    .eq("event_id", input.eventId)
    .maybeSingle();

  const nextRevision = Math.max(
    (existing?.offline_revision ?? 0) + 1,
    (input.offlineRevision ?? 0) + 1,
  );

  const payload = {
    user_id: user.id,
    event_id: input.eventId,
    objective: event.name,
    checklist: input.checklist ?? existing?.checklist ?? [],
    race_day_plan: input.raceDayPlan ?? existing?.race_day_plan ?? {},
    fueling_plan: input.fuelingPlan ?? existing?.fueling_plan ?? {},
    offline_revision: nextRevision,
    offline_pending: input.clearOfflinePending === false,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabase.from("event_preparation").upsert(payload, { onConflict: "user_id,event_id" });
  if (error) return { ok: false as const, message: error.message };

  revalidatePath("/home");
  revalidatePath(`/events/${input.eventId}`);
  revalidatePath(`/events/${input.eventId}/prep`);
  revalidatePath("/nutrition");
  return { ok: true as const, offlineRevision: nextRevision };
}

export async function resolveEventPriorityConflict(input: {
  primaryEventId: string;
  secondaryEventId: string;
}) {
  const { supabase, user } = await limit("event_priority", 20, 3600);
  const { error: primaryError } = await supabase
    .from("events")
    .update({ priority: "primary", updated_at: new Date().toISOString() })
    .eq("id", input.primaryEventId)
    .eq("owner_user_id", user.id);
  if (primaryError) return { ok: false as const, message: primaryError.message };
  const { error: secondaryError } = await supabase
    .from("events")
    .update({ priority: "secondary", updated_at: new Date().toISOString() })
    .eq("id", input.secondaryEventId)
    .eq("owner_user_id", user.id);
  if (secondaryError) return { ok: false as const, message: secondaryError.message };

  await runEventAwareRecalculation(supabase, user.id, {
    trigger: "priority_change",
    eventId: input.primaryEventId,
    createProposal: true,
  });
  await runEventAwareRecalculation(supabase, user.id, {
    trigger: "priority_change",
    eventId: input.secondaryEventId,
    createProposal: true,
  });

  revalidatePath("/home");
  revalidatePath("/events");
  revalidatePath("/plan");
  return { ok: true as const };
}

/** Soft-delete an athlete event, then recalculate the future schedule around remaining events. */
export async function deletePersonalEvent(input: { id: string }) {
  const { supabase, user } = await limit("event_delete", 20, 3600);
  const { data: existing, error: existingError } = await supabase
    .from("events")
    .select("id, name, starts_on, priority, template_slug, status")
    .eq("id", input.id)
    .eq("owner_user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (existingError || !existing) {
    return { ok: false as const, message: existingError?.message ?? "Event not found.", deleted: false, replanOk: false, weekHref: null as string | null };
  }

  const now = new Date().toISOString();
  const { error } = await supabase.from("events").update({
    status: "cancelled",
    deleted_at: now,
    updated_at: now,
  }).eq("id", input.id).eq("owner_user_id", user.id).is("deleted_at", null);
  if (error) {
    return { ok: false as const, message: error.message, deleted: false, replanOk: false, weekHref: null as string | null };
  }

  const weekHref = `/plan?week=${existing.starts_on.slice(0, 10)}&tab=schedule`;
  let replanOk = true;
  let proposalCreated = false;
  let message = `"${existing.name}" was deleted. The schedule around ${existing.starts_on} will update for remaining events.`;
  try {
    const recalc = await runEventAwareRecalculation(supabase, user.id, {
      trigger: "event_cancel",
      eventId: input.id,
      templateSlug: existing.template_slug,
      createProposal: true,
    });
    proposalCreated = recalc.ok ? Boolean(recalc.proposalCreated) : false;
    if (!recalc.ok) {
      replanOk = false;
      message = `"${existing.name}" was deleted, but plan recalculation failed. Retry the plan update without deleting again.`;
    } else if (proposalCreated) {
      message = `"${existing.name}" was deleted. Review proposed plan changes on Today.`;
    }
  } catch (caught) {
    replanOk = false;
    message = caught instanceof Error
      ? `"${existing.name}" was deleted, but plan recalculation failed: ${caught.message}`
      : `"${existing.name}" was deleted, but plan recalculation failed.`;
  }

  revalidatePath("/events");
  revalidatePath(`/events/${input.id}`);
  revalidatePath(`/events/${input.id}/prep`);
  revalidatePath("/home");
  revalidatePath("/plan");
  revalidatePath("/nutrition");
  return {
    ok: true as const,
    deleted: true,
    replanOk,
    proposalCreated,
    message,
    weekHref,
    eventName: existing.name,
    eventDate: existing.starts_on,
    wasPrimary: (existing.priority ?? "primary") === "primary",
  };
}

/** Retry plan recalculation after a successful event delete/edit when replan previously failed. */
export async function retryEventReplan(input: {
  eventId: string;
  trigger?: "event_cancel" | "event_edit" | "event_create";
}) {
  const { supabase, user } = await limit("event_replan", 20, 3600);
  const trigger = input.trigger ?? "event_cancel";
  try {
    const { data: event } = await supabase
      .from("events")
      .select("id, template_slug, starts_on")
      .eq("id", input.eventId)
      .eq("owner_user_id", user.id)
      .maybeSingle();
    const recalc = await runEventAwareRecalculation(supabase, user.id, {
      trigger,
      eventId: input.eventId,
      endsOn: event?.starts_on ?? null,
      templateSlug: event?.template_slug ?? null,
      createProposal: true,
    });
    revalidatePath("/events");
    revalidatePath("/home");
    revalidatePath("/plan");
    if (!recalc.ok) {
      return { ok: false as const, message: recalc.message || "Plan recalculation failed." };
    }
    return { ok: true as const, proposalCreated: Boolean(recalc.proposalCreated) };
  } catch (caught) {
    return {
      ok: false as const,
      message: caught instanceof Error ? caught.message : "Plan recalculation failed.",
    };
  }
}

export async function coachFeedback(athleteId: string, body: string, workoutId: string | null) {
  const { supabase, user } = await limit("coach_feedback", 30, 3600);
  const { error } = await supabase.from("coach_feedback").insert({
    coach_id: user.id,
    athlete_id: athleteId,
    workout_id: workoutId,
    body,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/coach");
  return { ok: true };
}

export async function inviteAthlete(athleteId: string) {
  const { supabase, user } = await limit("coach_invite", 20, 3600);
  const { error } = await supabase.from("coach_athletes").insert({ coach_id: user.id, athlete_id: athleteId, status: "pending" });
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function respondToCoach(id: string, accept: boolean) {
  const { supabase } = await limit("coach_response", 20, 3600);
  const { error } = await supabase.from("coach_athletes").update({ status: accept ? "active" : "revoked" }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/settings");
  return { ok: true };
}

export async function signOut() {
  const { supabase } = await requireUser();
  await supabase.auth.signOut();
  redirect("/login");
}

export async function markNotificationsRead() {
  const { supabase, user } = await limit("notifications", 30, 3600);
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", user.id).is("read_at", null);
  revalidatePath("/notifications");
  return { ok: true };
}

export async function submitFeedback(body: string) {
  const text = z.string().trim().min(4).max(2000).parse(body);
  const { supabase, user } = await limit("feedback", 10, 3600);
  const { error } = await supabase.from("product_feedback").insert({ user_id: user.id, body: text });
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function createGym(input: { name: string; location: string }) {
  const name = z.string().trim().min(2).max(80).parse(input.name);
  const { supabase, user } = await limit("gym", 12, 3600);
  const { error } = await supabase.from("gyms").insert({
    name,
    location: input.location.slice(0, 120),
    owner_id: user.id,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/gym");
  return { ok: true };
}

export async function addGymCamera(input: {
  gymId: string;
  name: string;
  location: string;
  mode: "qr_checkin" | "session_assignment" | "authenticated_device" | "manual";
}) {
  const { supabase } = await limit("gym_camera", 20, 3600);
  const { error } = await supabase.from("gym_cameras").insert({
    gym_id: input.gymId,
    name: input.name.slice(0, 80),
    location: input.location.slice(0, 120),
    identification_mode: input.mode,
    facial_recognition_enabled: false,
    status: "offline",
  });
  if (error) throw new Error(error.message);
  revalidatePath("/gym");
  return { ok: true };
}

export async function addGymEquipment(input: { gymId: string; name: string; quantity: number }) {
  const { supabase } = await limit("gym_equipment", 30, 3600);
  const { error } = await supabase.from("gym_equipment").insert({
    gym_id: input.gymId,
    name: input.name.slice(0, 80),
    quantity: Math.max(1, Math.round(input.quantity)),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/gym");
  return { ok: true };
}

export async function createEventOrganization(name: string) {
  const label = z.string().trim().min(2).max(80).parse(name);
  const { supabase, user } = await limit("event_org", 10, 3600);
  const { error } = await supabase.from("event_organizations").insert({ name: label, owner_id: user.id });
  if (error) throw new Error(error.message);
  revalidatePath("/event-admin");
  return { ok: true };
}

export async function createManagedEvent(input: {
  organizationId: string;
  name: string;
  eventType: string;
  date: string;
  location: string;
  distanceM: number | null;
}) {
  const { supabase } = await limit("managed_event", 20, 3600);
  const { error } = await supabase.from("events").insert({
    organization_id: input.organizationId,
    name: input.name.slice(0, 120),
    event_type: input.eventType.slice(0, 80),
    discipline: input.eventType.slice(0, 80),
    starts_on: input.date,
    location: input.location.slice(0, 120),
    distance_m: input.distanceM,
    is_public: true,
    description: "Created from the event desk.",
  });
  if (error) throw new Error(error.message);
  revalidatePath("/event-admin");
  return { ok: true };
}

export async function recordEventResult(input: {
  eventId: string;
  athleteId: string;
  finishSeconds: number;
  splits: number[];
}) {
  const { supabase } = await limit("event_result", 30, 3600);
  const { data: registration, error: registrationError } = await supabase.from("event_registrations").upsert({
    event_id: input.eventId,
    user_id: input.athleteId,
    status: "finished",
  }, { onConflict: "event_id,user_id" }).select("id").single();
  if (registrationError || !registration) throw new Error(registrationError?.message ?? "Registration was not saved.");
  const splits = input.splits.filter((split) => split > 0).slice(0, 50);
  const analysis = splitConsistency(splits);
  const distance = splits.length ? splits.length * 1000 : null;
  const { error } = await supabase.from("event_results").upsert({
    registration_id: registration.id,
    finish_time_seconds: input.finishSeconds,
    pace_sec_per_km: distance ? input.finishSeconds / (distance / 1000) : null,
    splits,
    consistency_score: analysis.consistency,
    technique_note: "Technique was not scored. Tamreen does not infer mechanics without camera data from a real model.",
    ai_insight: analysis.insight,
  }, { onConflict: "registration_id" });
  if (error) throw new Error(error.message);
  revalidatePath("/event-admin");
  revalidatePath("/events");
  return { ok: true };
}

/** Athlete post-event check-in → recovery plan + result analysis. */
export async function completeEventCheckIn(input: {
  eventId: string;
  completed: boolean;
  completionStatus: "finished" | "dnf" | "dns" | "partial";
  actualDistanceM?: number | null;
  finishTimeSeconds?: number | null;
  avgHeartRate?: number | null;
  perceivedExertion?: number | null;
  fatigueLevel?: number | null;
  muscleSoreness?: number | null;
  painOrInjury?: boolean;
  sleepQuality?: number | null;
  readyToResume?: boolean | null;
  concerningSymptoms?: string[];
  conditions?: string;
  comments?: string;
}) {
  const { supabase, user } = await limit("event_checkin", 20, 3600);
  const { data: event } = await supabase
    .from("events")
    .select("id, name, starts_on, ends_on, distance_m, swim_m, bike_m, run_m, goal_time_seconds, priority, discipline, event_type, status, template_slug")
    .eq("id", input.eventId)
    .eq("owner_user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!event) return { ok: false as const, message: "Event not found." };

  const registrationStatus =
    input.completionStatus === "finished" ? "finished"
      : input.completionStatus === "dns" ? "dns"
        : input.completionStatus === "dnf" || input.completionStatus === "partial" ? "dnf"
          : "finished";
  const { data: registration, error: registrationError } = await supabase.from("event_registrations").upsert({
    event_id: input.eventId,
    user_id: user.id,
    status: registrationStatus,
  }, { onConflict: "event_id,user_id" }).select("id").single();
  if (registrationError || !registration) {
    return { ok: false as const, message: registrationError?.message ?? "Registration was not saved." };
  }

  const { analyzeEventResult } = await import("@/services/events/results-analysis");
  const { planningEventsFromRows } = await import("@/services/events/recalculate");
  const { buildPostEventRecovery } = await import("@/services/events/recovery");
  const planning = planningEventsFromRows([{ ...event, status: "active" }], event.starts_on);
  const subject = planning[0];
  const performance = subject
    ? analyzeEventResult(subject, {
      targetTimeSeconds: event.goal_time_seconds,
      finishTimeSeconds: input.finishTimeSeconds,
      actualDistanceM: input.actualDistanceM,
      expectedDistanceM: event.distance_m == null ? null : Number(event.distance_m),
      perceivedExertion: input.perceivedExertion,
      avgHeartRate: input.avgHeartRate,
      completionStatus: input.completionStatus,
      conditions: input.conditions,
    })
    : null;

  const distance = input.actualDistanceM ?? (event.distance_m == null ? null : Number(event.distance_m));
  const { data: resultRow, error: resultError } = await supabase.from("event_results").upsert({
    registration_id: registration.id,
    finish_time_seconds: input.finishTimeSeconds ?? null,
    actual_distance_m: distance,
    pace_sec_per_km: performance?.measured.paceSecPerKm,
    avg_heart_rate: input.avgHeartRate ?? null,
    perceived_exertion: input.perceivedExertion ?? null,
    fatigue_level: input.fatigueLevel ?? null,
    muscle_soreness: input.muscleSoreness ?? null,
    pain_or_injury: Boolean(input.painOrInjury),
    sleep_quality: input.sleepQuality ?? null,
    ready_to_resume: input.readyToResume ?? null,
    conditions: input.conditions ?? "",
    athlete_comments: input.comments ?? "",
    completion_status: input.completionStatus,
    analysis: performance ?? {},
    ai_insight: performance?.summary ?? "",
    technique_note: "Technique was not scored from this check-in.",
    splits: [],
  }, { onConflict: "registration_id" }).select("id").single();
  if (resultError) return { ok: false as const, message: resultError.message };

  await supabase.from("events").update({
    status: "completed",
    updated_at: new Date().toISOString(),
  }).eq("id", input.eventId).eq("owner_user_id", user.id);

  // Drop completed event from further training focus: promote the next secondary
  // (or practice) to primary. If nothing remains, plan generation falls back to
  // the athlete's onboarding primary goal via pickAnchorEvent → null.
  const { pickNextPrimaryAfterCompletion } = await import("@/services/events/priority-promotion");
  const { todayInTimeZone } = await import("@/lib/utils");
  const { data: athleteTz } = await supabase
    .from("athlete_profiles")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  const today = todayInTimeZone(athleteTz?.timezone || "Asia/Qatar");
  const { data: remainingEvents } = await supabase
    .from("events")
    .select("id, name, starts_on, priority, status")
    .eq("owner_user_id", user.id)
    .is("deleted_at", null)
    .neq("id", input.eventId)
    .neq("status", "cancelled")
    .neq("status", "completed")
    .gte("starts_on", today)
    .order("starts_on");
  const nextPrimary = pickNextPrimaryAfterCompletion(
    (remainingEvents ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      startsOn: row.starts_on,
      priority: (row.priority as "primary" | "secondary" | "practice") || "secondary",
      status: row.status,
    })),
    input.eventId,
  );
  if (nextPrimary && nextPrimary.priority !== "primary") {
    await supabase
      .from("events")
      .update({ priority: "primary", updated_at: new Date().toISOString() })
      .eq("id", nextPrimary.id)
      .eq("owner_user_id", user.id);
    await runEventAwareRecalculation(supabase, user.id, {
      trigger: "priority_change",
      eventId: nextPrimary.id,
      createProposal: true,
    });
  }

  const recovery = subject
    ? buildPostEventRecovery(subject, event.ends_on || event.starts_on, {
      completed: input.completed,
      completionStatus: input.completionStatus,
      actualDistanceM: input.actualDistanceM,
      finishTimeSeconds: input.finishTimeSeconds,
      difficulty: input.perceivedExertion,
      fatigueLevel: input.fatigueLevel,
      muscleSoreness: input.muscleSoreness,
      painOrInjury: input.painOrInjury,
      sleepQuality: input.sleepQuality,
      readyToResume: input.readyToResume,
      concerningSymptoms: (input.concerningSymptoms ?? []).filter((s): s is "chest_pain" | "fainting" | "severe_pain" | "suspected_injury" | "shortness_of_breath_at_rest" =>
        ["chest_pain", "fainting", "severe_pain", "suspected_injury", "shortness_of_breath_at_rest"].includes(s)),
      comments: input.comments,
    })
    : null;

  if (recovery) {
    await supabase.from("event_recovery").upsert({
      user_id: user.id,
      event_id: input.eventId,
      result_id: resultRow?.id ?? null,
      status: recovery.status,
      recovery_days: recovery.recoveryDays,
      start_date: recovery.startDate,
      end_date: recovery.endDate,
      restrictions: recovery.restrictions,
      recommendations: recovery.recommendations,
      athlete_feedback: {
        fatigueLevel: input.fatigueLevel,
        muscleSoreness: input.muscleSoreness,
        painOrInjury: input.painOrInjury,
        sleepQuality: input.sleepQuality,
        readyToResume: input.readyToResume,
        concerningSymptoms: input.concerningSymptoms ?? [],
      },
      medical_guidance: recovery.medicalGuidance,
      data_origin: "system",
    }, { onConflict: "user_id,event_id" });

    if (recovery.seekCare) {
      await supabase.from("notifications").insert({
        user_id: user.id,
        kind: "recovery",
        title: "Seek medical guidance",
        body: recovery.medicalGuidance,
        href: `/events/${input.eventId}`,
      });
    } else {
      await supabase.from("notifications").insert({
        user_id: user.id,
        kind: "recovery",
        title: `Post-event recovery · ${event.name}`,
        body: `About ${recovery.recoveryDays} easy days. Complete recovery sessions before returning to hard training.`,
        href: `/events/${input.eventId}`,
      });
    }
  }

  const checkInPayload = {
    completed: input.completed,
    completionStatus: input.completionStatus,
    actualDistanceM: input.actualDistanceM,
    finishTimeSeconds: input.finishTimeSeconds,
    difficulty: input.perceivedExertion,
    fatigueLevel: input.fatigueLevel,
    muscleSoreness: input.muscleSoreness,
    painOrInjury: input.painOrInjury,
    sleepQuality: input.sleepQuality,
    readyToResume: input.readyToResume,
    concerningSymptoms: (input.concerningSymptoms ?? []).filter((s): s is "chest_pain" | "fainting" | "severe_pain" | "suspected_injury" | "shortness_of_breath_at_rest" =>
      ["chest_pain", "fainting", "severe_pain", "suspected_injury", "shortness_of_breath_at_rest"].includes(s)),
    comments: input.comments,
  } as const;

  await runEventAwareRecalculation(supabase, user.id, {
    trigger: "event_complete",
    eventId: input.eventId,
    endsOn: event.ends_on || event.starts_on,
    templateSlug: event.template_slug,
    createProposal: false,
    checkIn: checkInPayload,
    resultInput: {
      targetTimeSeconds: event.goal_time_seconds,
      finishTimeSeconds: input.finishTimeSeconds,
      actualDistanceM: input.actualDistanceM,
      expectedDistanceM: event.distance_m == null ? null : Number(event.distance_m),
      perceivedExertion: input.perceivedExertion,
      avgHeartRate: input.avgHeartRate,
      completionStatus: input.completionStatus,
      conditions: input.conditions,
    },
  });

  revalidatePath("/events");
  revalidatePath(`/events/${input.eventId}`);
  revalidatePath("/home");
  revalidatePath("/plan");
  revalidatePath("/recovery");
  revalidatePath("/nutrition");
  return { ok: true as const, seekCare: Boolean(recovery?.seekCare), recoveryDays: recovery?.recoveryDays ?? 0 };
}

function splitConsistency(splits: number[]): { consistency: number | null; insight: string } {
  if (splits.length < 3) {
    return {
      consistency: null,
      insight: "Fewer than three kilometre splits were entered, so consistency was not scored.",
    };
  }
  const mean = splits.reduce((sum, split) => sum + split, 0) / splits.length;
  const variance = splits.reduce((sum, split) => sum + (split - mean) ** 2, 0) / splits.length;
  const cv = Math.sqrt(variance) / mean;
  const consistency = Math.round(Math.max(0, Math.min(100, 100 - cv * 180)));
  let slowestIndex = 0;
  splits.forEach((split, index) => {
    if (split > splits[slowestIndex]) slowestIndex = index;
  });
  return {
    consistency,
    insight: `Consistency is ${consistency} from the coefficient of variation of the entered splits. The slowest split is kilometre ${slowestIndex + 1}. This uses the times that were entered. It is not a camera measurement.`,
  };
}

function toPlanned(row: {
  scheduled_date: string;
  sport: string;
  title: string;
  objective?: string | null;
  duration_min: number;
  intensity: string;
  expected_load?: number | null;
  importance?: string | null;
  recovery_hours?: number | null;
  why_text?: string | null;
  status?: string | null;
  is_event_session?: boolean | null;
  event_id?: string | null;
  structure?: Record<string, unknown> | null;
}): PlannedSession {
  const sport = row.sport as Sport;
  const intensity = row.intensity as Intensity;
  const lower = row.title.toLowerCase().includes("lower") || row.title.toLowerCase().includes("long") || sport === "running";
  const structure = (row.structure && typeof row.structure === "object" ? row.structure : {}) as Record<string, unknown>;
  const isEventSession = Boolean(row.is_event_session || structure.isEventSession || intensity === "race");
  return {
    date: row.scheduled_date,
    sport,
    title: row.title,
    objective: row.objective ?? "",
    durationMin: row.duration_min,
    intensity,
    expectedLoad: Number(row.expected_load ?? 0),
    importance: (row.importance as PlannedSession["importance"]) ?? "supporting",
    recoveryHours: row.recovery_hours ?? 24,
    why: row.why_text ?? "",
    lowerBody: lower,
    quality: ["tempo", "threshold", "vo2", "race"].includes(intensity),
    phase: "build",
    structure: {
      ...structure,
      isEventSession,
      eventId: row.event_id ?? structure.eventId ?? null,
      status: row.status ?? null,
    },
    zones: {},
    exercises: [],
  };
}

async function refreshScores(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], userId: string) {
  const { data: athlete } = await supabase.from("athlete_profiles").select("*").eq("user_id", userId).single();
  const { data: profile } = await supabase.from("profiles").select("sex").eq("id", userId).single();
  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const since = new Date(`${today}T00:00:00Z`);
  since.setUTCDate(since.getUTCDate() - 28);
  const [{ data: planned }, { data: completed }, { data: linkedCompletions }, { data: runs }, { data: recovery }, { data: goal }] = await Promise.all([
    supabase.from("workouts").select("id", { count: "exact" }).eq("user_id", userId).gte("scheduled_date", since.toISOString().slice(0, 10)).lte("scheduled_date", today).is("deleted_at", null),
    supabase.from("completed_workouts").select("id, sport, load, started_at").eq("user_id", userId).gte("started_at", since.toISOString()),
    supabase.from("completed_workouts").select("workout_id").eq("user_id", userId).gte("started_at", since.toISOString()).not("workout_id", "is", null),
    supabase.from("running_sessions").select("distance_m, duration_seconds, session_type").eq("user_id", userId).order("id", { ascending: false }).limit(12),
    supabase.from("recovery_logs").select("*").eq("user_id", userId).order("logged_on", { ascending: false }).limit(7),
    supabase.from("athlete_goals").select("is_primary, goals(slug)").eq("user_id", userId).eq("is_primary", true).maybeSingle(),
  ]);
  const goalJoin = goal?.goals as { slug?: string } | { slug?: string }[] | null;
  const primary = (Array.isArray(goalJoin) ? goalJoin[0]?.slug : goalJoin?.slug) ?? "general_hybrid";
  const latestRecovery = recovery?.[0];
  const acute = (completed ?? []).filter((row) => Date.parse(row.started_at) > Date.now() - 7 * 86_400_000).reduce((sum, row) => sum + Number(row.load ?? 0), 0);
  const chronic = (completed ?? []).reduce((sum, row) => sum + Number(row.load ?? 0), 0) / 4;
  const lower48 = (completed ?? []).filter((row) => ["running", "strength"].includes(row.sport) && Date.parse(row.started_at) > Date.now() - 2 * 86_400_000).reduce((sum, row) => sum + Number(row.load ?? 0), 0);
  const hard48 = (completed ?? []).filter((row) => Date.parse(row.started_at) > Date.now() - 2 * 86_400_000).reduce((sum, row) => sum + Number(row.load ?? 0), 0);
  if (latestRecovery) {
    const readiness = scoreReadiness({
      sleepHours: latestRecovery.sleep_hours,
      sleepQuality: latestRecovery.sleep_quality,
      soreness: latestRecovery.soreness,
      fatigue: latestRecovery.fatigue,
      motivation: latestRecovery.motivation,
      stress: latestRecovery.stress,
      hrv: latestRecovery.hrv,
      hrvBaseline: null,
      severeSymptoms: latestRecovery.severe_symptoms ?? [],
      acuteLoad: acute,
      chronicLoad: Math.max(chronic, 1),
      lowerBodyLoad48h: lower48,
      hardEnduranceLoad48h: hard48,
      loggedOn: typeof latestRecovery.logged_on === "string" ? latestRecovery.logged_on : null,
    });
    await supabase.from("readiness_scores").upsert({
      user_id: userId,
      scored_on: today,
      overall: readiness.overall,
      sleep: readiness.sleep,
      recovery: readiness.recovery,
      recent_load: readiness.recentLoad,
      muscle_fatigue: readiness.muscleFatigue,
      cardio_fatigue: readiness.cardioFatigue,
      train_recommendation: readiness.trainRecommendation,
      explanation: readiness.explanation,
      factors: readiness.factors,
      blocked_for_safety: readiness.blockedForSafety,
    }, { onConflict: "user_id,scored_on" });
  }
  const tenK = (runs ?? []).find((run) => Math.abs(Number(run.distance_m) - 10000) / 10000 < 0.05);
  const pace = tenK ? Number(tenK.duration_seconds) / (Number(tenK.distance_m) / 1000) : athlete?.reported_10k_seconds ? athlete.reported_10k_seconds / 10 : null;
  const target = primary === "improve_10k" ? 300 : athlete?.reported_10k_seconds ? athlete.reported_10k_seconds / 10 : 300;
  const parts = [
    strengthScore({
      sex: profile?.sex ?? null,
      weightKg: athlete?.weight_kg ?? null,
      squatKg: athlete?.squat_kg ?? null,
      benchKg: athlete?.bench_kg ?? null,
      deadliftKg: athlete?.deadlift_kg ?? null,
    }),
    runningScore(pace, pace ? target : null),
    cyclingScore(athlete?.ftp_watts ?? null, athlete?.weight_kg ?? null),
    swimmingScore(athlete?.swim_100m_seconds ?? null),
    consistencyScore(new Set((linkedCompletions ?? []).map((row) => row.workout_id)).size, planned?.length ?? 0),
  ].filter((score): score is NonNullable<typeof score> => Boolean(score));
  const combined = overallScore(parts, primary);
  const rows = [...parts, combined].filter((score): score is NonNullable<typeof score> => Boolean(score)).map((score) => ({
    user_id: userId,
    scored_on: today,
    dimension: score.dimension,
    score: score.score,
    explanation: score.explanation,
    factors: score.factors,
    sample_size: score.sampleSize,
  }));
  if (rows.length) {
    await supabase.from("performance_scores").upsert(rows, { onConflict: "user_id,scored_on,dimension" });
  }
}
