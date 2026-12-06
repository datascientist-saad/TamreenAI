/**
 * Match imported Garmin activities to planned Tamreen workouts.
 * Auto-match only at high confidence; otherwise ask the athlete.
 */

export interface PlannedWorkoutCandidate {
  id: string;
  sport: string;
  scheduledDate: string;
  title: string;
  durationMin: number | null;
  distanceM?: number | null;
  status: string;
}

export interface ImportedActivityCandidate {
  id: string;
  sport: string;
  startedAt: string;
  durationSeconds: number | null;
  distanceM: number | null;
  title: string | null;
}

export type MatchDecision =
  | { status: "auto"; workoutId: string; confidence: number; reasons: string[] }
  | { status: "ambiguous"; candidates: Array<{ workoutId: string; confidence: number; reasons: string[] }> }
  | { status: "unmatched"; reasons: string[] };

function sportCompatible(planned: string, imported: string): boolean {
  const a = planned.toLowerCase();
  const b = imported.toLowerCase();
  if (a === b) return true;
  // Strength/bodybuilding only match explicit strength imports — not Garmin "other"/Cardio.
  if ((a === "bodybuilding" || a === "strength") && b === "strength") return true;
  if (a === "brick" && (b === "running" || b === "cycling")) return true;
  if (a === "triathlon" && (b === "running" || b === "cycling" || b === "swimming")) return true;
  return false;
}

function dayOf(iso: string): string {
  return iso.slice(0, 10);
}

export function matchActivityToWorkouts(
  activity: ImportedActivityCandidate,
  planned: PlannedWorkoutCandidate[],
): MatchDecision {
  const activityDay = dayOf(activity.startedAt);
  const reasonsBase: string[] = [];
  const scored: Array<{ workoutId: string; confidence: number; reasons: string[] }> = [];

  for (const workout of planned) {
    if (workout.status === "completed" || workout.status === "skipped") continue;
    const reasons: string[] = [];
    let score = 0;

    if (!sportCompatible(workout.sport, activity.sport)) continue;
    reasons.push("sport compatible");
    score += 35;

    const dayDelta = Math.abs(
      (Date.parse(`${workout.scheduledDate}T12:00:00Z`) - Date.parse(`${activityDay}T12:00:00Z`)) / 86_400_000,
    );
    if (dayDelta === 0) {
      score += 35;
      reasons.push("same calendar day");
    } else if (dayDelta === 1) {
      score += 15;
      reasons.push("adjacent day");
    } else {
      continue;
    }

    if (workout.durationMin != null && activity.durationSeconds != null) {
      const plannedSec = workout.durationMin * 60;
      const ratio = activity.durationSeconds / plannedSec;
      if (ratio >= 0.7 && ratio <= 1.35) {
        score += 20;
        reasons.push("duration within tolerance");
      } else if (ratio >= 0.4 && ratio < 0.7) {
        score += 8;
        reasons.push("partial duration");
      }
    }

    if (workout.distanceM != null && activity.distanceM != null && workout.distanceM > 0) {
      const dRatio = activity.distanceM / workout.distanceM;
      if (dRatio >= 0.75 && dRatio <= 1.3) {
        score += 10;
        reasons.push("distance within tolerance");
      }
    }

    scored.push({ workoutId: workout.id, confidence: Math.min(100, score), reasons });
  }

  scored.sort((a, b) => b.confidence - a.confidence);
  if (!scored.length) {
    return { status: "unmatched", reasons: reasonsBase.length ? reasonsBase : ["No compatible planned workout"] };
  }

  const top = scored[0];
  const second = scored[1];
  if (top.confidence >= 75 && (!second || top.confidence - second.confidence >= 15)) {
    return { status: "auto", workoutId: top.workoutId, confidence: top.confidence, reasons: top.reasons };
  }
  if (top.confidence >= 45) {
    return {
      status: "ambiguous",
      candidates: scored.filter((s) => s.confidence >= 45).slice(0, 3),
    };
  }
  return { status: "unmatched", reasons: top.reasons };
}

export function prescribedVersusActual(input: {
  plannedDurationMin: number | null;
  actualDurationSeconds: number | null;
  plannedDistanceM: number | null;
  actualDistanceM: number | null;
  plannedAvgHr?: number | null;
  actualAvgHr?: number | null;
}): {
  durationPct: number | null;
  distancePct: number | null;
  hrDelta: number | null;
  completion: "full" | "partial" | "extended" | "unknown";
  notes: string[];
} {
  const notes: string[] = [];
  let durationPct: number | null = null;
  let distancePct: number | null = null;
  if (input.plannedDurationMin && input.actualDurationSeconds) {
    durationPct = Math.round((input.actualDurationSeconds / (input.plannedDurationMin * 60)) * 100);
  }
  if (input.plannedDistanceM && input.actualDistanceM) {
    distancePct = Math.round((input.actualDistanceM / input.plannedDistanceM) * 100);
  }
  const hrDelta =
    input.plannedAvgHr != null && input.actualAvgHr != null
      ? input.actualAvgHr - input.plannedAvgHr
      : null;

  let completion: "full" | "partial" | "extended" | "unknown" = "unknown";
  const primary = durationPct ?? distancePct;
  if (primary == null) completion = "unknown";
  else if (primary < 70) {
    completion = "partial";
    notes.push("Session looks partially completed relative to the plan.");
  } else if (primary > 130) {
    completion = "extended";
    notes.push("Session exceeded the planned duration/distance.");
  } else {
    completion = "full";
    notes.push("Session roughly matched the plan.");
  }
  return { durationPct, distancePct, hrDelta, completion, notes };
}
