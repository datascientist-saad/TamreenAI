/**
 * Cross-sport training load dimensions.
 * Do not blindly sum incompatible provider TSS / strain / load scores.
 */

export type SportLoadKind = "running" | "cycling" | "swimming" | "strength" | "walking" | "other";

export interface SessionLoadInput {
  sport: SportLoadKind;
  durationSeconds: number;
  /** Session RPE 1–10 when available */
  rpe?: number | null;
  avgHeartRate?: number | null;
  maxHeartRate?: number | null;
  /** Fraction of HRmax estimated intensity 0–1 when zones unknown */
  hrIntensity?: number | null;
  normalizedPowerW?: number | null;
  ftpWatts?: number | null;
  distanceM?: number | null;
  elevationGainM?: number | null;
  /** Strength volume proxy: sets * reps * loadKg */
  strengthVolume?: number | null;
  muscleGroups?: string[];
  trainingStressScore?: number | null;
}

export interface DimensionalLoad {
  cardiovascular: number;
  metabolic: number;
  muscular: number;
  mechanicalImpact: number;
  neuromuscular: number;
  durationSeconds: number;
  sport: SportLoadKind;
  sources: string[];
}

export interface DailyLoadAggregate {
  loadDay: string;
  cardiovascular: number;
  metabolic: number;
  muscular: number;
  mechanicalImpact: number;
  neuromuscular: number;
  durationSeconds: number;
  sessionCount: number;
  sportBreakdown: Record<string, number>;
  muscleGroupBreakdown: Record<string, number>;
  /** Combined index for display — not a medical injury predictor */
  combinedIndex: number;
  acuteLoad: number | null;
  chronicLoad: number | null;
  methodVersion: "v1";
  sources: string[];
}

function hours(seconds: number): number {
  return seconds / 3600;
}

export function sessionDimensionalLoad(session: SessionLoadInput): DimensionalLoad {
  const h = hours(Math.max(0, session.durationSeconds));
  const rpe = session.rpe != null && session.rpe >= 1 && session.rpe <= 10 ? session.rpe : null;
  const sources: string[] = [];

  let cardiovascular = 0;
  let metabolic = 0;
  let muscular = 0;
  let mechanicalImpact = 0;
  let neuromuscular = 0;

  // sRPE × duration (Banister-style proxy) when RPE present
  if (rpe != null) {
    const srpe = rpe * (session.durationSeconds / 60);
    metabolic += srpe * 0.6;
    cardiovascular += srpe * 0.4;
    sources.push("session_rpe");
  }

  // HR-based intensity
  const hrInt = session.hrIntensity != null
    ? session.hrIntensity
    : session.avgHeartRate != null && session.maxHeartRate != null && session.maxHeartRate > 0
      ? session.avgHeartRate / session.maxHeartRate
      : null;
  if (hrInt != null) {
    cardiovascular += hrInt * h * 100;
    sources.push("heart_rate");
  }

  // Cycling power / TSS when valid
  if (session.sport === "cycling" && session.trainingStressScore != null) {
    cardiovascular += session.trainingStressScore;
    metabolic += session.trainingStressScore * 0.8;
    sources.push("tss");
  } else if (session.sport === "cycling" && session.normalizedPowerW != null && session.ftpWatts) {
    const ifactor = session.normalizedPowerW / session.ftpWatts;
    const tss = (hours(session.durationSeconds) * ifactor * ifactor * 100);
    cardiovascular += tss;
    metabolic += tss * 0.8;
    sources.push("normalized_power");
  }

  // Running mechanical impact from distance + elevation
  if (session.sport === "running" && session.distanceM != null) {
    mechanicalImpact += (session.distanceM / 1000) * 12;
    cardiovascular += (session.distanceM / 1000) * 8 * (hrInt ?? 0.7);
    sources.push("running_distance");
    if (session.elevationGainM) mechanicalImpact += session.elevationGainM / 20;
  }

  // Walking — light cardio / mechanical load (not treated as running impact)
  if (session.sport === "walking" && session.distanceM != null) {
    cardiovascular += (session.distanceM / 1000) * 4 * (hrInt ?? 0.5);
    mechanicalImpact += (session.distanceM / 1000) * 3;
    sources.push("walking_distance");
  }

  // Swimming volume
  if (session.sport === "swimming" && session.distanceM != null) {
    cardiovascular += (session.distanceM / 1000) * 10;
    muscular += (session.distanceM / 1000) * 4;
    sources.push("swim_distance");
  }

  // Strength
  if (session.sport === "strength") {
    const volume = session.strengthVolume ?? (rpe != null ? rpe * (session.durationSeconds / 60) * 5 : h * 40);
    muscular += volume * 0.15;
    neuromuscular += volume * 0.1;
    metabolic += volume * 0.05;
    sources.push("strength_volume");
  }

  // Cross-effects: heavy lower-body strength increases mechanical impact for future running context
  if (session.sport === "strength" && (session.muscleGroups ?? []).some((g) => /quad|glute|ham|leg|lower/i.test(g))) {
    mechanicalImpact += muscular * 0.25;
  }

  return {
    cardiovascular: Math.round(cardiovascular * 10) / 10,
    metabolic: Math.round(metabolic * 10) / 10,
    muscular: Math.round(muscular * 10) / 10,
    mechanicalImpact: Math.round(mechanicalImpact * 10) / 10,
    neuromuscular: Math.round(neuromuscular * 10) / 10,
    durationSeconds: session.durationSeconds,
    sport: session.sport,
    sources,
  };
}

export function aggregateDailyLoads(
  loadDay: string,
  sessions: DimensionalLoad[],
  history: Array<{ day: string; combined: number }>,
): DailyLoadAggregate {
  const sportBreakdown: Record<string, number> = {};
  const sources = new Set<string>();
  let cardiovascular = 0;
  let metabolic = 0;
  let muscular = 0;
  let mechanicalImpact = 0;
  let neuromuscular = 0;
  let durationSeconds = 0;

  for (const session of sessions) {
    cardiovascular += session.cardiovascular;
    metabolic += session.metabolic;
    muscular += session.muscular;
    mechanicalImpact += session.mechanicalImpact;
    neuromuscular += session.neuromuscular;
    durationSeconds += session.durationSeconds;
    const key = session.sport;
    const sessionCombined =
      session.cardiovascular * 0.3
      + session.metabolic * 0.25
      + session.muscular * 0.2
      + session.mechanicalImpact * 0.15
      + session.neuromuscular * 0.1;
    sportBreakdown[key] = (sportBreakdown[key] ?? 0) + sessionCombined;
    session.sources.forEach((s) => sources.add(s));
  }

  const combinedIndex =
    cardiovascular * 0.3
    + metabolic * 0.25
    + muscular * 0.2
    + mechanicalImpact * 0.15
    + neuromuscular * 0.1;

  const end = Date.parse(`${loadDay}T12:00:00Z`);
  const last7 = history.filter((h) => {
    const t = Date.parse(`${h.day}T12:00:00Z`);
    return t <= end && t > end - 7 * 86_400_000;
  });
  const last28 = history.filter((h) => {
    const t = Date.parse(`${h.day}T12:00:00Z`);
    return t <= end && t > end - 28 * 86_400_000;
  });
  const acuteLoad = last7.length
    ? last7.reduce((s, h) => s + h.combined, 0) / 7
    : null;
  const chronicLoad = last28.length
    ? last28.reduce((s, h) => s + h.combined, 0) / 28
    : null;

  return {
    loadDay,
    cardiovascular: Math.round(cardiovascular * 10) / 10,
    metabolic: Math.round(metabolic * 10) / 10,
    muscular: Math.round(muscular * 10) / 10,
    mechanicalImpact: Math.round(mechanicalImpact * 10) / 10,
    neuromuscular: Math.round(neuromuscular * 10) / 10,
    durationSeconds,
    sessionCount: sessions.length,
    sportBreakdown,
    muscleGroupBreakdown: {},
    combinedIndex: Math.round(combinedIndex * 10) / 10,
    acuteLoad: acuteLoad == null ? null : Math.round(acuteLoad * 10) / 10,
    chronicLoad: chronicLoad == null ? null : Math.round(chronicLoad * 10) / 10,
    methodVersion: "v1",
    sources: [...sources],
  };
}

/** Cross-sport interference hints for adaptation — qualitative, not injury prediction. */
export function crossSportInterference(breakdown: Record<string, number>): string[] {
  const notes: string[] = [];
  const strength = breakdown.strength ?? 0;
  const running = breakdown.running ?? 0;
  const cycling = breakdown.cycling ?? 0;
  const swimming = breakdown.swimming ?? 0;
  if (strength > 40 && running > 20) {
    notes.push("Recent lower-body strength load may reduce running quality — prefer easy run or extra recovery if legs feel heavy.");
  }
  if (cycling > 50 && strength > 20) {
    notes.push("Long cycling fatigue can impair lower-body strength sessions.");
  }
  if (swimming > 40 && strength > 20) {
    notes.push("High swim volume may affect upper-body strength readiness.");
  }
  if (running > 50 && cycling > 30) {
    notes.push("High running impact plus cycling volume — watch cumulative leg fatigue.");
  }
  return notes;
}
