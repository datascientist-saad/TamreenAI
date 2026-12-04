/**
 * Progressive disclosure of workout logging metrics by sport-specific experience.
 */

export type ExperienceTier = "beginner" | "intermediate" | "advanced" | "elite";
export type DetailLevel = "essential" | "standard" | "advanced";

export type MetricKey =
  | "completion"
  | "sets"
  | "reps"
  | "weight"
  | "duration"
  | "distance"
  | "perceived_effort"
  | "rpe"
  | "rir"
  | "rest"
  | "set_type"
  | "tempo"
  | "rom"
  | "velocity"
  | "notes"
  | "avg_pace"
  | "avg_hr"
  | "max_hr"
  | "hr_zones"
  | "cadence"
  | "elevation"
  | "splits"
  | "running_power"
  | "ground_contact"
  | "vertical_oscillation"
  | "stride_length"
  | "avg_speed"
  | "avg_power"
  | "normalized_power"
  | "intensity_factor"
  | "tss"
  | "power_zones"
  | "stroke_type"
  | "pool_length"
  | "lap_count"
  | "pace_per_100"
  | "stroke_count"
  | "stroke_rate"
  | "swolf"
  | "interval_splits"
  | "rest_intervals"
  | "perceived_difficulty"
  | "soreness"
  | "movement_feedback";

const STRENGTH_ESSENTIAL: MetricKey[] = ["completion", "sets", "reps", "weight", "duration"];
const STRENGTH_STANDARD: MetricKey[] = [...STRENGTH_ESSENTIAL, "rpe", "rir", "rest", "set_type", "notes"];
const STRENGTH_ADVANCED: MetricKey[] = [...STRENGTH_STANDARD, "tempo", "rom", "velocity"];

const RUN_ESSENTIAL: MetricKey[] = ["completion", "distance", "duration", "perceived_effort"];
const RUN_STANDARD: MetricKey[] = [...RUN_ESSENTIAL, "avg_pace", "avg_hr", "max_hr", "cadence", "elevation", "notes"];
const RUN_ADVANCED: MetricKey[] = [...RUN_STANDARD, "hr_zones", "splits", "running_power", "ground_contact", "vertical_oscillation", "stride_length"];

const RIDE_ESSENTIAL: MetricKey[] = ["completion", "distance", "duration", "perceived_effort"];
const RIDE_STANDARD: MetricKey[] = [...RIDE_ESSENTIAL, "avg_speed", "avg_hr", "max_hr", "cadence", "elevation", "avg_power", "notes"];
const RIDE_ADVANCED: MetricKey[] = [...RIDE_STANDARD, "normalized_power", "intensity_factor", "tss", "power_zones", "hr_zones"];

const SWIM_ESSENTIAL: MetricKey[] = ["completion", "distance", "duration", "perceived_effort"];
const SWIM_STANDARD: MetricKey[] = [...SWIM_ESSENTIAL, "stroke_type", "pool_length", "lap_count", "pace_per_100", "notes"];
const SWIM_ADVANCED: MetricKey[] = [...SWIM_STANDARD, "stroke_count", "stroke_rate", "swolf", "interval_splits", "rest_intervals", "avg_hr"];

const MOBILITY_ESSENTIAL: MetricKey[] = ["completion", "duration", "perceived_difficulty"];
const MOBILITY_STANDARD: MetricKey[] = [...MOBILITY_ESSENTIAL, "soreness", "notes"];
const MOBILITY_ADVANCED: MetricKey[] = [...MOBILITY_STANDARD, "movement_feedback", "rom"];

export function detailLevelFromExperience(experience: ExperienceTier | null | undefined, override?: DetailLevel | null): DetailLevel {
  if (override) return override;
  if (experience === "beginner") return "essential";
  if (experience === "advanced" || experience === "elite") return "advanced";
  return "standard";
}

export function metricsForSport(
  sport: string,
  experience: ExperienceTier | null | undefined,
  override?: DetailLevel | null,
): { level: DetailLevel; essential: MetricKey[]; visible: MetricKey[]; optional: MetricKey[] } {
  const level = detailLevelFromExperience(experience, override);
  const buckets = sportBuckets(sport);
  const visible =
    level === "essential" ? buckets.essential
      : level === "advanced" ? buckets.advanced
        : buckets.standard;
  const optional = buckets.advanced.filter((key) => !visible.includes(key));
  return { level, essential: buckets.essential, visible, optional };
}

function sportBuckets(sport: string): { essential: MetricKey[]; standard: MetricKey[]; advanced: MetricKey[] } {
  if (sport === "strength" || sport === "bodybuilding") {
    return { essential: STRENGTH_ESSENTIAL, standard: STRENGTH_STANDARD, advanced: STRENGTH_ADVANCED };
  }
  if (sport === "running" || sport === "brick") {
    return { essential: RUN_ESSENTIAL, standard: RUN_STANDARD, advanced: RUN_ADVANCED };
  }
  if (sport === "cycling") {
    return { essential: RIDE_ESSENTIAL, standard: RIDE_STANDARD, advanced: RIDE_ADVANCED };
  }
  if (sport === "swimming") {
    return { essential: SWIM_ESSENTIAL, standard: SWIM_STANDARD, advanced: SWIM_ADVANCED };
  }
  if (sport === "mobility" || sport === "recovery") {
    return { essential: MOBILITY_ESSENTIAL, standard: MOBILITY_STANDARD, advanced: MOBILITY_ADVANCED };
  }
  return {
    essential: ["completion", "duration", "perceived_effort"],
    standard: ["completion", "duration", "perceived_effort", "notes"],
    advanced: ["completion", "duration", "perceived_effort", "notes", "avg_hr"],
  };
}

export function isMetricVisible(
  sport: string,
  metric: MetricKey,
  experience: ExperienceTier | null | undefined,
  options?: { override?: DetailLevel | null; expanded?: boolean },
): boolean {
  const { visible, optional } = metricsForSport(sport, experience, options?.override);
  if (visible.includes(metric)) return true;
  if (options?.expanded && optional.includes(metric)) return true;
  return false;
}

/** Derive average pace (sec/km) when distance and duration exist — never fabricate. */
export function derivedPaceSecPerKm(distanceM: number | null | undefined, durationSeconds: number | null | undefined): number | null {
  if (distanceM == null || durationSeconds == null || distanceM <= 0 || durationSeconds <= 0) return null;
  return Math.round(durationSeconds / (distanceM / 1000));
}

export function derivedAvgSpeedKmh(distanceM: number | null | undefined, durationSeconds: number | null | undefined): number | null {
  if (distanceM == null || durationSeconds == null || distanceM <= 0 || durationSeconds <= 0) return null;
  return Math.round((distanceM / 1000) / (durationSeconds / 3600) * 10) / 10;
}

export function derivedPacePer100m(distanceM: number | null | undefined, durationSeconds: number | null | undefined): number | null {
  if (distanceM == null || durationSeconds == null || distanceM <= 0 || durationSeconds <= 0) return null;
  return Math.round(durationSeconds / (distanceM / 100));
}
