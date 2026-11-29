/**
 * Convert Tamreen structured workouts to Garmin Training API payloads.
 * Field support varies by device — validate before export; never assume full parity.
 */

import type { StructuredWorkout, WorkoutExportResult } from "../core/types";
import { publishGarminWorkout, deleteGarminWorkout, type GarminWorkoutPayload } from "./client";

const SPORT_MAP: Record<string, string> = {
  running: "RUNNING",
  cycling: "CYCLING",
  swimming: "LAP_SWIMMING",
  strength: "STRENGTH_TRAINING",
  bodybuilding: "STRENGTH_TRAINING",
  brick: "MULTI_SPORT",
  mobility: "YOGA",
  recovery: "YOGA",
};

export function validateWorkoutForExport(workout: StructuredWorkout): { ok: true } | { ok: false; code: string; detail: string } {
  if (!workout.title?.trim()) return { ok: false, code: "invalid", detail: "Workout title is required." };
  if (!workout.segments.length) return { ok: false, code: "invalid", detail: "Workout has no segments to export." };
  if (!SPORT_MAP[workout.sport] && workout.sport !== "other") {
    return { ok: false, code: "unsupported_sport", detail: `Sport ${workout.sport} is not mapped for Garmin export.` };
  }
  return { ok: true };
}

export function toGarminWorkoutPayload(workout: StructuredWorkout): GarminWorkoutPayload {
  const steps: Array<Record<string, unknown>> = [];
  for (const segment of workout.segments) {
    if (segment.type === "repeat" && segment.repeatCount) {
      steps.push({
        type: "WorkoutRepeatStep",
        repeatType: "REPEAT_UNTIL_STEPS_CMPLT",
        repeatValue: segment.repeatCount,
        steps: [{
          type: "WorkoutStep",
          intensity: "INTERVAL",
          description: segment.notes ?? "Interval",
          durationType: segment.durationSeconds ? "TIME" : segment.distanceM ? "DISTANCE" : "OPEN",
          durationValue: segment.durationSeconds ?? segment.distanceM ?? 0,
          targetType: segment.targetHrZone
            ? "HEART_RATE_ZONE"
            : segment.targetPaceSecPerKm
              ? "PACE"
              : segment.targetPowerW
                ? "POWER"
                : "OPEN",
          targetValue: segment.targetHrZone ?? segment.targetPaceSecPerKm ?? segment.targetPowerW ?? 0,
        }],
      });
      continue;
    }

    const intensity =
      segment.type === "warmup" ? "WARMUP"
      : segment.type === "cooldown" ? "COOLDOWN"
      : segment.type === "recovery" || segment.type === "rest" ? "RECOVERY"
      : "ACTIVE";

    const step: Record<string, unknown> = {
      type: "WorkoutStep",
      intensity,
      description: segment.notes ?? segment.type,
      durationType: segment.durationSeconds ? "TIME" : segment.distanceM ? "DISTANCE" : "OPEN",
      durationValue: segment.durationSeconds ?? segment.distanceM ?? 0,
      targetType: "OPEN",
    };

    if (segment.targetHrZone) {
      step.targetType = "HEART_RATE_ZONE";
      step.targetValue = segment.targetHrZone;
    } else if (segment.targetPaceSecPerKm) {
      step.targetType = "PACE";
      step.targetValue = segment.targetPaceSecPerKm;
    } else if (segment.targetPowerW) {
      step.targetType = "POWER";
      step.targetValue = segment.targetPowerW;
    } else if (segment.targetCadence) {
      step.targetType = "CADENCE";
      step.targetValue = segment.targetCadence;
    }

    if (segment.exercises?.length) {
      step.secondaryDescription = segment.exercises
        .map((ex) => {
          const bits = [ex.name];
          if (ex.sets) bits.push(`${ex.sets} sets`);
          if (ex.reps) bits.push(`${ex.reps} reps`);
          if (ex.weightKg != null) bits.push(`${ex.weightKg} kg`);
          return bits.join(" · ");
        })
        .join("; ");
    }

    steps.push(step);
  }

  return {
    workoutName: workout.title.slice(0, 100),
    description: workout.description ?? undefined,
    sport: SPORT_MAP[workout.sport] ?? "OTHER",
    steps,
  };
}

export async function exportWorkoutToGarmin(
  accessToken: string,
  workout: StructuredWorkout,
  fetchImpl: typeof fetch = fetch,
): Promise<WorkoutExportResult> {
  const valid = validateWorkoutForExport(workout);
  if (!valid.ok) return { ok: false, code: valid.code };

  try {
    const payload = toGarminWorkoutPayload(workout);
    const published = await publishGarminWorkout(accessToken, payload, fetchImpl);
    return {
      ok: true,
      code: "published",
      externalWorkoutId: published.workoutId,
      status: "published",
    };
  } catch {
    return { ok: false, code: "failed" };
  }
}

export async function cancelExportedGarminWorkout(
  accessToken: string,
  externalWorkoutId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WorkoutExportResult> {
  try {
    await deleteGarminWorkout(accessToken, externalWorkoutId, fetchImpl);
    return { ok: true, code: "cancelled", status: "cancelled" };
  } catch {
    return { ok: false, code: "failed" };
  }
}
