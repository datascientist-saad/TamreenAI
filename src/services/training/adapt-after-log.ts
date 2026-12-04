/**
 * Decide whether completing/skipping a workout should trigger plan adaptation.
 * Minor variations stay stable; major load/pain/skip changes raise proposals.
 */

import { normalizeSessionLoad, shouldAdaptAfterLoad } from "./recovery-model";

export type PostLogAdaptation = {
  adapt: boolean;
  major: boolean;
  reason: string;
  explanation: string;
  load: ReturnType<typeof normalizeSessionLoad>;
};

export function evaluatePostWorkoutAdaptation(input: {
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
}): PostLogAdaptation {
  const actual = normalizeSessionLoad({
    sport: input.sport,
    title: input.title,
    intensity: input.intensity,
    durationMin: input.durationMin,
    rpe: input.rpe,
    distanceM: input.distanceM,
    strengthVolumeKg: input.strengthVolumeKg,
    setsCompleted: input.setsCompleted,
    quality: Boolean(input.intensity && !["recovery", "easy"].includes(input.intensity)),
    exerciseSlugs: input.exerciseSlugs,
    painReported: input.painReported,
  });

  const prescribedSets = input.setsPrescribed ?? input.setsCompleted ?? null;
  const prescribed = normalizeSessionLoad({
    sport: input.sport,
    title: input.title,
    intensity: input.intensity,
    durationMin: input.durationMin,
    rpe: input.rpe != null ? Math.min(input.rpe, 7) : 6,
    distanceM: input.distanceM,
    strengthVolumeKg: input.strengthVolumeKg != null && input.completedAsPlanned
      ? input.strengthVolumeKg
      : input.strengthVolumeKg != null
        ? input.strengthVolumeKg * 0.85
        : null,
    setsCompleted: prescribedSets,
    exerciseSlugs: input.exerciseSlugs,
  });

  const partial = Boolean(
    input.partial
    || (input.setsPrescribed != null
      && input.setsCompleted != null
      && input.setsCompleted < input.setsPrescribed
      && !input.completedAsPlanned),
  );

  const decision = shouldAdaptAfterLoad({
    prescribedSystemic: prescribed.systemic,
    actualSystemic: actual.systemic,
    painReported: input.painReported,
    skipped: input.skipped,
    partial,
  });

  const explanation = decision.adapt
    ? decision.major
      ? `${decision.reason} Tamreen will propose a schedule change for your review.`
      : `${decision.reason} Minor upcoming adjustments may apply automatically where safe.`
    : decision.reason;

  return {
    ...decision,
    explanation,
    load: actual,
  };
}

export function adaptationCopy(input: {
  completedTitle: string;
  affectedTitle?: string | null;
  reason: string;
}): string {
  if (input.affectedTitle) {
    return `${input.affectedTitle} was adjusted because ${input.completedTitle} changed your near-term training load. ${input.reason}`;
  }
  return `After ${input.completedTitle}, Tamreen reviewed the remaining plan. ${input.reason}`;
}
