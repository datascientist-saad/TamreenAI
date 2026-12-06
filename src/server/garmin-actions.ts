"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { StructuredWorkout } from "@/services/wearables/core/types";
import { garminServerConfig } from "@/services/wearables/garmin/config";
import {
  connectGarminPersonalMode,
  disconnectGarminAccount,
  resolveAccessToken,
  syncGarminAccount,
} from "@/services/wearables/garmin/sync";
import { exportWorkoutToGarmin, cancelExportedGarminWorkout } from "@/services/wearables/garmin/training";
import { requireUser } from "./guard";

function refreshPages() {
  revalidatePath("/home");
  revalidatePath("/recovery");
  revalidatePath("/more");
  revalidatePath("/settings");
  revalidatePath("/devices");
  revalidatePath("/health");
  revalidatePath("/plan");
  revalidatePath("/train");
  revalidatePath("/nutrition");
  revalidatePath("/analytics");
  revalidatePath("/records");
}

function safeReturnTo(value: FormDataEntryValue | null, fallback = "/devices") {
  if (typeof value !== "string") return fallback;
  if (!value.startsWith("/") || value.startsWith("//")) return fallback;
  return value;
}

export async function syncGarminAction(formData?: FormData) {
  const returnTo = safeReturnTo(formData?.get("returnTo") ?? null, "/devices");
  const { supabase, user } = await requireUser();
  const config = garminServerConfig();
  if (!config) redirect(`${returnTo}?garmin=missing-config`);
  const result = await syncGarminAccount(supabase, user.id, config);
  refreshPages();
  redirect(result.ok ? `${returnTo}?garmin=synced` : `${returnTo}?garmin=${result.code}`);
}

export async function disconnectGarminAction() {
  const { supabase, user } = await requireUser();
  const result = await disconnectGarminAccount(supabase, user.id, garminServerConfig());
  refreshPages();
  redirect(`/devices?garmin=${result.code}`);
}

export async function connectGarminPersonalAction() {
  const { supabase, user } = await requireUser();
  const config = garminServerConfig();
  if (!config) redirect("/devices?garmin=missing-config");
  if (!config.personalModeEnabled || !config.personalApiKey) {
    redirect("/devices?garmin=missing-config");
  }
  const result = await connectGarminPersonalMode(supabase, user.id, config);
  refreshPages();
  redirect(result.ok ? "/devices?garmin=personal_connected" : `/devices?garmin=${result.code}`);
}

export async function exportWorkoutToGarminAction(formData: FormData) {
  const workoutId = String(formData.get("workoutId") || "");
  const { supabase, user } = await requireUser();
  const config = garminServerConfig();
  if (!config) redirect("/plan?garmin=missing-config");
  if (!config.workoutExportEnabled) redirect("/plan?garmin=export_disabled");
  if (!workoutId) redirect("/plan?garmin=not_found");

  const { data: workout } = await supabase
    .from("workouts")
    .select("id, title, sport, scheduled_date, duration_min, objective, why_text, intensity")
    .eq("id", workoutId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!workout) redirect("/plan?garmin=not_found");

  const { data: exercises } = await supabase
    .from("workout_exercises")
    .select("set_count, reps, notes, why_text, sort_order, exercise_library(name)")
    .eq("workout_id", workoutId)
    .order("sort_order");

  const structured: StructuredWorkout = {
    id: workout.id,
    title: workout.title,
    description: workout.why_text ?? workout.objective,
    sport: workout.sport,
    scheduledDate: workout.scheduled_date,
    durationMin: workout.duration_min,
    segments: exercises?.length
      ? [{
          type: "work",
          durationSeconds: (workout.duration_min ?? 45) * 60,
          notes: workout.objective,
          exercises: exercises.map((ex) => {
            const library = Array.isArray(ex.exercise_library) ? ex.exercise_library[0] : ex.exercise_library;
            return {
              name: library?.name || ex.notes?.trim() || "Exercise",
              sets: ex.set_count,
              reps: ex.reps,
            };
          }),
        }]
      : [{
          type: "work",
          durationSeconds: (workout.duration_min ?? 45) * 60,
          notes: workout.objective ?? workout.intensity,
        }],
  };

  await supabase.from("workout_exports").upsert({
    user_id: user.id,
    workout_id: workoutId,
    provider: "garmin",
    status: "publishing",
  }, { onConflict: "user_id,workout_id,provider" });

  const resolved = await resolveAccessToken(supabase, user.id, config, fetch, new Date());
  if ("error" in resolved) {
    await supabase.from("workout_exports").update({
      status: "failed",
      last_error: resolved.error,
    }).eq("user_id", user.id).eq("workout_id", workoutId).eq("provider", "garmin");
    redirect(`/plan?garmin=${resolved.error}`);
  }

  const result = await exportWorkoutToGarmin(resolved.accessToken, structured);
  await supabase.from("workout_exports").upsert({
    user_id: user.id,
    workout_id: workoutId,
    provider: "garmin",
    status: result.ok ? "published" : "failed",
    external_workout_id: result.externalWorkoutId ?? null,
    last_error: result.ok ? null : result.code,
    published_at: result.ok ? new Date().toISOString() : null,
  }, { onConflict: "user_id,workout_id,provider" });

  refreshPages();
  redirect(result.ok ? "/plan?garmin=published" : `/plan?garmin=${result.code}`);
}

export async function cancelGarminExportAction(formData: FormData) {
  const workoutId = String(formData.get("workoutId") || "");
  const { supabase, user } = await requireUser();
  const config = garminServerConfig();
  if (!config) redirect("/plan?garmin=missing-config");
  if (!workoutId) redirect("/plan?garmin=not_found");

  const { data: exported } = await supabase
    .from("workout_exports")
    .select("external_workout_id")
    .eq("user_id", user.id)
    .eq("workout_id", workoutId)
    .eq("provider", "garmin")
    .maybeSingle();

  if (exported?.external_workout_id) {
    const resolved = await resolveAccessToken(supabase, user.id, config, fetch, new Date());
    if ("accessToken" in resolved) {
      await cancelExportedGarminWorkout(resolved.accessToken, exported.external_workout_id);
    }
  }

  await supabase.from("workout_exports").update({
    status: "cancelled",
  }).eq("user_id", user.id).eq("workout_id", workoutId).eq("provider", "garmin");

  refreshPages();
  redirect("/plan?garmin=cancelled");
}
