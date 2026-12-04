/**
 * Versioned exercise and activity classification for cross-sport conflict detection.
 * Unknown exercises use conservative defaults — never invent precise physiology.
 */

export const CLASSIFICATION_VERSION = 1;

export type MuscleGroup =
  | "chest"
  | "upper_back"
  | "lats"
  | "lower_back"
  | "front_deltoids"
  | "side_deltoids"
  | "rear_deltoids"
  | "biceps"
  | "triceps"
  | "forearms_grip"
  | "abdominals"
  | "obliques"
  | "quadriceps"
  | "hamstrings"
  | "glutes"
  | "calves"
  | "hip_flexors"
  | "adductors"
  | "abductors"
  | "core";

export type MovementPattern =
  | "horizontal_push"
  | "vertical_push"
  | "horizontal_pull"
  | "vertical_pull"
  | "squat"
  | "hip_hinge"
  | "lunge"
  | "carry"
  | "rotation"
  | "anti_rotation"
  | "locomotion"
  | "isolation"
  | "mobility";

export type StressLevel = "low" | "moderate" | "high";
export type ImpactLevel = "none" | "low" | "moderate" | "high";

export interface ExerciseClassification {
  slug: string;
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  movementPatterns: MovementPattern[];
  stimulus: "strength" | "hypertrophy" | "power" | "endurance" | "mobility" | "recovery" | "skill";
  mechanicalStress: StressLevel;
  impactLevel: ImpactLevel;
  eccentricLoading: StressLevel;
  cardioDemand: StressLevel;
  systemicFatigue: StressLevel;
  recoveryHintHours: number;
  version: number;
  confidence: number;
}

export interface ActivityClassification {
  sport: string;
  titleHints?: string[];
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  movementPatterns: MovementPattern[];
  mechanicalStress: StressLevel;
  impactLevel: ImpactLevel;
  eccentricLoading: StressLevel;
  cardioDemand: StressLevel;
  systemicFatigue: StressLevel;
  qualityBoost?: boolean;
}

const EXERCISES: Record<string, Omit<ExerciseClassification, "slug" | "version">> = {
  back_squat: {
    primaryMuscles: ["quadriceps", "glutes"],
    secondaryMuscles: ["hamstrings", "core", "adductors", "lower_back"],
    movementPatterns: ["squat"],
    stimulus: "strength",
    mechanicalStress: "high",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "high",
    recoveryHintHours: 48,
    confidence: 0.9,
  },
  front_squat: {
    primaryMuscles: ["quadriceps", "glutes"],
    secondaryMuscles: ["core", "upper_back"],
    movementPatterns: ["squat"],
    stimulus: "strength",
    mechanicalStress: "high",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "high",
    recoveryHintHours: 48,
    confidence: 0.85,
  },
  romanian_deadlift: {
    primaryMuscles: ["hamstrings", "glutes", "lower_back"],
    secondaryMuscles: ["forearms_grip", "upper_back"],
    movementPatterns: ["hip_hinge"],
    stimulus: "strength",
    mechanicalStress: "high",
    impactLevel: "none",
    eccentricLoading: "high",
    cardioDemand: "low",
    systemicFatigue: "high",
    recoveryHintHours: 48,
    confidence: 0.9,
  },
  deadlift: {
    primaryMuscles: ["hamstrings", "glutes", "lower_back"],
    secondaryMuscles: ["forearms_grip", "upper_back", "quadriceps"],
    movementPatterns: ["hip_hinge"],
    stimulus: "strength",
    mechanicalStress: "high",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "high",
    recoveryHintHours: 72,
    confidence: 0.9,
  },
  leg_press: {
    primaryMuscles: ["quadriceps", "glutes"],
    secondaryMuscles: ["hamstrings"],
    movementPatterns: ["squat"],
    stimulus: "hypertrophy",
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
    recoveryHintHours: 36,
    confidence: 0.85,
  },
  lunges: {
    primaryMuscles: ["quadriceps", "glutes"],
    secondaryMuscles: ["hamstrings", "hip_flexors"],
    movementPatterns: ["lunge"],
    stimulus: "hypertrophy",
    mechanicalStress: "moderate",
    impactLevel: "low",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
    recoveryHintHours: 36,
    confidence: 0.85,
  },
  bench_press: {
    primaryMuscles: ["chest", "front_deltoids", "triceps"],
    secondaryMuscles: ["side_deltoids"],
    movementPatterns: ["horizontal_push"],
    stimulus: "strength",
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
    recoveryHintHours: 36,
    confidence: 0.9,
  },
  overhead_press: {
    primaryMuscles: ["front_deltoids", "side_deltoids", "triceps"],
    secondaryMuscles: ["upper_back", "core"],
    movementPatterns: ["vertical_push"],
    stimulus: "strength",
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "low",
    systemicFatigue: "moderate",
    recoveryHintHours: 36,
    confidence: 0.85,
  },
  barbell_row: {
    primaryMuscles: ["upper_back", "lats", "biceps"],
    secondaryMuscles: ["rear_deltoids", "forearms_grip", "lower_back"],
    movementPatterns: ["horizontal_pull"],
    stimulus: "strength",
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "low",
    systemicFatigue: "moderate",
    recoveryHintHours: 36,
    confidence: 0.85,
  },
  pull_up: {
    primaryMuscles: ["lats", "upper_back", "biceps"],
    secondaryMuscles: ["rear_deltoids", "forearms_grip"],
    movementPatterns: ["vertical_pull"],
    stimulus: "strength",
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
    recoveryHintHours: 36,
    confidence: 0.85,
  },
  lat_pulldown: {
    primaryMuscles: ["lats", "upper_back", "biceps"],
    secondaryMuscles: ["rear_deltoids"],
    movementPatterns: ["vertical_pull"],
    stimulus: "hypertrophy",
    mechanicalStress: "low",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "low",
    systemicFatigue: "low",
    recoveryHintHours: 24,
    confidence: 0.8,
  },
  tricep_pushdown: {
    primaryMuscles: ["triceps"],
    secondaryMuscles: [],
    movementPatterns: ["isolation"],
    stimulus: "hypertrophy",
    mechanicalStress: "low",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "low",
    systemicFatigue: "low",
    recoveryHintHours: 24,
    confidence: 0.8,
  },
  lateral_raise: {
    primaryMuscles: ["side_deltoids"],
    secondaryMuscles: ["front_deltoids"],
    movementPatterns: ["isolation"],
    stimulus: "hypertrophy",
    mechanicalStress: "low",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "low",
    systemicFatigue: "low",
    recoveryHintHours: 24,
    confidence: 0.8,
  },
};

const ACTIVITIES: ActivityClassification[] = [
  {
    sport: "running",
    titleHints: ["interval", "vo2", "tempo", "threshold"],
    primaryMuscles: ["quadriceps", "hamstrings", "glutes", "calves", "hip_flexors"],
    secondaryMuscles: ["core", "abdominals"],
    movementPatterns: ["locomotion"],
    mechanicalStress: "high",
    impactLevel: "high",
    eccentricLoading: "high",
    cardioDemand: "high",
    systemicFatigue: "high",
    qualityBoost: true,
  },
  {
    sport: "running",
    titleHints: ["easy", "recovery", "long"],
    primaryMuscles: ["quadriceps", "hamstrings", "glutes", "calves"],
    secondaryMuscles: ["core"],
    movementPatterns: ["locomotion"],
    mechanicalStress: "moderate",
    impactLevel: "moderate",
    eccentricLoading: "moderate",
    cardioDemand: "moderate",
    systemicFatigue: "moderate",
  },
  {
    sport: "cycling",
    titleHints: ["interval", "sweet spot", "threshold", "vo2"],
    primaryMuscles: ["quadriceps", "glutes", "hamstrings"],
    secondaryMuscles: ["calves", "core"],
    movementPatterns: ["locomotion"],
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "high",
    systemicFatigue: "high",
    qualityBoost: true,
  },
  {
    sport: "cycling",
    primaryMuscles: ["quadriceps", "glutes"],
    secondaryMuscles: ["hamstrings", "calves"],
    movementPatterns: ["locomotion"],
    mechanicalStress: "low",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "moderate",
    systemicFatigue: "moderate",
  },
  {
    sport: "swimming",
    titleHints: ["threshold", "interval"],
    primaryMuscles: ["lats", "upper_back", "front_deltoids", "rear_deltoids"],
    secondaryMuscles: ["triceps", "core", "quadriceps"],
    movementPatterns: ["locomotion", "horizontal_pull"],
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "high",
    systemicFatigue: "moderate",
    qualityBoost: true,
  },
  {
    sport: "swimming",
    primaryMuscles: ["lats", "upper_back", "front_deltoids"],
    secondaryMuscles: ["core", "triceps"],
    movementPatterns: ["locomotion"],
    mechanicalStress: "low",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "moderate",
    systemicFatigue: "low",
  },
  {
    sport: "strength",
    titleHints: ["lower"],
    primaryMuscles: ["quadriceps", "hamstrings", "glutes", "lower_back"],
    secondaryMuscles: ["core", "forearms_grip"],
    movementPatterns: ["squat", "hip_hinge"],
    mechanicalStress: "high",
    impactLevel: "none",
    eccentricLoading: "high",
    cardioDemand: "low",
    systemicFatigue: "high",
  },
  {
    sport: "strength",
    titleHints: ["upper"],
    primaryMuscles: ["chest", "upper_back", "front_deltoids", "lats"],
    secondaryMuscles: ["triceps", "biceps"],
    movementPatterns: ["horizontal_push", "horizontal_pull"],
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
  },
  {
    sport: "bodybuilding",
    titleHints: ["legs", "lower"],
    primaryMuscles: ["quadriceps", "hamstrings", "glutes", "calves"],
    secondaryMuscles: ["core"],
    movementPatterns: ["squat", "hip_hinge", "lunge"],
    mechanicalStress: "high",
    impactLevel: "none",
    eccentricLoading: "high",
    cardioDemand: "low",
    systemicFatigue: "high",
  },
  {
    sport: "bodybuilding",
    titleHints: ["push", "chest"],
    primaryMuscles: ["chest", "front_deltoids", "triceps"],
    secondaryMuscles: ["side_deltoids"],
    movementPatterns: ["horizontal_push", "vertical_push"],
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
  },
  {
    sport: "bodybuilding",
    titleHints: ["pull", "back"],
    primaryMuscles: ["lats", "upper_back", "biceps", "rear_deltoids"],
    secondaryMuscles: ["forearms_grip"],
    movementPatterns: ["horizontal_pull", "vertical_pull"],
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
  },
  {
    sport: "mobility",
    primaryMuscles: [],
    secondaryMuscles: [],
    movementPatterns: ["mobility"],
    mechanicalStress: "low",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "low",
    systemicFatigue: "low",
  },
  {
    sport: "recovery",
    primaryMuscles: [],
    secondaryMuscles: [],
    movementPatterns: ["mobility"],
    mechanicalStress: "low",
    impactLevel: "none",
    eccentricLoading: "low",
    cardioDemand: "low",
    systemicFatigue: "low",
  },
];

function normalizeSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export function classifyExercise(slugOrName: string): ExerciseClassification {
  const slug = normalizeSlug(slugOrName);
  const known = EXERCISES[slug];
  if (known) {
    return { slug, version: CLASSIFICATION_VERSION, ...known };
  }
  // Conservative unknown handling.
  return {
    slug,
    primaryMuscles: [],
    secondaryMuscles: [],
    movementPatterns: [],
    stimulus: "strength",
    mechanicalStress: "moderate",
    impactLevel: "none",
    eccentricLoading: "moderate",
    cardioDemand: "low",
    systemicFatigue: "moderate",
    recoveryHintHours: 36,
    version: CLASSIFICATION_VERSION,
    confidence: 0.35,
  };
}

export function classifyActivity(sport: string, title = "", intensity?: string): ActivityClassification & { confidence: number } {
  const lowerTitle = title.toLowerCase();
  const candidates = ACTIVITIES.filter((row) => row.sport === sport);
  if (!candidates.length) {
    return {
      sport,
      primaryMuscles: [],
      secondaryMuscles: [],
      movementPatterns: [],
      mechanicalStress: "moderate",
      impactLevel: "low",
      eccentricLoading: "low",
      cardioDemand: sport === "running" || sport === "cycling" || sport === "swimming" ? "moderate" : "low",
      systemicFatigue: "moderate",
      confidence: 0.35,
    };
  }
  const hinted = candidates.find((row) =>
    (row.titleHints ?? []).some((hint) => lowerTitle.includes(hint)),
  );
  const quality = intensity && !["recovery", "easy"].includes(intensity);
  const picked = hinted ?? (quality ? candidates.find((row) => row.qualityBoost) : null) ?? candidates[candidates.length - 1];
  return { ...picked, confidence: hinted ? 0.85 : 0.7 };
}

export function muscleOverlap(
  a: { primaryMuscles: MuscleGroup[]; secondaryMuscles: MuscleGroup[] },
  b: { primaryMuscles: MuscleGroup[]; secondaryMuscles: MuscleGroup[] },
): { primary: MuscleGroup[]; secondary: MuscleGroup[]; score: number } {
  const primaryA = new Set(a.primaryMuscles);
  const primaryB = new Set(b.primaryMuscles);
  const secondaryA = new Set(a.secondaryMuscles);
  const secondaryB = new Set(b.secondaryMuscles);
  const primary = [...primaryA].filter((m) => primaryB.has(m));
  const secondary = [
    ...[...primaryA].filter((m) => secondaryB.has(m)),
    ...[...primaryB].filter((m) => secondaryA.has(m)),
    ...[...secondaryA].filter((m) => secondaryB.has(m)),
  ].filter((m, index, all) => all.indexOf(m) === index);
  const score = primary.length * 2 + secondary.length;
  return { primary, secondary, score };
}

export function levelRank(level: StressLevel | ImpactLevel): number {
  if (level === "none" || level === "low") return 1;
  if (level === "moderate") return 2;
  return 3;
}
