/**
 * Unified multi-dimensional recovery model.
 *
 * IMPORTANT: Values are heuristic estimates for scheduling — not measured
 * physiological readings. Confidence is always returned. Missing inputs stay
 * null / unknown and are never coerced to zero fabricated performance.
 */

import { classifyActivity, classifyExercise, levelRank, type MuscleGroup } from "./classification";

export type RecoveryDimension = "muscular" | "cardiovascular" | "mechanical" | "systemic";

export interface LoadInputs {
  sport: string;
  title?: string;
  intensity?: string;
  durationMin?: number | null;
  rpe?: number | null;
  distanceM?: number | null;
  /** Strength volume: sum of (reps * weightKg) for working sets. */
  strengthVolumeKg?: number | null;
  setsCompleted?: number | null;
  quality?: boolean;
  exerciseSlugs?: string[];
  sleepHours?: number | null;
  hrvScore?: number | null;
  restingHr?: number | null;
  soreness?: number | null;
  painReported?: boolean;
  readinessOverall?: number | null;
}

export interface NormalizedLoad {
  muscular: Partial<Record<MuscleGroup, number>>;
  cardiovascular: number;
  mechanical: number;
  systemic: number;
  confidence: number;
  methodology: "heuristic_v1";
  notes: string[];
}

export interface RecoveryEstimate {
  estimatedOn: string;
  muscular: Partial<Record<MuscleGroup, number>>;
  cardiovascular: number | null;
  mechanical: number | null;
  systemic: number | null;
  confidence: number;
  methodology: "heuristic_v1";
  explanation: string;
  /** Explicit disclaimer for UI — never present as a lab measurement. */
  disclaimer: string;
}

const DISCLAIMER =
  "Estimated recovery for planning only — not a direct physiological measurement.";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Normalize sport-specific signals into comparable 0–100 load dimensions.
 * Does not add incompatible raw units (kg, km, watts) directly.
 */
export function normalizeSessionLoad(input: LoadInputs): NormalizedLoad {
  const activity = classifyActivity(input.sport, input.title ?? "", input.intensity);
  const notes: string[] = [];
  let confidence = activity.confidence;
  const duration = input.durationMin ?? null;
  const rpe = input.rpe ?? null;

  // Duration × RPE style internal units, then scaled — not a claim of TRIMP accuracy.
  let cardio = 0;
  if (duration != null && rpe != null) {
    cardio = clamp((duration * rpe) / 6, 0, 100);
  } else if (duration != null) {
    cardio = clamp(duration * levelRank(activity.cardioDemand) * 0.35, 0, 100);
    confidence *= 0.75;
    notes.push("Cardio load estimated from duration and sport demand; RPE missing.");
  } else {
    cardio = levelRank(activity.cardioDemand) * 12;
    confidence *= 0.5;
    notes.push("Limited duration data; conservative cardio estimate.");
  }

  if (input.distanceM != null && input.sport === "running") {
    cardio = clamp(cardio + input.distanceM / 200, 0, 100);
  }

  let mechanical = levelRank(activity.mechanicalStress) * 15 + levelRank(activity.impactLevel) * 12;
  if (input.quality || activity.qualityBoost) mechanical += 10;
  mechanical = clamp(mechanical, 0, 100);

  let systemic = clamp((cardio * 0.45) + (mechanical * 0.35) + levelRank(activity.systemicFatigue) * 8, 0, 100);
  if (input.painReported) {
    systemic = clamp(systemic + 15, 0, 100);
    notes.push("Pain report increased systemic caution.");
  }
  if (input.soreness != null) {
    systemic = clamp(systemic + input.soreness * 4, 0, 100);
  }

  const muscular: Partial<Record<MuscleGroup, number>> = {};
  const addMuscle = (muscle: MuscleGroup, amount: number) => {
    muscular[muscle] = clamp((muscular[muscle] ?? 0) + amount, 0, 100);
  };

  for (const m of activity.primaryMuscles) addMuscle(m, 25 + (input.quality ? 15 : 0));
  for (const m of activity.secondaryMuscles) addMuscle(m, 12);

  for (const slug of input.exerciseSlugs ?? []) {
    const ex = classifyExercise(slug);
    confidence = Math.min(confidence, Math.max(ex.confidence, 0.4));
    const volumeFactor = input.strengthVolumeKg != null
      ? clamp(input.strengthVolumeKg / 5000, 0.5, 2)
      : input.setsCompleted != null
        ? clamp(input.setsCompleted / 12, 0.5, 1.5)
        : 1;
    for (const m of ex.primaryMuscles) addMuscle(m, 18 * volumeFactor * levelRank(ex.mechanicalStress));
    for (const m of ex.secondaryMuscles) addMuscle(m, 8 * volumeFactor);
  }

  if (input.readinessOverall != null && input.readinessOverall < 45) {
    systemic = clamp(systemic + 10, 0, 100);
    notes.push("Low readiness increased systemic estimate.");
  }

  return {
    muscular,
    cardiovascular: Math.round(cardio),
    mechanical: Math.round(mechanical),
    systemic: Math.round(systemic),
    confidence: clamp(confidence, 0.2, 0.95),
    methodology: "heuristic_v1",
    notes,
  };
}

/**
 * Decay prior loads into a recovery snapshot for a given day.
 * Higher remaining load = less recovered (0 recovered → 100 still fatigued).
 */
export function estimateRecovery(input: {
  estimatedOn: string;
  recentLoads: Array<NormalizedLoad & { sessionDate: string }>;
  sleepHours?: number | null;
  hrvScore?: number | null;
  readinessOverall?: number | null;
}): RecoveryEstimate {
  const muscular: Partial<Record<MuscleGroup, number>> = {};
  let cardio = 0;
  let mechanical = 0;
  let systemic = 0;
  let confidence = 0.35;
  let samples = 0;

  for (const load of input.recentLoads) {
    const age = Math.max(0, Math.round(
      (Date.parse(`${input.estimatedOn}T12:00:00Z`) - Date.parse(`${load.sessionDate}T12:00:00Z`)) / 86_400_000,
    ));
    if (age > 5) continue;
    const decay = Math.pow(0.55, age);
    samples += 1;
    confidence = Math.max(confidence, load.confidence * decay);
    cardio += load.cardiovascular * decay;
    mechanical += load.mechanical * decay;
    systemic += load.systemic * decay;
    for (const [muscle, value] of Object.entries(load.muscular) as Array<[MuscleGroup, number]>) {
      muscular[muscle] = clamp((muscular[muscle] ?? 0) + value * decay, 0, 100);
    }
  }

  if (input.sleepHours != null) {
    if (input.sleepHours < 6) systemic = clamp(systemic + 12, 0, 100);
    if (input.sleepHours >= 8) systemic = clamp(systemic - 8, 0, 100);
    confidence = Math.min(0.95, confidence + 0.05);
  }
  if (input.hrvScore != null) {
    // Treat higher wearable HRV score as better recovery (provider-normalized 0–100 if available).
    systemic = clamp(systemic - (input.hrvScore - 50) * 0.2, 0, 100);
    confidence = Math.min(0.95, confidence + 0.05);
  }
  if (input.readinessOverall != null) {
    systemic = clamp(systemic * 0.7 + (100 - input.readinessOverall) * 0.3, 0, 100);
  }

  if (samples === 0) {
    return {
      estimatedOn: input.estimatedOn,
      muscular: {},
      cardiovascular: null,
      mechanical: null,
      systemic: null,
      confidence: 0.25,
      methodology: "heuristic_v1",
      explanation: "Insufficient recent training data for a confident recovery estimate. Scheduling stays conservative.",
      disclaimer: DISCLAIMER,
    };
  }

  return {
    estimatedOn: input.estimatedOn,
    muscular,
    cardiovascular: Math.round(clamp(cardio, 0, 100)),
    mechanical: Math.round(clamp(mechanical, 0, 100)),
    systemic: Math.round(clamp(systemic, 0, 100)),
    confidence: clamp(confidence, 0.2, 0.9),
    methodology: "heuristic_v1",
    explanation: `Heuristic recovery estimate from ${samples} recent session${samples === 1 ? "" : "s"} (methodology heuristic_v1).`,
    disclaimer: DISCLAIMER,
  };
}

export function shouldAdaptAfterLoad(input: {
  prescribedSystemic: number;
  actualSystemic: number;
  painReported?: boolean;
  skipped?: boolean;
  partial?: boolean;
}): { adapt: boolean; major: boolean; reason: string } {
  if (input.painReported) {
    return { adapt: true, major: true, reason: "Pain was reported — upcoming hard sessions should be reviewed." };
  }
  if (input.skipped) {
    return { adapt: true, major: false, reason: "A prescribed session was skipped." };
  }
  if (input.partial) {
    return { adapt: true, major: false, reason: "Only part of the prescribed session was completed." };
  }
  const delta = input.actualSystemic - input.prescribedSystemic;
  if (delta >= 20) {
    return { adapt: true, major: delta >= 35, reason: "Actual training load was meaningfully higher than prescribed." };
  }
  if (delta <= -25) {
    return { adapt: true, major: false, reason: "Actual training load was meaningfully lower than prescribed." };
  }
  return { adapt: false, major: false, reason: "Variation within stability threshold." };
}
