/**
 * Tamreen adaptive training engine.
 *
 * One athlete model. Strength, running, cycling, and swimming change the same
 * week, the same readiness score, and the same explanation. Scores are omitted
 * when the inputs do not exist. Nothing here invents a measurement.
 */

import { applyEventDaysToSessions, scaleSessionsForTaper } from "@/services/events/adaptation";
import { classifyDate, type PolicyEvent } from "@/services/events/policy";
import { findCrossSportConflicts, mergeConflictFindings } from "@/services/training/cross-sport";
import {
  gymStimulusForSlot,
  resolveSportQuotas,
  targetCountForSport,
  type SportFrequencyPreference,
} from "@/services/training/frequency";

export const SEVERE_SYMPTOMS = [
  "chest_pain",
  "fainting",
  "severe_pain",
  "shortness_of_breath_at_rest",
] as const;

export type SevereSymptom = (typeof SEVERE_SYMPTOMS)[number];

export type Experience = "beginner" | "intermediate" | "advanced" | "elite";
export type Phase = "base" | "build" | "peak" | "taper" | "recovery";
export type Intensity =
  | "recovery"
  | "easy"
  | "moderate"
  | "tempo"
  | "threshold"
  | "vo2"
  | "race"
  | "max";
export type Sport =
  | "strength"
  | "bodybuilding"
  | "running"
  | "cycling"
  | "swimming"
  | "brick"
  | "mobility"
  | "recovery"
  | "football"
  | "padel"
  | "basketball"
  | "tennis"
  | "volleyball"
  | "pickleball"
  | "badminton"
  | "cricket";
export type CatalogSport =
  | "strength"
  | "bodybuilding"
  | "running"
  | "cycling"
  | "swimming"
  | "triathlon"
  | "football"
  | "padel"
  | "basketball"
  | "tennis"
  | "volleyball"
  | "pickleball"
  | "badminton"
  | "cricket";

export type PlanningEventRef = {
  id: string;
  name: string;
  startsOn: string;
  endsOn?: string | null;
  priority: "primary" | "secondary" | "practice";
  discipline: string;
  distanceM?: number | null;
  swimM?: number | null;
  bikeM?: number | null;
  runM?: number | null;
  sports?: Array<"running" | "cycling" | "swimming" | "strength">;
};

/** Active events, or the single anchor date when the plan only has an event name and date. */
export function schedulingEvents(ctx: Pick<AthleteContext, "events" | "eventDate" | "eventName">): PlanningEventRef[] {
  if (ctx.events?.length) return ctx.events;
  if (!ctx.eventDate) return [];
  return [{
    id: "anchor-event",
    name: ctx.eventName?.trim() || "Event",
    startsOn: ctx.eventDate,
    priority: "primary",
    discipline: "other",
  }];
}

function policyEventsFrom(events: PlanningEventRef[]): PolicyEvent[] {
  return events.map((event) => ({
    id: event.id,
    name: event.name,
    startsOn: event.startsOn,
    endsOn: event.endsOn,
    priority: event.priority,
    discipline: event.discipline,
    distanceM: event.distanceM,
    swimM: event.swimM,
    bikeM: event.bikeM,
    runM: event.runM,
    sports: event.sports,
  }));
}

export interface SportFrequencyContext {
  sport: string;
  sessionsPerWeek: number | null;
  mode: "fixed" | "flexible" | "adaptive";
  preferredDays?: number[] | null;
  strictAvailability?: boolean;
  experience?: Experience;
}

export interface AthleteContext {
  startDate: string;
  sports: CatalogSport[];
  primaryGoal: string;
  goals: string[];
  experience: Experience;
  preferredDays: number[];
  minutesPerDay: number;
  /** Optional per-session duration cap; falls back to minutesPerDay. */
  maxSessionMinutes?: number | null;
  /** True when the athlete agreed that some days can hold two workouts. */
  multipleSessionsPerDay?: boolean;
  /** Shared gym attendance when strength and/or bodybuilding are selected. */
  gymAttendancePerWeek?: number | null;
  /** Sport-specific frequency preferences. Missing prefs preserve legacy scheduling. */
  sportFrequencies?: SportFrequencyContext[];
  preferredRestDays?: number[];
  gymAccess: boolean;
  poolAccess: boolean;
  bikeAccess: boolean;
  eventDate: string | null;
  eventName: string | null;
  /** All active events feeding one integrated schedule. Anchor remains eventDate/eventName. */
  events?: PlanningEventRef[];
  avoidExercises: string[];
  currentInjuryAreas: string[];
  redFlag: boolean;
  weightKg: number | null;
  sex: "female" | "male" | "other" | "prefer_not_to_say" | null;
  reported: {
    fiveKSeconds?: number | null;
    tenKSeconds?: number | null;
    ftpWatts?: number | null;
    swim100Seconds?: number | null;
    squatKg?: number | null;
    benchKg?: number | null;
    deadliftKg?: number | null;
  };
}

export interface PrescribedExercise {
  slug: string;
  name: string;
  sets: number;
  reps: string;
  targetRpe: number;
  restSeconds: number;
  tempo: string;
  technique: "straight" | "superset" | "warmup";
  why: string;
}

export interface PlannedSession {
  date: string;
  sport: Sport;
  title: string;
  objective: string;
  durationMin: number;
  intensity: Intensity;
  expectedLoad: number;
  importance: "key" | "supporting" | "optional";
  recoveryHours: number;
  why: string;
  lowerBody: boolean;
  quality: boolean;
  phase: Phase;
  structure: Record<string, unknown>;
  zones: Record<string, string>;
  exercises: PrescribedExercise[];
}

export interface TrainingBlock {
  phase: Phase;
  name: string;
  startDate: string;
  endDate: string;
  focus: string;
  sortOrder: number;
}

export interface BuiltPlan {
  name: string;
  explanation: string;
  startDate: string;
  endDate: string;
  blocks: TrainingBlock[];
  sessions: PlannedSession[];
}

export interface ConflictFinding {
  severity: "info" | "warning" | "high";
  title: string;
  explanation: string;
  factors: string[];
  sessionA: number;
  sessionB: number;
}

export interface ScheduleChange {
  fromDate: string;
  toDate: string;
  title: string;
  reason: string;
}

export interface Adaptation {
  title: string;
  body: string;
  factors: string[];
  changes: Array<{
    date: string;
    title: string;
    sport: Sport;
    durationMin: number;
    intensity: Intensity;
    why: string;
  }>;
}

export interface Factor {
  label: string;
  detail: string;
}

export interface ExplainedScore {
  dimension: string;
  score: number;
  explanation: string;
  factors: Factor[];
  sampleSize: number;
}

export interface ReadinessInput {
  sleepHours: number | null;
  sleepQuality: number | null;
  soreness: number | null;
  fatigue: number | null;
  motivation: number | null;
  stress: number | null;
  hrv: number | null;
  hrvBaseline: number | null;
  severeSymptoms: string[];
  acuteLoad: number;
  chronicLoad: number;
  lowerBodyLoad48h: number;
  hardEnduranceLoad48h: number;
  /** ISO date string of when the check-in was logged. If omitted, freshness is not checked. */
  loggedOn?: string | null;
}

export interface ReadinessResult {
  blockedForSafety: boolean;
  trainRecommendation: "seek_care" | "rest" | "easy_only" | "train_as_planned" | "push_ok";
  overall: number | null;
  sleep: number | null;
  recovery: number | null;
  recentLoad: number | null;
  muscleFatigue: number | null;
  cardioFatigue: number | null;
  explanation: string;
  factors: Factor[];
}

const INTENSITY_FACTOR: Record<Intensity, number> = {
  recovery: 0.4,
  easy: 0.6,
  moderate: 0.75,
  tempo: 0.9,
  threshold: 1.05,
  vo2: 1.25,
  race: 1.15,
  max: 1.3,
};

const SPORT_FACTOR: Record<Sport, number> = {
  swimming: 0.85,
  cycling: 1,
  running: 1.05,
  strength: 0.95,
  bodybuilding: 0.9,
  brick: 1.15,
  mobility: 0.35,
  recovery: 0.3,
  football: 1.08,
  basketball: 1.06,
  volleyball: 1,
  padel: 0.95,
  tennis: 0.95,
  badminton: 0.9,
  pickleball: 0.85,
  cricket: 0.8,
};

const COURT_SPORTS: Array<{
  slug: Extract<CatalogSport, Sport>;
  practice: string;
  sharp: string;
  objective: string;
  why: string;
  focus: string;
}> = [
  {
    slug: "football",
    practice: "Football practice",
    sharp: "Football match speed",
    objective: "Repeated sprints, first touch, and change of direction",
    why: "Football is intermittent sprinting. The hard day stays away from heavy squats so the legs can still change direction.",
    focus: "6 x 30 m sprints with a jog back, then first-touch patterns",
  },
  {
    slug: "padel",
    practice: "Padel session",
    sharp: "Padel point play",
    objective: "Short points, the split step, and glass-wall defense",
    why: "Padel is explosive lateral work in short points. Volume stays moderate so the shoulder and the legs recover before the next match.",
    focus: "Split step, bandeja, and recovery to the middle",
  },
  {
    slug: "basketball",
    practice: "Basketball skills",
    sharp: "Basketball live play",
    objective: "Defensive slides, repeated jumps, and live possessions",
    why: "Basketball spends the legs on jumps and slides. A heavy squat day is not placed against a live session.",
    focus: "Closeout slides and short live segments",
  },
  {
    slug: "tennis",
    practice: "Tennis rally session",
    sharp: "Tennis point play",
    objective: "Rallies, the serve, and the recovery step back to the middle",
    why: "Tennis quality is one session in the week. It is not stacked on the day after heavy squats.",
    focus: "Serve plus one, then recovery to the center mark",
  },
  {
    slug: "volleyball",
    practice: "Volleyball practice",
    sharp: "Volleyball jump session",
    objective: "Approach jumps, landings, and court movement",
    why: "Jumping and landing are the cost. Heavy squats are not placed the day before a jump session.",
    focus: "Approach jumps with full landings, then easy pepper",
  },
  {
    slug: "pickleball",
    practice: "Pickleball play",
    sharp: "Pickleball match play",
    objective: "Hands at the kitchen and short-court coverage",
    why: "Pickleball is quick hands and short movement. The session stays sharp without turning into extra running volume.",
    focus: "Dinks, speed-ups, and reset to the kitchen",
  },
  {
    slug: "badminton",
    practice: "Badminton footwork",
    sharp: "Badminton match play",
    objective: "Lunges, overhead clears, and recovery to the center",
    why: "Badminton is lunges and repeated overhead work. The hard day is one session, not stacked on heavy legs.",
    focus: "Six-corner footwork, then controlled clears",
  },
  {
    slug: "cricket",
    practice: "Cricket nets",
    sharp: "Cricket fielding fitness",
    objective: "Net batting or bowling, plus the repeated sprints of fielding",
    why: "Nets and fielding ask for sprints between periods of standing. The hard fielding day stays away from heavy squats.",
    focus: "Nets, then 8 fielding shuttles with a full walk back",
  },
];

function isCourtSport(sport: string): boolean {
  return COURT_SPORTS.some((item) => item.slug === sport);
}

function joinNames(names: string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

export function weekday(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function daysBetween(start: string, end: string): number {
  const [ys, ms, ds] = start.split("-").map(Number);
  const [ye, me, de] = end.split("-").map(Number);
  const a = Date.UTC(ys, ms - 1, ds);
  const b = Date.UTC(ye, me - 1, de);
  return Math.round((b - a) / 86_400_000);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function sessionLoad(durationMin: number, intensity: Intensity, sport: Sport): number {
  return Math.round(durationMin * INTENSITY_FACTOR[intensity] * SPORT_FACTOR[sport]);
}

export function hasSevereSymptom(symptoms: string[]): boolean {
  return symptoms.some((symptom) =>
    (SEVERE_SYMPTOMS as readonly string[]).includes(symptom),
  );
}

export function safetyMessage(): string {
  return "Tamreen provides training guidance, not a medical diagnosis. Chest pain, fainting, severe pain, or breathlessness at rest are reasons to stop training and seek urgent professional care.";
}

function wants(ctx: AthleteContext, sport: CatalogSport): boolean {
  return ctx.sports.includes(sport);
}

function isTri(ctx: AthleteContext): boolean {
  return (
    wants(ctx, "triathlon") ||
    (wants(ctx, "running") && wants(ctx, "cycling") && wants(ctx, "swimming"))
  );
}

function durationFor(ctx: AthleteContext, phase: Phase, share: number): number {
  const phaseScale =
    phase === "taper" ? 0.62 : phase === "recovery" ? 0.68 : phase === "peak" ? 0.9 : 1;
  const experienceScale =
    ctx.experience === "beginner" ? 0.85 : ctx.experience === "elite" ? 1.05 : 1;
  return clamp(Math.round(ctx.minutesPerDay * share * phaseScale * experienceScale), 20, ctx.minutesPerDay);
}

function avoided(ctx: AthleteContext, slug: string, name: string): boolean {
  const haystack = `${slug} ${name}`.toLowerCase();
  return ctx.avoidExercises.some((item) => haystack.includes(item.toLowerCase()) || item.toLowerCase().includes(slug));
}

interface ExerciseSeed {
  slug: string;
  name: string;
  why: string;
}

const EXERCISE_SEEDS: Record<string, ExerciseSeed> = {
  back_squat: {
    slug: "back_squat",
    name: "Back squat",
    why: "Builds lower-body strength that supports running and cycling posture under fatigue.",
  },
  bench_press: {
    slug: "bench_press",
    name: "Bench press",
    why: "Builds horizontal pressing strength without dominating the aerobic week.",
  },
  romanian_deadlift: {
    slug: "romanian_deadlift",
    name: "Romanian deadlift",
    why: "Loads the hamstrings through a long range, which supports hip extension for running and cycling.",
  },
  single_leg_rdl: {
    slug: "single_leg_rdl",
    name: "Single-leg Romanian deadlift",
    why: "Improves unilateral posterior-chain strength and hip stability relevant to running mechanics.",
  },
  split_squat: {
    slug: "split_squat",
    name: "Bulgarian split squat",
    why: "Builds single-leg strength and knee control for pedaling and running.",
  },
  hip_thrust: {
    slug: "hip_thrust",
    name: "Hip thrust",
    why: "Trains hip extension, the position where cyclists and runners produce force.",
  },
  soleus_raise: {
    slug: "soleus_raise",
    name: "Seated soleus raise",
    why: "The soleus does a large share of the work in distance running. This trains it directly.",
  },
  calf_raise: {
    slug: "calf_raise",
    name: "Standing calf raise",
    why: "Raises calf capacity so easy and long runs cost less at the ankle.",
  },
  dead_bug: {
    slug: "dead_bug",
    name: "Dead bug",
    why: "Teaches the trunk to stay steady while the arms and legs move.",
  },
  pallof_press: {
    slug: "pallof_press",
    name: "Pallof press",
    why: "Builds anti-rotation strength for the bike position and the swim stroke.",
  },
  face_pull: {
    slug: "face_pull",
    name: "Face pull",
    why: "Balances pressing and supports the shoulder position used in swimming.",
  },
  band_external_rotation: {
    slug: "band_external_rotation",
    name: "Band external rotation",
    why: "Trains the rotator cuff so swim volume does not outrun shoulder control.",
  },
  lat_pulldown: {
    slug: "lat_pulldown",
    name: "Lat pulldown",
    why: "Builds the lat strength swimmers use in the catch and pull.",
  },
  pull_up: {
    slug: "pull_up",
    name: "Pull-up",
    why: "A vertical pull that transfers to the swim stroke and upper-body strength.",
  },
  push_up: {
    slug: "push_up",
    name: "Push-up",
    why: "A scalable press for sessions away from a heavy barbell.",
  },
  overhead_press: {
    slug: "overhead_press",
    name: "Overhead press",
    why: "Builds overhead strength and trunk stiffness.",
  },
  plank: {
    slug: "plank",
    name: "Plank",
    why: "Trains the trunk stiffness every sport uses when the limbs are moving.",
  },
  bicep_curl: {
    slug: "bicep_curl",
    name: "Biceps curl",
    why: "Adds arm work when hypertrophy is a goal, placed away from key aerobic sessions.",
  },
  thoracic_rotation: {
    slug: "thoracic_rotation",
    name: "Open book rotation",
    why: "Restores thoracic rotation so the swim catch is not limited by the upper back.",
  },
  walking_lunge: {
    slug: "walking_lunge",
    name: "Walking lunge",
    why: "Trains each leg on its own, which matches the single-leg demand of running.",
  },
  hip_flexor_stretch: {
    slug: "hip_flexor_stretch",
    name: "Half-kneeling hip flexor stretch",
    why: "Restores hip extension so the next run, ride, or sport session starts from a usable stride.",
  },
  hamstring_stretch: {
    slug: "hamstring_stretch",
    name: "Supine hamstring stretch",
    why: "Eases the posterior chain after hinging, running, or a long time on the bike.",
  },
  calf_stretch: {
    slug: "calf_stretch",
    name: "Standing calf stretch",
    why: "Gives the calf and Achilles the range they use on every stride.",
  },
  chest_stretch: {
    slug: "chest_stretch",
    name: "Doorway chest stretch",
    why: "Opens the chest after pressing so the shoulders can sit back for the next session.",
  },
  shoulder_stretch: {
    slug: "shoulder_stretch",
    name: "Cross-body shoulder stretch",
    why: "Settles the shoulder after pressing, pulling, or a swim.",
  },
};

function prescribe(ctx: AthleteContext, slugs: string[], hypertrophy: boolean, phase: Phase): PrescribedExercise[] {
  const endurance =
    isTri(ctx) || wants(ctx, "running") || wants(ctx, "cycling") || wants(ctx, "swimming");
  const sets = phase === "taper" ? 2 : hypertrophy && !endurance ? 3 : endurance && !hypertrophy ? 3 : 4;
  const reps = hypertrophy ? "8-12" : endurance && ctx.primaryGoal !== "increase_strength" ? "6" : "5";
  const rpe = phase === "taper" ? 6 : hypertrophy ? 8 : endurance ? 7 : 8;
  return slugs
    .map((slug) => EXERCISE_SEEDS[slug])
    .filter((exercise): exercise is ExerciseSeed => Boolean(exercise))
    .filter((exercise) => !avoided(ctx, exercise.slug, exercise.name))
    .map((exercise) => ({
      slug: exercise.slug,
      name: exercise.name,
      sets,
      reps,
      targetRpe: rpe,
      restSeconds: hypertrophy ? 90 : 150,
      tempo: "3-1-1-0",
      technique: "straight" as const,
      why: exercise.why,
    }));
}

export function strengthExercises(ctx: AthleteContext, lower: boolean, phase: Phase, weekIndex: number): PrescribedExercise[] {
  const hypertrophy = wants(ctx, "bodybuilding") || ctx.primaryGoal === "build_muscle" || ctx.primaryGoal === "recomposition";
  const runBias = wants(ctx, "running") || isTri(ctx);
  const bikeBias = wants(ctx, "cycling") || isTri(ctx);
  const swimBias = wants(ctx, "swimming") || isTri(ctx);
  if (!lower) {
    const upper = swimBias
      ? ["face_pull", "band_external_rotation", "lat_pulldown", "dead_bug", "thoracic_rotation"]
      : hypertrophy
        ? ["bench_press", "pull_up", "overhead_press", "bicep_curl", "plank"]
        : ["bench_press", "pull_up", "face_pull", "plank"];
    return prescribe(ctx, upper, hypertrophy, phase);
  }
  if (isTri(ctx)) {
    const runDay = weekIndex % 2 === 0;
    return prescribe(
      ctx,
      runDay
        ? ["single_leg_rdl", "split_squat", "soleus_raise", "dead_bug"]
        : ["romanian_deadlift", "hip_thrust", "split_squat", "pallof_press"],
      hypertrophy,
      phase,
    );
  }
  if (runBias) {
    return prescribe(ctx, ["single_leg_rdl", "walking_lunge", "soleus_raise", "calf_raise", "dead_bug"], hypertrophy, phase);
  }
  if (bikeBias) {
    return prescribe(ctx, ["romanian_deadlift", "hip_thrust", "split_squat", "pallof_press"], hypertrophy, phase);
  }
  if (swimBias) {
    return prescribe(ctx, ["face_pull", "lat_pulldown", "dead_bug", "thoracic_rotation", "plank"], hypertrophy, phase);
  }
  return prescribe(ctx, ["back_squat", "romanian_deadlift", "walking_lunge", "plank"], hypertrophy, phase);
}

const STRETCH_SLUGS = ["hip_flexor_stretch", "hamstring_stretch", "calf_stretch", "chest_stretch", "shoulder_stretch"] as const;
const CORE_MOVES = new Set(["plank", "dead_bug", "pallof_press", "farmer_carry", "thoracic_rotation"]);
const LOWER_MOVE = /squat|lunge|deadlift|rdl|hinge|calf|soleus|hip_thrust|step_up|leg_press|hamstring/;
const UPPER_MOVE = /bench|press|pull|push_up|curl|face_pull|external_rotation|pulldown/;

function stretchSlugsFor(sport: Sport, lowerBody: boolean): string[] {
  if (sport === "strength" || sport === "bodybuilding") {
    return lowerBody ? ["hip_flexor_stretch", "hamstring_stretch"] : ["chest_stretch", "shoulder_stretch"];
  }
  if (sport === "swimming") return ["shoulder_stretch", "chest_stretch"];
  if (sport === "cycling") return ["hip_flexor_stretch", "hamstring_stretch"];
  return ["hip_flexor_stretch", "calf_stretch"];
}

function listAvoided(avoid: string[], slug: string, name: string): boolean {
  const haystack = `${slug} ${name}`.toLowerCase();
  return avoid.some((item) => {
    const needle = item.toLowerCase().trim();
    if (!needle) return false;
    return haystack.includes(needle) || needle.includes(slug.replaceAll("_", " ")) || needle.includes(slug);
  });
}

export function stretchLibrary(): Array<{ slug: string; name: string }> {
  return STRETCH_SLUGS.flatMap((slug) => {
    const exercise = EXERCISE_SEEDS[slug];
    return exercise ? [{ slug: exercise.slug, name: exercise.name }] : [];
  });
}

export function stretchExercises(sport: Sport, lowerBody: boolean, avoid: string[]): PrescribedExercise[] {
  return stretchSlugsFor(sport, lowerBody).flatMap((slug) => {
    const exercise = EXERCISE_SEEDS[slug];
    if (!exercise || listAvoided(avoid, exercise.slug, exercise.name)) return [];
    return [{
      slug: exercise.slug,
      name: exercise.name,
      sets: 1,
      reps: "30 sec",
      targetRpe: 3,
      restSeconds: 15,
      tempo: "relaxed",
      technique: "straight" as const,
      why: exercise.why,
    }];
  });
}

export function withSessionStretches<T extends { sport: Sport; lowerBody: boolean; exercises: PrescribedExercise[]; structure: Record<string, unknown> }>(
  session: T,
  avoid: string[],
): T {
  const extra = stretchExercises(session.sport, session.lowerBody, avoid).filter(
    (exercise) => !session.exercises.some((current) => current.slug === exercise.slug),
  );
  if (!extra.length) return session;
  const exercises = [...session.exercises, ...extra];
  return {
    ...session,
    exercises,
    structure: { ...session.structure, exercises: exercises.map((exercise) => exercise.slug) },
  };
}

export function strengthFocus(session: {
  sport: string;
  lowerBody: boolean;
  title: string;
  exercises?: Array<{ slug: string; name?: string }>;
}): "upper" | "lower" | "both" | null {
  if (session.sport !== "strength" && session.sport !== "bodybuilding") return null;
  let upper = false;
  let lower = false;
  for (const exercise of session.exercises ?? []) {
    const slug = exercise.slug.toLowerCase();
    if (slug.includes("stretch") || CORE_MOVES.has(slug)) continue;
    const name = (exercise.name ?? "").toLowerCase();
    if (name.includes("stretch")) continue;
    const haystack = `${slug} ${name}`;
    if (LOWER_MOVE.test(haystack)) lower = true;
    else if (UPPER_MOVE.test(haystack)) upper = true;
  }
  if (upper && lower) return "both";
  if (lower) return "lower";
  if (upper) return "upper";
  const title = session.title.toLowerCase();
  if (title.includes("lower")) return "lower";
  if (title.includes("upper")) return "upper";
  return session.lowerBody ? "lower" : "upper";
}

export function complementPartner(ctx: AthleteContext): Sport | null {
  if (!ctx.gymAccess) return null;
  if (isTri(ctx) || wants(ctx, "running")) return "running";
  if (wants(ctx, "cycling")) return "cycling";
  if (ctx.poolAccess && wants(ctx, "swimming")) return "swimming";
  const courts = COURT_SPORTS.filter((item) => wants(ctx, item.slug)).map((item) => item.slug);
  const named = courts.find((sport) => ctx.primaryGoal.includes(sport));
  return named ?? courts[0] ?? null;
}

interface Template {
  sport: Sport;
  title: string;
  objective: string;
  intensity: Intensity;
  importance: PlannedSession["importance"];
  share: number;
  lowerBody: boolean;
  quality: boolean;
  recoveryHours: number;
  why: string;
  zones: Record<string, string>;
  structure: Record<string, unknown>;
  strengthLower?: boolean;
  /** The one session that counts as this sport for the week. Extras fill leftover days. */
  required?: boolean;
  exerciseSlugs?: string[];
}

const HYPERTROPHY_SPLITS: Array<{ title: string; objective: string; why: string; slugs: string[]; lower: boolean; pattern: string }> = [
  {
    title: "Bodybuilding push",
    objective: "Chest, shoulders, and arms for muscle size",
    why: "You selected bodybuilding, so this day is hypertrophy work. It stays separate from the strength sessions.",
    slugs: ["bench_press", "overhead_press", "push_up"],
    lower: false,
    pattern: "push hypertrophy",
  },
  {
    title: "Bodybuilding pull",
    objective: "Back and arms for muscle size",
    why: "You selected bodybuilding, so this day trains the back and arms for size. It is not folded into a general strength session.",
    slugs: ["lat_pulldown", "pull_up", "bicep_curl", "face_pull"],
    lower: false,
    pattern: "pull hypertrophy",
  },
  {
    title: "Bodybuilding legs",
    objective: "Quads, hamstrings, and calves for muscle size",
    why: "You selected bodybuilding, so the legs get a hypertrophy session. It stays away from the long run and the interval day.",
    slugs: ["split_squat", "romanian_deadlift", "walking_lunge", "calf_raise"],
    lower: true,
    pattern: "leg hypertrophy",
  },
];

function hypertrophySplits(weekIndex: number) {
  return [0, 1, 2].map((offset) => HYPERTROPHY_SPLITS[(weekIndex + offset) % HYPERTROPHY_SPLITS.length]);
}

function servesGoal(ctx: AthleteContext, sport: Sport): boolean {
  if (ctx.primaryGoal === "general_hybrid" || ctx.primaryGoal === "custom") return true;
  const goal = `${ctx.primaryGoal} ${ctx.goals.join(" ")}`.toLowerCase();
  if (sport === "running" && /run|5k|10k|marathon|ironman|triathlon/.test(goal)) return true;
  if (sport === "cycling" && /cycl|ironman|triathlon/.test(goal)) return true;
  if (sport === "swimming" && /swim|ironman|triathlon/.test(goal)) return true;
  if (sport === "strength" && goal.includes("strength")) return true;
  if (sport === "bodybuilding" && /muscle|recomp|fat|bodybuild/.test(goal)) return true;
  return isCourtSport(sport) && goal.includes(sport);
}

function trainingDayCount(ctx: AthleteContext): number {
  return Math.max(new Set(ctx.preferredDays.filter((day) => day >= 0 && day <= 6)).size, 1);
}

function allowsTwoSessions(ctx: Pick<AthleteContext, "multipleSessionsPerDay" | "minutesPerDay">): boolean {
  return ctx.multipleSessionsPerDay === true && ctx.minutesPerDay >= 40;
}

function markRequired(ctx: AthleteContext, items: Template[]): Template[] {
  const shortRun = ctx.primaryGoal === "improve_5k" || ctx.primaryGoal === "improve_10k";
  const seen = new Set<string>();
  return items.map((item) => {
    let required = false;
    const claim = (key: string) => {
      if (seen.has(key)) return;
      seen.add(key);
      required = true;
    };
    if (item.sport === "running") {
      if (shortRun ? item.quality : item.title === "Long run") claim("running");
    } else if (item.sport === "cycling" || item.sport === "swimming" || item.sport === "strength" || isCourtSport(item.sport)) {
      claim(item.sport);
    } else if (item.sport === "bodybuilding") {
      claim("bodybuilding");
    } else if (item.sport === "mobility") {
      claim("mobility");
    }
    return { ...item, required };
  });
}

function extraRank(item: Template): number {
  if (item.importance === "key") return 0;
  if (item.sport === "bodybuilding") return 1;
  if (item.sport === "strength") return 2;
  return 3;
}

function frequencyPrefsFromContext(ctx: AthleteContext): SportFrequencyPreference[] {
  return (ctx.sportFrequencies ?? []).map((row) => ({
    sport: row.sport,
    sessionsPerWeek: row.sessionsPerWeek,
    mode: row.mode,
    preferredDays: row.preferredDays,
    strictAvailability: row.strictAvailability,
    experience: row.experience,
  }));
}

function applyFrequencyCaps(ctx: AthleteContext, picked: Template[], weekIndex: number): Template[] {
  const prefs = frequencyPrefsFromContext(ctx);
  if (!prefs.some((row) => row.sessionsPerWeek != null)) return picked;
  const quotas = resolveSportQuotas({
    sports: ctx.sports,
    preferences: prefs,
    availableDays: ctx.preferredDays,
    multipleSessionsPerDay: Boolean(ctx.multipleSessionsPerDay),
    gymAttendancePerWeek: ctx.gymAttendancePerWeek,
  });
  const counts = new Map<string, number>();
  const out: Template[] = [];
  let gymSlot = 0;
  for (const item of picked) {
    const sportKey = item.sport === "brick" ? "running" : item.sport;
    const target = targetCountForSport(quotas, sportKey, weekIndex);
    // Also honour shared gym attendance for strength/bodybuilding.
    const gymTarget = GYM_SPORTS_SET.has(item.sport) && ctx.gymAttendancePerWeek != null
      ? ctx.gymAttendancePerWeek
      : null;
    if (gymTarget != null && GYM_SPORTS_SET.has(item.sport)) {
      const gymCount = out.filter((row) => GYM_SPORTS_SET.has(row.sport)).length;
      if (gymCount >= gymTarget) continue;
      const stimulus = gymStimulusForSlot(gymSlot, gymTarget);
      gymSlot += 1;
      if (stimulus === "mobility" || stimulus === "recovery") {
        out.push({
          ...item,
          sport: stimulus === "mobility" ? "mobility" : "recovery",
          title: stimulus === "mobility" ? "Gym mobility" : "Active recovery",
          objective: "Gym attendance with recovery stimulus — not additional heavy resistance load",
          intensity: "recovery",
          importance: "optional",
          lowerBody: false,
          quality: false,
          recoveryHours: 12,
          why: "High gym attendance mixes mobility and recovery so daily visits do not become seven maximal lifting days.",
          strengthLower: false,
        });
        continue;
      }
      if (stimulus === "stability" && item.sport === "bodybuilding") {
        out.push({
          ...item,
          title: "Core and stability",
          objective: "Stability and injury-risk reduction inside the gym attendance budget",
          intensity: "easy",
          importance: "supporting",
          lowerBody: false,
          why: "Stability work counts toward gym attendance without stacking heavy muscular stimulus.",
        });
        continue;
      }
    }
    if (target == null) {
      out.push(item);
      continue;
    }
    const used = counts.get(sportKey) ?? 0;
    if (used >= target) continue;
    counts.set(sportKey, used + 1);
    out.push(item);
  }
  return out;
}

const GYM_SPORTS_SET = new Set(["strength", "bodybuilding"]);

function pickWeekTemplates(ctx: AthleteContext, items: Template[], weekIndex: number): Template[] {
  const marked = markRequired(ctx, items);
  const days = trainingDayCount(ctx);
  const hardCap = allowsTwoSessions(ctx) ? days * 2 : days;
  const softCap = allowsTwoSessions(ctx) ? Math.min(hardCap, days + Math.ceil(days / 2)) : days;
  const required = marked.filter((item) => item.required);
  const muscleFocus = ctx.primaryGoal === "build_muscle" || ctx.primaryGoal === "recomposition" || ctx.primaryGoal === "lose_fat";
  const bodybuildingExtraCap = muscleFocus ? 2 : 1;
  let bodybuildingExtras = 0;
  const extras = marked
    .filter((item) => !item.required)
    .filter((item) => {
      if (item.sport !== "bodybuilding") return true;
      bodybuildingExtras += 1;
      return bodybuildingExtras <= bodybuildingExtraCap;
    })
    .sort((a, b) => extraRank(a) - extraRank(b));
  let picked: Template[];
  if (required.length <= hardCap) {
    picked = [...required];
  } else {
    const goal = required.filter((item) => servesGoal(ctx, item.sport));
    const rest = required.filter((item) => !servesGoal(ctx, item.sport));
    const ring = [...goal, ...rest];
    const start = weekIndex % ring.length;
    picked = [];
    for (let index = 0; index < hardCap; index += 1) picked.push(ring[(start + index) % ring.length]);
  }
  const room = Math.max(Math.min(softCap, hardCap) - picked.length, 0);
  picked.push(...extras.slice(0, room));
  if (weekIndex % 2 === 1) {
    const longIndex = picked.findIndex((item) => item.title === "Long run");
    const brickIndex = picked.findIndex((item) => item.sport === "brick");
    if (longIndex >= 0 && brickIndex >= 0) {
      const runs = picked.filter((item) => item.sport === "running").length;
      picked.splice(runs > 1 ? longIndex : brickIndex, 1);
    }
  }
  // When the athlete set sport frequencies, trim/expand toward those targets.
  // Missing preferences keep the legacy picked set unchanged.
  return applyFrequencyCaps(ctx, expandTowardFrequencyTargets(ctx, picked, marked, weekIndex), weekIndex);
}

function expandTowardFrequencyTargets(
  ctx: AthleteContext,
  picked: Template[],
  marked: Template[],
  weekIndex: number,
): Template[] {
  const prefs = frequencyPrefsFromContext(ctx);
  if (!prefs.some((row) => row.sessionsPerWeek != null)) return picked;
  const quotas = resolveSportQuotas({
    sports: ctx.sports,
    preferences: prefs,
    availableDays: ctx.preferredDays,
    multipleSessionsPerDay: Boolean(ctx.multipleSessionsPerDay),
    gymAttendancePerWeek: ctx.gymAttendancePerWeek,
  });
  const days = trainingDayCount(ctx);
  const hardCap = allowsTwoSessions(ctx) ? days * 2 : days;
  const next = [...picked];
  for (const quota of quotas) {
    if (quota.targetSessions == null) continue;
    const target = targetCountForSport(quotas, quota.sport, weekIndex) ?? quota.targetSessions;
    const sportKey = quota.sport;
    let count = next.filter((item) => (item.sport === "brick" ? "running" : item.sport) === sportKey).length;
    if (GYM_SPORTS_SET.has(sportKey) && ctx.gymAttendancePerWeek != null) {
      // Gym sports are filled via shared attendance in applyFrequencyCaps.
      continue;
    }
    while (count < target && next.length < hardCap) {
      const donor = marked.find((item) => item.sport === sportKey && !next.includes(item))
        ?? marked.find((item) => item.sport === sportKey);
      if (!donor) break;
      next.push({ ...donor, required: false, importance: "supporting" });
      count += 1;
    }
  }
  return next;
}

function partnerScore(session: PlannedSession): number {
  const focus = strengthFocus(session);
  if (focus === "lower" || focus === "both") return -1;
  if (session.sport === "running" && session.title !== "Long run" && !session.quality) return 6;
  if (session.sport === "cycling" || session.sport === "swimming" || isCourtSport(session.sport)) return 4;
  if (session.sport === "running" && session.title !== "Long run") return 3;
  if (session.sport === "brick") return 2;
  if (session.sport === "running") return 1;
  return 0;
}

function upperTemplate(template: Template): boolean {
  return (template.sport === "strength" || template.sport === "bodybuilding") && template.strengthLower === false;
}

function sameDayClash(template: Template, session: PlannedSession): boolean {
  const templateLift = template.sport === "strength" || template.sport === "bodybuilding";
  const sessionLift = session.sport === "strength" || session.sport === "bodybuilding";
  if (templateLift && sessionLift) return true;
  const templateHeavyLegs = Boolean(template.strengthLower);
  const sessionHeavyLegs = sessionLift && session.lowerBody;
  if (template.quality && session.quality) return true;
  if (templateHeavyLegs && (session.quality || session.title === "Long run" || session.sport === "running" || session.sport === "cycling" || session.sport === "brick" || isCourtSport(session.sport) || sessionHeavyLegs)) return true;
  if ((template.sport === "cycling" || template.sport === "brick") && template.lowerBody && sessionHeavyLegs) return true;
  if (template.title === "Long run" && sessionHeavyLegs) return true;
  if (template.sport === "running" && template.lowerBody && sessionHeavyLegs) return true;
  if (template.quality && template.lowerBody && isCourtSport(session.sport)) return true;
  if (isCourtSport(template.sport) && session.quality && session.lowerBody) return true;
  if (isCourtSport(template.sport) && sessionHeavyLegs) return true;
  return false;
}

/** Hard cap for same-day sessions. Onboarding allows at most two. */
export const MAX_SESSIONS_PER_DAY = 2;

export function maxSessionsPerDay(ctx: Pick<AthleteContext, "multipleSessionsPerDay" | "minutesPerDay">): number {
  return allowsTwoSessions(ctx) ? MAX_SESSIONS_PER_DAY : 1;
}

/**
 * Keep at most `maxPerDay` sessions on each date (preferring key work), then
 * make doubled days share `minutesPerDay` so onboarding minutes are respected.
 */
export function enforceDailyLimits(
  sessions: PlannedSession[],
  minutesPerDay: number,
  maxPerDay: number = MAX_SESSIONS_PER_DAY,
): PlannedSession[] {
  const cap = clamp(Math.floor(maxPerDay), 1, MAX_SESSIONS_PER_DAY);
  const budget = Math.max(1, minutesPerDay);
  const groups = new Map<string, PlannedSession[]>();
  for (const session of sessions) {
    const list = groups.get(session.date) ?? [];
    list.push(session);
    groups.set(session.date, list);
  }
  const kept: PlannedSession[] = [];
  for (const list of groups.values()) {
    const ranked = [...list].sort(
      (a, b) =>
        Number(b.importance === "key") - Number(a.importance === "key") ||
        Number(b.importance === "supporting") - Number(a.importance === "supporting") ||
        b.durationMin - a.durationMin ||
        a.title.localeCompare(b.title),
    );
    kept.push(...ranked.slice(0, cap));
  }
  return balanceDoubledDays(kept, budget);
}

/** True when adding `incoming` to `existing` on one day stays within the athlete's day caps. */
export function fitsDayCapacity(
  existing: Array<Pick<PlannedSession, "durationMin">>,
  incoming: Pick<PlannedSession, "durationMin">,
  minutesPerDay: number,
  maxPerDay: number = MAX_SESSIONS_PER_DAY,
): { ok: true } | { ok: false; reason: string } {
  const cap = clamp(Math.floor(maxPerDay), 1, MAX_SESSIONS_PER_DAY);
  if (existing.length >= cap) {
    return {
      ok: false,
      reason: cap === 1
        ? "That day already has a workout. Pick another day, or allow two workouts a day in onboarding."
        : "That day already has two workouts. The maximum is two per day.",
    };
  }
  const total = existing.reduce((sum, session) => sum + session.durationMin, 0) + incoming.durationMin;
  if (total > minutesPerDay) {
    return {
      ok: false,
      reason: `That day would reach ${total} minutes. You set ${minutesPerDay} minutes per day in onboarding.`,
    };
  }
  return { ok: true };
}

export function balanceDoubledDays(sessions: PlannedSession[], minutesPerDay: number): PlannedSession[] {
  const groups = new Map<string, PlannedSession[]>();
  for (const session of sessions) {
    const list = groups.get(session.date) ?? [];
    list.push(session);
    groups.set(session.date, list);
  }
  const adjusted = new Map<PlannedSession, PlannedSession>();
  for (const list of groups.values()) {
    if (list.length === 1) {
      const session = list[0];
      if (session.durationMin <= minutesPerDay) continue;
      const durationMin = clamp(session.durationMin, Math.min(15, minutesPerDay), minutesPerDay);
      adjusted.set(session, {
        ...session,
        durationMin,
        expectedLoad: sessionLoad(durationMin, session.intensity, session.sport),
      });
      continue;
    }
    if (list.length !== 2) continue;
    // Never invent more minutes than onboarding saved.
    const budget = Math.max(1, minutesPerDay);
    const floor = Math.max(1, Math.min(15, Math.floor(budget / 2)));
    const ranked = [...list].sort(
      (a, b) => Number(b.importance === "key") - Number(a.importance === "key") || b.durationMin - a.durationMin,
    );
    const rawTotal = ranked.reduce((sum, session) => sum + Math.max(session.durationMin, 0), 0);
    let primaryMin: number;
    let secondaryMin: number;
    if (rawTotal <= 0) {
      primaryMin = clamp(Math.round(budget * 0.55), floor, budget - floor);
      secondaryMin = budget - primaryMin;
    } else {
      // Keep the relative sizes from the planner, then scale exactly to the day budget.
      primaryMin = clamp(Math.round((ranked[0].durationMin / rawTotal) * budget), floor, budget - floor);
      secondaryMin = budget - primaryMin;
    }
    const durations = [primaryMin, secondaryMin];
    ranked.forEach((session, index) => {
      const durationMin = durations[index] ?? floor;
      adjusted.set(session, {
        ...session,
        durationMin,
        expectedLoad: sessionLoad(durationMin, session.intensity, session.sport),
      });
    });
  }
  return sessions.map((session) => adjusted.get(session) ?? session);
}

function wantedSports(ctx: AthleteContext): Sport[] {
  const tri = isTri(ctx);
  const sports: Sport[] = [];
  if (tri || wants(ctx, "running")) sports.push("running");
  if ((tri || wants(ctx, "cycling")) && (ctx.bikeAccess || wants(ctx, "cycling") || tri)) sports.push("cycling");
  if (ctx.poolAccess && (tri || wants(ctx, "swimming"))) sports.push("swimming");
  if (wants(ctx, "strength")) sports.push("strength");
  if (wants(ctx, "bodybuilding")) sports.push("bodybuilding");
  for (const court of COURT_SPORTS) {
    if (wants(ctx, court.slug)) sports.push(court.slug);
  }
  return sports;
}

function sportsRotate(ctx: AthleteContext, sessions: PlannedSession[], endDate: string): boolean {
  const wanted = wantedSports(ctx);
  if (wanted.length <= trainingDayCount(ctx) * (allowsTwoSessions(ctx) ? 2 : 1)) {
    const byWeek = new Map<string, Set<Sport>>();
    for (const session of sessions) {
      const start = addDays(session.date, -((weekday(session.date) + 6) % 7));
      const set = byWeek.get(start) ?? new Set<Sport>();
      set.add(session.sport);
      byWeek.set(start, set);
    }
    let fullWeekMissed = false;
    for (const [start, sports] of byWeek) {
      const days = ctx.preferredDays.length ? ctx.preferredDays : [1, 2, 3, 4, 5, 6];
      const dates = days.filter((day) => day >= 0 && day <= 6).map((day) => addDays(start, (day + 6) % 7));
      const full = dates.every((date) => date >= ctx.startDate && date <= endDate);
      if (full && wanted.some((sport) => !sports.has(sport))) fullWeekMissed = true;
    }
    return fullWeekMissed;
  }
  return true;
}

function templatesFor(ctx: AthleteContext, phase: Phase, weekIndex: number): Template[] {
  const tri = isTri(ctx);
  const run = tri || wants(ctx, "running");
  const bike = (tri || wants(ctx, "cycling")) && (ctx.bikeAccess || wants(ctx, "cycling") || tri);
  const swim = (tri || wants(ctx, "swimming")) && ctx.poolAccess;
  const court = COURT_SPORTS.filter((item) => wants(ctx, item.slug));
  const qualityIntensity: Intensity = phase === "base" || phase === "recovery" ? "tempo" : phase === "taper" ? "threshold" : "vo2";
  const items: Template[] = [];

  if (swim) {
    items.push({
      sport: "swimming",
      title: phase === "build" || phase === "peak" ? "Threshold swim" : "Endurance swim",
      objective: "Aerobic swimming with a controlled stroke",
      intensity: phase === "build" || phase === "peak" ? "threshold" : "easy",
      importance: "supporting",
      share: 0.7,
      lowerBody: false,
      quality: phase === "build" || phase === "peak",
      recoveryHours: 18,
      why: "Swimming adds cardiovascular load with less lower-body musculoskeletal fatigue than running.",
      zones: { pace: phase === "build" ? "CSS / threshold" : "easy aerobic" },
      structure: { stroke: "freestyle", focus: "long smooth repeats" },
    });
  }
  if (run) {
    items.push({
      sport: "running",
      title: phase === "recovery" ? "Recovery run" : "Easy run",
      objective: "Aerobic volume that does not steal the next key session",
      intensity: phase === "recovery" ? "recovery" : "easy",
      importance: "supporting",
      share: 0.75,
      lowerBody: true,
      quality: false,
      recoveryHours: 18,
      why: "Easy running builds the aerobic base the harder sessions sit on.",
      zones: { hr: "Zone 2", pace: "conversational" },
      structure: { surface: "flat" },
    });
    items.push({
      sport: "running",
      title: qualityIntensity === "vo2" ? "VO2 max intervals" : qualityIntensity === "threshold" ? "Threshold run" : "Tempo run",
      objective: "Raise the pace you can sustain without burying the legs the next day",
      intensity: qualityIntensity,
      importance: "key",
      share: 0.8,
      lowerBody: true,
      quality: true,
      recoveryHours: 36,
      why: "This is the week's running quality. It is placed away from heavy lower-body lifting.",
      zones: { pace: qualityIntensity === "vo2" ? "3k-5k effort" : "comfortably hard" },
      structure: { reps: qualityIntensity === "vo2" ? "5 x 3 min" : "20 min continuous" },
    });
    items.push({
      sport: "running",
      title: "Long run",
      objective: "Extend aerobic endurance",
      intensity: phase === "peak" ? "moderate" : "easy",
      importance: "key",
      share: 1,
      lowerBody: true,
      quality: false,
      recoveryHours: 36,
      why: "The long run is the endurance key. Heavy squats are not placed the day before it.",
      zones: { hr: "Zone 2" },
      structure: { finish: phase === "peak" ? "last 15 min steady" : "even effort" },
    });
  }
  if (bike) {
    items.push({
      sport: "cycling",
      title: phase === "build" || phase === "peak" ? "Sweet spot ride" : "Endurance ride",
      objective: bike && tri ? "Specific bike endurance for the event" : "Aerobic cycling",
      intensity: phase === "build" || phase === "peak" ? "tempo" : "easy",
      importance: phase === "build" ? "key" : "supporting",
      share: 0.9,
      lowerBody: true,
      quality: phase === "build" || phase === "peak",
      recoveryHours: 24,
      why: "Cycling carries a large share of endurance load with less impact than running.",
      zones: { power: phase === "build" ? "88-93% FTP" : "Zone 2" },
      structure: { cadence: "85-95 rpm" },
    });
  }
  if (tri && (phase === "build" || phase === "peak") && bike && run) {
    items.push({
      sport: "brick",
      title: "Bike-to-run brick",
      objective: "Practice running off the bike",
      intensity: "moderate",
      importance: "key",
      share: 1,
      lowerBody: true,
      quality: true,
      recoveryHours: 36,
      why: "A brick is an intentional combination. Tamreen does not treat the run off the bike as an accidental conflict.",
      zones: { bike: "steady", run: "event pace feel" },
      structure: { bikeMinShare: 0.7, runMinShare: 0.3 },
    });
  }
  const orderedCourt = [...court].sort((a, b) => Number(ctx.primaryGoal.includes(b.slug)) - Number(ctx.primaryGoal.includes(a.slug)));
  for (const play of orderedCourt) {
    const named = ctx.primaryGoal.includes(play.slug) || ctx.goals.some((goal) => goal.includes(play.slug));
    const endurance = tri || wants(ctx, "running") || wants(ctx, "cycling") || wants(ctx, "swimming");
    const focus = named || (!endurance && court.length <= 2);
    const sharp = phase === "build" || phase === "peak";
    items.push({
      sport: play.slug,
      title: sharp ? play.sharp : play.practice,
      objective: play.objective,
      intensity: phase === "recovery" || phase === "taper" ? "easy" : sharp ? "tempo" : "moderate",
      importance: focus ? "key" : "supporting",
      share: sharp ? 0.85 : 0.75,
      lowerBody: true,
      quality: sharp,
      recoveryHours: sharp ? 30 : 18,
      why: play.why,
      zones: { effort: sharp ? "match speed" : "practice pace" },
      structure: { focus: play.focus },
    });
  }
  if (wants(ctx, "strength")) {
    items.push({
      sport: "strength",
      title: "Lower-body strength",
      objective: court.length && !run && !bike ? "Strength that supports the sports you play" : "Strength that supports the endurance sports instead of competing with them",
      intensity: "moderate",
      importance: ctx.primaryGoal === "increase_strength" ? "key" : "supporting",
      share: 0.85,
      lowerBody: true,
      quality: false,
      recoveryHours: 36,
      why: "Lower-body strength is one of the sports you selected. It is scheduled away from interval running and the long run.",
      zones: {},
      structure: { pattern: "hinge and single leg" },
      strengthLower: true,
    });
    items.push({
      sport: "strength",
      title: swim && !run ? "Swim-support strength" : "Upper-body strength",
      objective: "Upper-body and trunk work with a low cost to the next run or ride",
      intensity: "moderate",
      importance: "supporting",
      share: 0.7,
      lowerBody: false,
      quality: false,
      recoveryHours: 18,
      why: "Upper-body strength is the selected strength work that recovers alongside easy aerobic days.",
      zones: {},
      structure: { pattern: swim ? "shoulders, lats, trunk" : "press and pull" },
      strengthLower: false,
    });
  }
  if (wants(ctx, "bodybuilding")) {
    const hypertrophyGoal = ctx.primaryGoal === "build_muscle" || ctx.primaryGoal === "recomposition" || ctx.primaryGoal === "lose_fat";
    hypertrophySplits(weekIndex).forEach((split, index) => {
      items.push({
        sport: "bodybuilding",
        title: split.title,
        objective: split.objective,
        intensity: "moderate",
        importance: hypertrophyGoal && index === 0 ? "key" : "supporting",
        share: index === 0 ? 0.85 : 0.7,
        lowerBody: split.lower,
        quality: false,
        recoveryHours: split.lower ? 36 : 18,
        why: split.why,
        zones: {},
        structure: { pattern: split.pattern },
        strengthLower: split.lower,
        exerciseSlugs: split.slugs,
      });
    });
  }
  if (items.length === 0) {
    items.push({
      sport: "mobility",
      title: "Mobility and easy aerobic",
      objective: "Keep a training rhythm while access or sports are still being set",
      intensity: "easy",
      importance: "optional",
      share: 0.6,
      lowerBody: false,
      quality: false,
      recoveryHours: 12,
      why: "There is not enough sport access yet for a full hybrid week.",
      zones: {},
      structure: {},
    });
  }
  return pickWeekTemplates(ctx, items, weekIndex);
}

function sportFrequencyFor(ctx: AthleteContext, sport: Sport | string): SportFrequencyContext | null {
  const key = sport === "brick" ? "running" : sport;
  return (ctx.sportFrequencies ?? []).find((row) => row.sport === key) ?? null;
}

function sportPinnedDays(freq: SportFrequencyContext | null): number[] | null {
  if (!freq?.preferredDays?.length) return null;
  const days = [...new Set(freq.preferredDays.filter((day) => day >= 0 && day <= 6))].sort((a, b) => a - b);
  return days.length ? days : null;
}

function placeTemplates(ctx: AthleteContext, weekStart: string, templates: Template[], phase: Phase, weekIndex: number): PlannedSession[] {
  const days = (ctx.preferredDays.length ? ctx.preferredDays : [1, 2, 3, 4, 5, 6])
    .filter((day) => day >= 0 && day <= 6)
    .sort((a, b) => a - b);
  // weekStart is Monday. Day 1 is Monday and day 0 is Sunday.
  const guarded = policyEventsFrom(schedulingEvents(ctx));
  const pool = days
    .map((day) => addDays(weekStart, (day + 6) % 7))
    .filter((date) => date >= ctx.startDate)
    .filter((date) => {
      const role = classifyDate(date, guarded).role;
      return role !== "event" && role !== "recovery_only";
    })
    .sort();
  const maxPerDay = maxSessionsPerDay(ctx);
  const counts = new Map<string, number>();
  const placed: PlannedSession[] = [];

  const openChoices = (template: Template, dates: string[]) => dates.filter((date) => {
    if ((counts.get(date) ?? 0) >= maxPerDay) return false;
    return !placed.some((session) => session.date === date && sameDayClash(template, session));
  });

  const take = (template: Template, prefer: (date: string) => number, pinned: number[] | null, strict: boolean): string | null => {
    const pinnedPool = pinned
      ? pool.filter((date) => pinned.includes(weekday(date)))
      : pool;
    // Prefer pinned weekdays. Soft pins may spill; strict fixed days stay on the athlete's choices.
    let choices = openChoices(template, pinnedPool);
    if (!choices.length && pinned && !strict) choices = openChoices(template, pool);
    if (!choices.length) return null;
    choices.sort((a, b) => prefer(b) - prefer(a) || a.localeCompare(b));
    return choices[0];
  };

  const ordered = [...templates].sort((a, b) => {
    const requiredDelta = Number(Boolean(b.required)) - Number(Boolean(a.required));
    if (requiredDelta) return requiredDelta;
    const keyDelta = Number(b.importance === "key") - Number(a.importance === "key");
    if (keyDelta) return keyDelta;
    const legsDelta = Number(Boolean(b.strengthLower)) - Number(Boolean(a.strengthLower));
    if (legsDelta) return legsDelta;
    return Number(servesGoal(ctx, b.sport)) - Number(servesGoal(ctx, a.sport));
  });
  for (const template of ordered) {
    const freq = sportFrequencyFor(ctx, template.sport);
    const pinned = sportPinnedDays(freq);
    const strict = Boolean(freq?.strictAvailability) || (freq?.mode === "fixed" && Boolean(pinned?.length));
    const date = take(template, (candidate) => {
      let score = 0;
      const neighbors = placed.filter((session) => Math.abs(daysBetween(session.date, candidate)) === 1);
      const heavyLegs = (session: PlannedSession) =>
        (session.sport === "strength" || session.sport === "bodybuilding") && session.lowerBody;
      const besideHeavyLegs = neighbors.some(heavyLegs);
      if (template.quality && neighbors.some((session) => session.quality || heavyLegs(session))) score -= 5;
      if (template.strengthLower && besideHeavyLegs) score -= 5;
      if (template.strengthLower && neighbors.some((session) => session.quality || session.title === "Long run" || session.sport === "cycling" || session.sport === "brick" || isCourtSport(session.sport))) score -= 5;
      if (besideHeavyLegs && (template.sport === "cycling" || template.sport === "brick" || template.sport === "running" || isCourtSport(template.sport))) score -= 5;
      if ((counts.get(candidate) ?? 0) === 0) score += 4;
      if (allowsTwoSessions(ctx) && upperTemplate(template) && (counts.get(candidate) ?? 0) > 0) {
        const best = placed
          .filter((session) => session.date === candidate)
          .reduce((top, session) => Math.max(top, partnerScore(session)), 0);
        if (best > 0) score += best;
      }
      if (template.title === "Long run" && (weekday(candidate) === 6 || weekday(candidate) === 0)) score += 3;
      if (template.sport === "brick" && weekday(candidate) >= 5) score += 2;
      if (template.sport === "swimming") score += 1;
      if (pinned?.includes(weekday(candidate))) score += strict ? 12 : 6;
      score -= Math.abs(daysBetween(pool[0] ?? candidate, candidate)) * 0.01;
      return score;
    }, pinned, strict);
    if (!date) continue;
    counts.set(date, (counts.get(date) ?? 0) + 1);
    const durationMin = durationFor(ctx, phase, template.share);
    const exercises = template.exerciseSlugs?.length
      ? prescribe(ctx, template.exerciseSlugs, true, phase).map((exercise) => ({
          ...exercise,
          sets: phase === "taper" || phase === "recovery" ? 2 : 3,
          reps: "8-12",
          restSeconds: 75,
        }))
      : template.sport === "strength" || template.sport === "bodybuilding"
        ? strengthExercises(ctx, Boolean(template.strengthLower), phase, weekIndex)
        : [];
    placed.push({
      date,
      sport: template.sport,
      title: template.title,
      objective: template.objective,
      durationMin,
      intensity: template.intensity,
      expectedLoad: sessionLoad(durationMin, template.intensity, template.sport),
      importance: template.importance,
      recoveryHours: template.recoveryHours,
      why: template.why,
      lowerBody: template.lowerBody && template.sport !== "swimming",
      quality: template.quality,
      phase,
      structure: { ...template.structure, exercises: exercises.map((exercise) => exercise.slug) },
      zones: template.zones,
      exercises,
    });
  }
  for (const session of placed) {
    if (strengthFocus(session) !== "upper") continue;
    const partner = placed
      .filter((item) => item.date === session.date && item !== session)
      .sort((a, b) => partnerScore(b) - partnerScore(a))[0];
    if (partner && partnerScore(partner) > 0) {
      const partnerName = partner.sport === "running" ? "running" : partner.sport.replaceAll("_", " ");
      session.why = `Upper-body strength shares this day with ${partnerName} so the sessions complement each other. Upper-body and lower-body lifting stay on different days.`;
    }
  }
  return enforceDailyLimits(placed, ctx.minutesPerDay, maxPerDay)
    .map((session) => withSessionStretches(session, ctx.avoidExercises))
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export function phaseForWeek(weekIndex: number, totalWeeks: number): Phase {
  if (totalWeeks <= 4) {
    if (weekIndex >= totalWeeks - 1) return "taper";
    return weekIndex % 4 === 3 ? "recovery" : "build";
  }
  const remaining = totalWeeks - weekIndex;
  if (remaining <= 2) return "taper";
  if (remaining <= 4) return "peak";
  if (weekIndex > 0 && weekIndex % 4 === 3 && remaining > 5) return "recovery";
  if (remaining <= Math.ceil(totalWeeks * 0.55)) return "build";
  return "base";
}

export function recommendedWeeklyLoad(ctx: AthleteContext): number {
  const experience = { beginner: 0.75, intermediate: 1, advanced: 1.12, elite: 1.22 }[ctx.experience];
  const days = Math.max(ctx.preferredDays.length, 1);
  return Math.round(ctx.minutesPerDay * days * 0.7 * experience);
}

function mondayOf(iso: string): string {
  return addDays(iso, -((weekday(iso) + 6) % 7));
}

export function buildPlan(ctx: AthleteContext): BuiltPlan {
  const eventWeeks = ctx.eventDate ? Math.max(1, Math.ceil(daysBetween(ctx.startDate, ctx.eventDate) / 7)) : 8;
  // Allow up to 26 weeks so distant events (e.g. 6 months away) are covered by the taper.
  const weeks = clamp(eventWeeks, 4, 26);
  const origin = mondayOf(ctx.startDate);
  const sessions: PlannedSession[] = [];
  const blocks: TrainingBlock[] = [];
  let blockStart = ctx.startDate;
  let currentPhase = phaseForWeek(0, weeks);
  for (let week = 0; week < weeks; week += 1) {
    const phase = ctx.redFlag ? "recovery" : phaseForWeek(week, weeks);
    const weekStart = addDays(origin, week * 7);
    if (phase !== currentPhase) {
      blocks.push({
        phase: currentPhase,
        name: blockName(currentPhase),
        startDate: blockStart,
        endDate: addDays(weekStart, -1),
        focus: blockFocus(currentPhase, ctx),
        sortOrder: blocks.length,
      });
      blockStart = weekStart;
      currentPhase = phase;
    }
    sessions.push(
      ...placeTemplates(ctx, weekStart, templatesFor(ctx, phase, week), phase, week).filter(
        (session) => session.date >= ctx.startDate,
      ),
    );
  }
  // Align the plan end with the event date when it falls within the horizon.
  const calculatedEnd = addDays(ctx.startDate, weeks * 7 - 1);
  const endDate = ctx.eventDate && ctx.eventDate > ctx.startDate && ctx.eventDate <= calculatedEnd
    ? ctx.eventDate
    : calculatedEnd;
  blocks.push({
    phase: currentPhase,
    name: blockName(currentPhase),
    startDate: blockStart,
    endDate,
    focus: blockFocus(currentPhase, ctx),
    sortOrder: blocks.length,
  });
  const courtNames = COURT_SPORTS.filter((item) => wants(ctx, item.slug)).map((item) => item.slug);
  const hasRun = isTri(ctx) || wants(ctx, "running");
  const hasBike = isTri(ctx) || wants(ctx, "cycling");
  const hasSwim = (isTri(ctx) || wants(ctx, "swimming")) && ctx.poolAccess;
  const scheduled = new Set(sessions.map((session) => session.sport));
  const trainingNotes = [
    scheduled.has("bodybuilding")
      ? "Bodybuilding is its own hypertrophy work in this plan (push, pull, and legs). It is not replaced by a general strength session, and the leg day stays away from the long run and interval running."
      : "",
    hasRun || hasBike || hasSwim ? "Heavy lower-body strength is kept away from interval running and the long run." : "",
    "Every workout includes stretching.",
    hasSwim ? "Swimming is used as cardiovascular work that does not beat up the legs the way running does." : "",
    courtNames.length ? `Practice for ${joinNames(courtNames)} is in this plan. Match-speed days stay away from heavy squats.` : "",
    allowsTwoSessions(ctx)
      ? "You said more than one workout on the same day is fine, so some days have two sessions and those two share the minutes you set for the day. Upper-body strength shares a day with a complementary sport such as running, and upper-body and lower-body lifting stay on different days."
      : "Each training day has one workout, so every selected sport gets its own session. Upper-body and lower-body lifting stay on different days.",
    sportsRotate(ctx, sessions, endDate)
      ? "There are more selected sports than training days, so the extra sports rotate through the plan and every one of them still appears."
      : "",
  ].filter(Boolean);
  const activeEvents = schedulingEvents(ctx);
  const multiEventNotes = activeEvents.length > 1
    ? `One integrated schedule covers ${activeEvents.length} active events (${activeEvents.map((event) => `${event.name}/${event.priority}`).join(", ")}). Primary goals get taper priority; secondary and practice races share useful sessions instead of stacking separate plans.`
    : "";
  const taggedSessions = sessions.map((session) => {
    const supports = activeEvents.filter((event) => {
      const sports = event.sports ?? [];
      if (!sports.length) return event.priority !== "practice" || session.importance !== "optional";
      if (session.sport === "brick") return sports.includes("running") || sports.includes("cycling") || event.discipline === "triathlon";
      if (session.sport === "strength" || session.sport === "bodybuilding" || session.sport === "mobility" || session.sport === "recovery") return true;
      return sports.includes(session.sport as "running" | "cycling" | "swimming" | "strength");
    });
    return {
      ...session,
      structure: {
        ...session.structure,
        supportsEventIds: supports.map((event) => event.id),
        supportsEventNames: supports.map((event) => event.name),
      },
      why: supports.length
        ? `${session.why} Supports: ${supports.map((event) => event.name).join(", ")}.`
        : session.why,
    };
  });

  // Event-aware pass: replace event-day training with the competition, then taper primary (and light secondary).
  let eventAwareSessions = taggedSessions;
  if (activeEvents.length) {
    eventAwareSessions = applyEventDaysToSessions(taggedSessions, activeEvents)
      .filter((session) => session.date >= ctx.startDate);
    const primary = activeEvents.find((event) => event.priority === "primary") ?? activeEvents[0];
    if (primary) {
      eventAwareSessions = scaleSessionsForTaper(eventAwareSessions, primary, primary.priority, {
        templateSlug: null,
      });
    }
    for (const secondary of activeEvents.filter((event) => event.priority === "secondary")) {
      eventAwareSessions = scaleSessionsForTaper(eventAwareSessions, secondary, "secondary", {
        templateSlug: null,
      });
    }
  }

  const explanation = [
    `This is one plan for ${ctx.sports.length ? joinNames(ctx.sports) : "general training"}.`,
    ctx.eventName && ctx.eventDate
      ? `${ctx.eventName} is on ${ctx.eventDate}, so the block order moves from base toward a taper instead of repeating four unrelated programs.`
      : "No event date is set, so the plan uses an eight-to-sixteen week base and build rhythm with a recovery week every fourth week.",
    multiEventNotes,
    activeEvents.length
      ? "The day before each event is recovery, mobility, and rest, with no workout. The event day is only the event."
      : "",
    trainingNotes.join(" ") || "The week follows the sports and the days you selected.",
    ctx.poolAccess ? "" : "Pool access is off, so swim sessions are not scheduled.",
    ctx.redFlag
      ? "A current red-flag injury is on the profile, so this draft stays in recovery until that status changes."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return {
    name: activeEvents.length > 1
      ? `Multi-event plan · ${ctx.eventName ?? "hybrid"}`
      : ctx.eventName ? `${ctx.eventName} plan` : "Hybrid training plan",
    explanation,
    startDate: ctx.startDate,
    endDate,
    blocks,
    sessions: enforceDailyLimits(eventAwareSessions, ctx.minutesPerDay, maxSessionsPerDay(ctx)),
  };
}

function blockName(phase: Phase): string {
  return { base: "Base", build: "Build", peak: "Peak", taper: "Taper", recovery: "Recovery" }[phase];
}

function blockFocus(phase: Phase, ctx: AthleteContext): string {
  if (phase === "base") return "Aerobic volume, technique, and strength that does not create extra fatigue.";
  if (phase === "build") return "Add quality and event-specific work while keeping easy days easy.";
  if (phase === "peak") return `Race-specific work for ${ctx.primaryGoal.replaceAll("_", " ")}.`;
  if (phase === "taper") return "Keep a little intensity and cut volume so the event week is fresh.";
  return "Deload. Keep the habit, drop the fatigue.";
}

export function findConflicts(sessions: PlannedSession[]): ConflictFinding[] {
  const findings: ConflictFinding[] = [];
  for (let i = 0; i < sessions.length; i += 1) {
    for (let j = i + 1; j < sessions.length; j += 1) {
      const a = sessions[i];
      const b = sessions[j];
      const gap = Math.abs(daysBetween(a.date, b.date));
      if (gap > 1) continue;
      const earlier = a.date <= b.date ? a : b;
      const later = a.date <= b.date ? b : a;
      const earlierIndex = a.date <= b.date ? i : j;
      const laterIndex = a.date <= b.date ? j : i;
      if (earlier.sport === "brick" || later.sport === "brick") continue;
      const focusA = strengthFocus(a);
      const focusB = strengthFocus(b);
      const regions = [focusA, focusB].filter((focus): focus is "upper" | "lower" | "both" => focus != null);
      if (gap === 0 && (regions.includes("both") || (regions.includes("upper") && regions.includes("lower")))) {
        findings.push({
          severity: "high",
          title: "Upper and lower body are on the same day",
          explanation: "Upper-body strength and lower-body strength on the same day compete for recovery. Pair upper-body strength with running or another complementary sport, and keep lower-body lifting on a different day.",
          factors: [
            `${a.title} on ${a.date} is ${focusA ?? a.sport} work.`,
            `${b.title} on ${b.date} is ${focusB ?? b.sport} work.`,
            "Tamreen does not pair upper-body and lower-body lifting on the same day.",
          ],
          sessionA: i,
          sessionB: j,
        });
        continue;
      }
      const heavyLower = (session: PlannedSession) => strengthFocus(session) === "lower" && session.intensity !== "recovery";
      const hardRun = (session: PlannedSession) => session.sport === "running" && (session.quality || session.title === "Long run");
      const lowerSession = [a, b].find(heavyLower);
      const runSession = [a, b].find((session) => hardRun(session) && session !== lowerSession);
      if (lowerSession && runSession) {
        findings.push({
          severity: runSession.intensity === "vo2" ? "high" : "warning",
          title: "Training conflict detected",
          explanation: "Heavy lower-body strength training may reduce the quality of the next running session.",
          factors: [
            `${lowerSession.title} on ${lowerSession.date} loads the same muscles the run needs.`,
            `${runSession.title} on ${runSession.date} is a ${runSession.intensity} running session.`,
            "Tamreen separates these so the interval or long run is not performed on pre-fatigued legs.",
          ],
          sessionA: lowerSession === a ? i : j,
          sessionB: runSession === a ? i : j,
        });
      } else if (heavyLower(earlier) && isCourtSport(later.sport) && later.quality) {
        findings.push({
          severity: "warning",
          title: "Training conflict detected",
          explanation: "Heavy lower-body strength the day before match speed makes the sport session slower and less sharp.",
          factors: [
            `${earlier.title} on ${earlier.date} loads the legs the sport session needs.`,
            `${later.title} on ${later.date} is a ${later.intensity} ${later.sport} session.`,
            "Tamreen separates these so match speed is not performed on pre-fatigued legs.",
          ],
          sessionA: earlierIndex,
          sessionB: laterIndex,
        });
      } else if (earlier.title === "Long run" && heavyLower(later)) {
        findings.push({
          severity: "warning",
          title: "Training conflict detected",
          explanation: "A long run leaves lower-body fatigue that makes the next heavy strength session less useful.",
          factors: [
            `${earlier.title} on ${earlier.date} is a long lower-body aerobic session.`,
            `${later.title} on ${later.date} asks for heavy lower-body force.`,
          ],
          sessionA: earlierIndex,
          sessionB: laterIndex,
        });
      } else if (earlier.quality && later.quality && earlier.sport !== later.sport) {
        findings.push({
          severity: "high",
          title: "Training conflict detected",
          explanation: "Two high-intensity sessions this close stack cardiovascular fatigue across sports.",
          factors: [
            `${earlier.title} is ${earlier.intensity}.`,
            `${later.title} is ${later.intensity}.`,
            "The sports feel different, but the heart and recovery budget are shared.",
          ],
          sessionA: earlierIndex,
          sessionB: laterIndex,
        });
      }
    }
  }
  // Muscle-group and cross-methodology overlap (strength ↔ bodybuilding ↔ endurance).
  return mergeConflictFindings(findings, findCrossSportConflicts(sessions));
}

export interface OptimizeViolation {
  kind: "capacity" | "future_compression" | "recovery_week" | "completed_session";
  detail: string;
}

export interface OptimizeResult {
  sessions: PlannedSession[];
  changes: ScheduleChange[];
  explanation: string;
  violations: OptimizeViolation[];
  feasible: boolean;
}

function dailyTotals(sessions: PlannedSession[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const session of sessions) {
    totals.set(session.date, (totals.get(session.date) ?? 0) + session.durationMin);
  }
  return totals;
}

function isFixedEventSession(session: PlannedSession): boolean {
  const structure = session.structure as { isEventSession?: boolean; eventId?: string };
  return Boolean(structure.isEventSession || structure.eventId || session.intensity === "race");
}

export function optimizeWeek(ctx: AthleteContext, sessions: PlannedSession[], horizonDays = 14): OptimizeResult {
  if (!sessions.length) {
    return { sessions, changes: [], explanation: "There are no sessions to move.", violations: [], feasible: true };
  }

  // Never move completed sessions.
  const completedViolations: OptimizeViolation[] = sessions
    .filter((session) => (session as PlannedSession & { status?: string }).status === "completed")
    .map((session) => ({ kind: "completed_session" as const, detail: `${session.title} on ${session.date} is completed and will not be moved.` }));

  // Event / race days stay on their competition date — never float to later days.
  const eventViolations: OptimizeViolation[] = sessions
    .filter((session) => isFixedEventSession(session) && (session as PlannedSession & { status?: string }).status !== "completed")
    .map((session) => ({
      kind: "completed_session" as const,
      detail: `${session.title} on ${session.date} is an event day and will not be moved.`,
    }));

  const mutableSessions = sessions.filter((session) => {
    const status = (session as PlannedSession & { status?: string }).status;
    if (status === "completed") return false;
    if (isFixedEventSession(session)) return false;
    return true;
  });

  // Enforce horizon: only move sessions within [today, today + horizonDays].
  const horizonEnd = addDays(ctx.startDate, horizonDays);
  const futureCompressionViolations: OptimizeViolation[] = mutableSessions
    .filter((session) => session.date > horizonEnd)
    .map((session) => ({ kind: "future_compression" as const, detail: `${session.title} on ${session.date} is beyond the ${horizonDays}-day horizon and will not be moved.` }));

  const inScope = mutableSessions.filter((session) => session.date <= horizonEnd && session.date >= ctx.startDate);
  const outOfScope = mutableSessions.filter((session) => session.date > horizonEnd || session.date < ctx.startDate);

  if (!inScope.length) {
    const allViolations = [...completedViolations, ...eventViolations, ...futureCompressionViolations];
    return { sessions, changes: [], explanation: "There are no sessions within the scheduling window.", violations: allViolations, feasible: false };
  }

  const weekStart = addDays(inScope[0].date, -((weekday(inScope[0].date) + 6) % 7));
  const phase = inScope[0].phase;
  const templates: Template[] = inScope.map((session) => ({
    sport: session.sport,
    title: session.title,
    objective: session.objective,
    intensity: session.intensity,
    importance: session.importance,
    share: session.durationMin / Math.max(ctx.minutesPerDay, 1),
    lowerBody: session.lowerBody,
    quality: session.quality,
    recoveryHours: session.recoveryHours,
    why: session.why,
    zones: session.zones,
    structure: session.structure,
    strengthLower: session.lowerBody && (session.sport === "strength" || session.sport === "bodybuilding"),
  }));

  const dayCap = maxSessionsPerDay(ctx);
  const placed = enforceDailyLimits(placeTemplates(ctx, weekStart, templates, phase, 0), ctx.minutesPerDay, dayCap);

  // Validate capacity: placed sessions must not exceed minutesPerDay or the per-day session cap.
  const placedTotals = dailyTotals(placed);
  const capacityViolations: OptimizeViolation[] = [];
  const perDayCounts = new Map<string, number>();
  for (const session of placed) perDayCounts.set(session.date, (perDayCounts.get(session.date) ?? 0) + 1);
  for (const [date, total] of placedTotals) {
    if (total > ctx.minutesPerDay) {
      capacityViolations.push({
        kind: "capacity",
        detail: `${date} would have ${total} planned minutes, exceeding the ${ctx.minutesPerDay} min/day limit. Sessions on this day were not moved.`,
      });
    }
  }
  for (const [date, count] of perDayCounts) {
    if (count > dayCap) {
      capacityViolations.push({
        kind: "capacity",
        detail: `${date} would have ${count} sessions, exceeding the ${dayCap}-workout day limit. Sessions on this day were not moved.`,
      });
    }
  }

  // If any capacity violations, do not apply changes on affected days.
  const violatingDays = new Set(capacityViolations.map((v) => v.detail.split(" ")[0]));
  const safePlaced = placed.filter((session) => !violatingDays.has(session.date));

  const changes: ScheduleChange[] = [];
  const used = new Set<number>();
  for (const next of safePlaced) {
    const matchIndex = inScope.findIndex((session, index) => !used.has(index) && session.title === next.title);
    if (matchIndex < 0) continue;
    used.add(matchIndex);
    if (inScope[matchIndex].date !== next.date) {
      changes.push({
        fromDate: inScope[matchIndex].date,
        toDate: next.date,
        title: next.title,
        reason: "Moved to respect recovery between lower-body strength and harder running.",
      });
    }
  }

  const fixedSessions = sessions.filter((session) => {
    const status = (session as PlannedSession & { status?: string }).status;
    return status === "completed" || isFixedEventSession(session);
  });

  const merged = [
    ...inScope.map((session) => {
      if (violatingDays.has(session.date)) return session;
      const change = changes.find((c) => c.title === session.title && c.fromDate === session.date);
      return change ? { ...session, date: change.toDate, phase } : session;
    }),
    ...outOfScope,
    ...fixedSessions,
  ];

  const allViolations = [...completedViolations, ...eventViolations, ...futureCompressionViolations, ...capacityViolations];
  const feasible = capacityViolations.length === 0;

  return {
    sessions: merged.sort((a, b) => a.date.localeCompare(b.date)),
    changes,
    explanation: changes.length
      ? "Tamreen rearranged this week so heavy lower-body work and high-intensity running are not stacked, while key sessions stay inside the days you marked available."
      : "This week already respects availability, recovery spacing, and key-session priority.",
    violations: allViolations,
    feasible,
  };
}

/** Stored "changes" that only restate a session which is not moving. */
export function isNoOpAdaptationChange(change: { why?: string | null }): boolean {
  const why = (change.why ?? "").trim();
  if (!why) return false;
  if (/^unchanged\b/i.test(why) || /^kept\b/i.test(why) || /does not rewrite/i.test(why)) return true;
  return /\bstays\b/i.test(why) && !/\bmoves\b/i.test(why) && !/\breplaces\b/i.test(why);
}

export function adaptMissedSession(
  missed: PlannedSession,
  upcoming: PlannedSession[],
  recoveryLow: boolean,
): Adaptation {
  const nextLower = upcoming.find((session) => session.lowerBody && (session.sport === "strength" || session.sport === "bodybuilding"));
  const factors = [
    `The missed session was ${missed.title} on ${missed.date}.`,
    nextLower
      ? `${nextLower.title} on ${nextLower.date} still needs reasonably fresh legs.`
      : "The next days were checked for sessions that use the same muscles.",
    recoveryLow ? "Recovery is below the recent baseline, so the replacement stays easy." : "Recovery does not force an extra rest day, but the full session is still not dumped onto tomorrow.",
  ];
  if (missed.title !== "Long run" && missed.sport !== "running") {
    return {
      title: "Plan adjustment",
      body: `${missed.title} was missed. Tamreen will not automatically push the full session to the next day. The next key session stays where it is, and this one can be shortened or dropped for the week.`,
      factors,
      changes: [],
    };
  }
  const easyMinutes = clamp(Math.round(missed.durationMin * 0.55), 30, 70);
  const changes: Adaptation["changes"] = [];
  if (nextLower) {
    changes.push({
      date: nextLower.date,
      title: "Easy aerobic run",
      sport: "running",
      durationMin: easyMinutes,
      intensity: "easy",
      why: "A shortened easy run replaces the missed long run. The full distance would compromise the lower-body session, so that strength session moves.",
    });
    const moveTo = upcoming.find((session) => session.date > nextLower.date && !session.quality);
    if (moveTo) {
      changes.push({
        date: moveTo.date,
        title: nextLower.title,
        sport: nextLower.sport,
        durationMin: nextLower.durationMin,
        intensity: "moderate",
        why: "Lower-body strength moves off the makeup run so the two do not stack.",
      });
    }
  }
  return {
    title: "Plan adjustment",
    body: `You missed ${missed.title}. Moving the full session onto the next day would compromise the lower-body work already on the calendar. The recommended change is a shorter easy run, with the heavy lower-body session shifted.`,
    factors,
    changes,
  };
}

export function scoreReadiness(input: ReadinessInput): ReadinessResult {
  if (hasSevereSymptom(input.severeSymptoms)) {
    return {
      blockedForSafety: true,
      trainRecommendation: "seek_care",
      overall: null,
      sleep: null,
      recovery: null,
      recentLoad: null,
      muscleFatigue: null,
      cardioFatigue: null,
      explanation: safetyMessage(),
      factors: input.severeSymptoms.map((symptom) => ({
        label: "Safety flag",
        detail: symptom.replaceAll("_", " "),
      })),
    };
  }
  const sleepQuality = input.sleepQuality == null ? null : (input.sleepQuality / 5) * 100;
  let sleep = sleepQuality;
  if (sleep != null && input.sleepHours != null) {
    if (input.sleepHours < 5) sleep -= 30;
    else if (input.sleepHours < 6) sleep -= 15;
    sleep = clamp(sleep, 0, 100);
  }
  const invert = (value: number | null) => (value == null ? null : ((6 - value) / 5) * 100);
  const soreness = invert(input.soreness);
  const fatigue = invert(input.fatigue);
  const stress = invert(input.stress);
  const motivation = input.motivation == null ? null : (input.motivation / 5) * 100;
  const recoveryParts = [soreness, fatigue, stress, motivation].filter((part): part is number => part != null);
  const recovery = recoveryParts.length ? recoveryParts.reduce((sum, part) => sum + part, 0) / recoveryParts.length : null;
  let recentLoad: number | null = null;
  if (input.chronicLoad > 0) {
    const ratio = input.acuteLoad / input.chronicLoad;
    recentLoad = clamp(Math.round(100 - Math.abs(ratio - 1) * 80), 0, 100);
  }
  const muscleFatigue = clamp(Math.round(100 - input.lowerBodyLoad48h / 2), 20, 100);
  const cardioFatigue = clamp(Math.round(100 - input.hardEnduranceLoad48h / 2), 20, 100);
  const parts = [sleep, recovery, recentLoad, muscleFatigue, cardioFatigue].filter((part): part is number => part != null);
  const overall = parts.length ? Math.round(parts.reduce((sum, part) => sum + part, 0) / parts.length) : null;
  let trainRecommendation: ReadinessResult["trainRecommendation"] = "train_as_planned";
  if (overall == null) trainRecommendation = "train_as_planned";
  else if (overall < 40) trainRecommendation = "rest";
  else if (overall < 60 || muscleFatigue < 50) trainRecommendation = "easy_only";
  else if (overall >= 80) trainRecommendation = "push_ok";
  const factors: Factor[] = [];
  if (sleep != null) factors.push({ label: "Sleep", detail: `${Math.round(sleep)} from quality ${input.sleepQuality ?? "n/a"}/5 and ${input.sleepHours ?? "unlogged"} hours.` });
  if (recovery != null) factors.push({ label: "Recovery feelings", detail: "Soreness, fatigue, stress, and motivation are averaged. 1 is best for soreness, fatigue, and stress." });
  if (recentLoad != null) {
    factors.push({
      label: "Recent load",
      detail: `Acute load ${Math.round(input.acuteLoad)} versus chronic load ${Math.round(input.chronicLoad)}.`,
    });
  }
  factors.push({
    label: "Muscle fatigue",
    detail: `Lower-body load over 48 hours is ${Math.round(input.lowerBodyLoad48h)}. Higher load lowers this component.`,
  });
  factors.push({
    label: "Cardiovascular fatigue",
    detail: `Hard endurance load over 48 hours is ${Math.round(input.hardEnduranceLoad48h)}.`,
  });
  if (input.hrv != null && input.hrvBaseline != null) {
    factors.push({
      label: "HRV",
      detail: `Today ${input.hrv} versus baseline ${input.hrvBaseline}. This is context, not a diagnosis.`,
    });
  }
  let stalenessNote = "";
  if (input.loggedOn) {
    const loggedDate = new Date(`${input.loggedOn}T00:00:00Z`);
    const ageMs = Date.now() - loggedDate.getTime();
    const ageDays = Math.floor(ageMs / 86_400_000);
    if (ageDays >= 2) {
      stalenessNote = ` Check-in is ${ageDays} day${ageDays > 1 ? "s" : ""} old — log a new one for a current score.`;
      factors.push({ label: "Stale input", detail: `Last check-in was on ${input.loggedOn}. Scores from old inputs are shown as a reference only.` });
    }
  }
  return {
    blockedForSafety: false,
    trainRecommendation,
    overall,
    sleep: sleep == null ? null : Math.round(sleep),
    recovery: recovery == null ? null : Math.round(recovery),
    recentLoad,
    muscleFatigue,
    cardioFatigue,
    explanation:
      overall == null
        ? "Readiness needs a check-in before Tamreen will score it."
        : `Readiness is ${overall}. The number is the average of the components that had data. Recommendation: ${trainRecommendation.replaceAll("_", " ")}.${stalenessNote}`,
    factors,
  };
}

export function strengthScore(input: {
  sex: AthleteContext["sex"];
  weightKg: number | null;
  squatKg: number | null;
  benchKg: number | null;
  deadliftKg: number | null;
}): ExplainedScore | null {
  if (!input.weightKg || input.weightKg <= 0) return null;
  const standards = input.sex === "female"
    ? { squat: 1.15, bench: 0.7, deadlift: 1.5 }
    : input.sex === "male"
      ? { squat: 1.5, bench: 1, deadlift: 2 }
      : { squat: 1.3, bench: 0.85, deadlift: 1.75 };
  const lifts = [
    ["Squat", input.squatKg, standards.squat],
    ["Bench", input.benchKg, standards.bench],
    ["Deadlift", input.deadliftKg, standards.deadlift],
  ].filter((item): item is [string, number, number] => typeof item[1] === "number" && item[1] > 0);
  if (!lifts.length) return null;
  const factors = lifts.map(([label, kg, standard]) => {
    const ratio = kg / input.weightKg!;
    const score = clamp(Math.round(40 + 30 * (ratio / standard)), 0, 99);
    return {
      label,
      detail: `${kg} kg is ${ratio.toFixed(2)} times body weight. The reference for a score of 70 is ${standard} times body weight. This lift scores ${score}.`,
      score,
    };
  });
  const score = Math.round(factors.reduce((sum, factor) => sum + factor.score, 0) / factors.length);
  const band = input.sex === "female" ? "the women's reference band" : input.sex === "male" ? "the men's reference band" : "the midpoint of the women's and men's reference bands";
  return {
    dimension: "strength",
    score,
    sampleSize: factors.length,
    explanation: `Strength is ${score}, averaged from ${factors.length} lift${factors.length > 1 ? "s" : ""} using ${band}. Each lift is scored from its multiple of body weight. A score of 70 means the lift matches that reference, not that it is a competitive total.`,
    factors: factors.map(({ label, detail }) => ({ label, detail })),
  };
}

export function runningScore(paceSecPerKm: number | null, targetSecPerKm: number | null): ExplainedScore | null {
  if (!paceSecPerKm || !targetSecPerKm) return null;
  const gap = paceSecPerKm - targetSecPerKm;
  const score = clamp(Math.round(88 - gap * 0.8), 30, 99);
  return {
    dimension: "running",
    score,
    sampleSize: 1,
    explanation: `Running is ${score}. Current pace is ${Math.round(paceSecPerKm)} sec/km and the target used here is ${Math.round(targetSecPerKm)} sec/km. Each second per kilometre off the target moves the score by 0.8 points from 88.`,
    factors: [{ label: "Pace gap", detail: `${gap.toFixed(1)} sec/km versus the target pace.` }],
  };
}

export function cyclingScore(ftpWatts: number | null, weightKg: number | null): ExplainedScore | null {
  if (!ftpWatts) return null;
  if (weightKg && weightKg > 0) {
    const wkg = ftpWatts / weightKg;
    const score = clamp(Math.round(40 + (wkg - 1.5) * 25), 30, 99);
    return {
      dimension: "cycling",
      score,
      sampleSize: 1,
      explanation: `Cycling is ${score} from ${wkg.toFixed(2)} W/kg. The reference line is 2.5 W/kg = 65 and 3.5 W/kg = 90. This is a training reference, not a lab classification.`,
      factors: [{ label: "FTP", detail: `${ftpWatts} W at ${weightKg} kg.` }],
    };
  }
  const score = clamp(Math.round(40 + (ftpWatts - 140) * 0.35), 30, 99);
  return {
    dimension: "cycling",
    score,
    sampleSize: 1,
    explanation: `Cycling is ${score} from an FTP of ${ftpWatts} W. Body weight is missing, so this uses an absolute watt reference instead of W/kg.`,
    factors: [{ label: "FTP", detail: `${ftpWatts} W, body weight not logged.` }],
  };
}

export function swimmingScore(paceSecPer100: number | null): ExplainedScore | null {
  if (!paceSecPer100) return null;
  const score = clamp(Math.round(100 - (paceSecPer100 - 90) * 0.9), 30, 99);
  return {
    dimension: "swimming",
    score,
    sampleSize: 1,
    explanation: `Swimming is ${score} from a ${Math.round(paceSecPer100)} sec/100m pace. 90 sec/100m scores 100 on this scale and each slower second costs 0.9 points.`,
    factors: [{ label: "Pace", detail: `${Math.round(paceSecPer100)} seconds per 100 metres.` }],
  };
}

export function consistencyScore(completed: number, planned: number): ExplainedScore | null {
  if (planned <= 0) return null;
  const score = clamp(Math.round((completed / planned) * 100), 0, 100);
  return {
    dimension: "consistency",
    score,
    sampleSize: planned,
    explanation: `Consistency is ${score}: ${completed} of ${planned} planned sessions in the last 28 days were logged and linked back to the plan. Standalone activities logged outside the plan are counted separately.`,
    factors: [{ label: "Completion", detail: `${completed} plan-linked completions / ${planned} planned sessions in window.` }],
  };
}

export function overallScore(parts: ExplainedScore[], primaryGoal: string): ExplainedScore | null {
  if (parts.length < 2) return null;
  const weights: Record<string, number> = {};
  for (const part of parts) {
    let weight = 1;
    if (primaryGoal.includes("strength") && part.dimension === "strength") weight = 1.6;
    if ((primaryGoal.includes("run") || primaryGoal.includes("marathon") || primaryGoal.includes("5k") || primaryGoal.includes("10k")) && part.dimension === "running") weight = 1.6;
    if (primaryGoal.includes("cycl") && part.dimension === "cycling") weight = 1.6;
    if (primaryGoal.includes("swim") && part.dimension === "swimming") weight = 1.6;
    if (primaryGoal.includes("ironman") || primaryGoal.includes("triathlon")) {
      if (["running", "cycling", "swimming", "consistency"].includes(part.dimension)) weight = 1.3;
    }
    weights[part.dimension] = weight;
  }
  const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
  const score = Math.round(parts.reduce((sum, part) => sum + part.score * weights[part.dimension], 0) / totalWeight);
  return {
    dimension: "overall",
    score,
    sampleSize: parts.length,
    explanation: `The Tamreen performance score is ${score}. It is a weighted average of ${parts.map((part) => part.dimension).join(", ")}. Sports without data are left out. The primary goal "${primaryGoal.replaceAll("_", " ")}" gives extra weight to the matching dimension.`,
    factors: parts.map((part) => ({
      label: part.dimension,
      detail: `${part.score} with weight ${weights[part.dimension]}.`,
    })),
  };
}

export interface CoachContext {
  name: string;
  primaryGoal: string;
  today: PlannedSession | null;
  readiness: ReadinessResult | null;
  conflicts: ConflictFinding[];
  recentMiss: string | null;
  eventName: string | null;
  daysToEvent: number | null;
  consistency: ExplainedScore | null;
  question: string;
}

export interface CoachAnswer {
  title: string;
  answer: string;
  factors: Factor[];
  proposedChanges: Adaptation["changes"];
  requiresAcceptance: boolean;
  safety: boolean;
}

export function answerCoach(ctx: CoachContext): CoachAnswer {
  const question = ctx.question.toLowerCase();
  if (ctx.readiness?.blockedForSafety || /chest pain|faint|severe pain|can't breathe|cannot breathe/.test(question)) {
    return {
      title: "Stop and get care",
      answer: safetyMessage(),
      factors: ctx.readiness?.factors ?? [{ label: "Question", detail: "The question describes a serious symptom." }],
      proposedChanges: [],
      requiresAcceptance: false,
      safety: true,
    };
  }
  if (/should i (run|train|ride|swim)/.test(question)) {
    const recommendation = ctx.readiness?.trainRecommendation ?? "train_as_planned";
    const today = ctx.today
      ? `Today's plan is ${ctx.today.title}, ${ctx.today.durationMin} minutes, ${ctx.today.intensity}. ${ctx.today.why}`
      : "Nothing is scheduled today.";
    const easy = recommendation === "easy_only" || recommendation === "rest";
    return {
      title: easy ? "Change today's intent" : "Train as planned",
      answer: easy
        ? `${today} Readiness says ${recommendation.replaceAll("_", " ")}, so Tamreen would replace a hard session with easy aerobic work. That change is a proposal until you accept it.`
        : `${today} Readiness supports doing it as written.`,
      factors: ctx.readiness?.factors ?? [{ label: "Readiness", detail: "No check-in is logged, so this uses the plan only." }],
      proposedChanges: easy && ctx.today && ctx.today.quality
        ? [{
            date: ctx.today.date,
            title: "Easy replacement",
            sport: ctx.today.sport === "strength" ? "mobility" : ctx.today.sport,
            durationMin: Math.min(40, ctx.today.durationMin),
            intensity: "easy",
            why: "Hard work is deferred because readiness is below the line for quality.",
          }]
        : [],
      requiresAcceptance: true,
      safety: false,
    };
  }
  if (/squat|volume|reduce/.test(question)) {
    return {
      title: "Why the strength work looks like this",
      answer: "Squat volume stays moderate when running or triathlon quality is in the same week. The legs have one recovery budget. Tamreen spends it on the key run or ride first, then uses single-leg and posterior-chain work that supports those sports.",
      factors: [
        { label: "Shared recovery", detail: "Heavy squats and interval running fatigue the same tissues." },
        { label: "Goal", detail: ctx.primaryGoal.replaceAll("_", " ") },
      ],
      proposedChanges: [],
      requiresAcceptance: false,
      safety: false,
    };
  }
  if (/long run|move .*sunday|sunday/.test(question)) {
    return {
      title: "Moving the long run",
      answer: "Tamreen can move the long run only onto an available day that is not already a heavy lower-body day. Accepting a proposal is what changes the calendar. Asking does not.",
      factors: [
        { label: "Rule", detail: "Do not park a full long run on top of lower-body strength." },
        { label: "Event", detail: ctx.eventName ? `${ctx.eventName} in ${ctx.daysToEvent ?? "?"} days.` : "No event date is driving a taper yet." },
      ],
      proposedChanges: [],
      requiresAcceptance: true,
      safety: false,
    };
  }
  if (/not getting faster|faster|progress/.test(question)) {
    return {
      title: "What would make you faster",
      answer: ctx.consistency && ctx.consistency.score < 70
        ? `Consistency is ${ctx.consistency.score}. The first limiter is missed training, not a missing workout type.`
        : "The plan already contains easy volume and one quality run. Getting faster usually means protecting that quality day, keeping the easy days easy, and sleeping enough to absorb it. Adding more intensity on tired legs does the opposite.",
      factors: ctx.consistency ? ctx.consistency.factors : [{ label: "Data", detail: "Not enough completed sessions to score consistency yet." }],
      proposedChanges: [],
      requiresAcceptance: false,
      safety: false,
    };
  }
  if (/eat|nutrition|breakfast|fuel/.test(question)) {
    return {
      title: "Before the long run",
      answer: "For a long run, eat a familiar carbohydrate-based meal 2–3 hours before, and practice the same drink you will use in the event. Tamreen is not a medical nutrition service. If you have a clinical condition, use a qualified professional for the plan.",
      factors: [
        { label: "Session", detail: ctx.today ? ctx.today.title : "No session is pinned to this answer." },
        { label: "Limit", detail: "This is practical sports fueling, not a diet prescription." },
      ],
      proposedChanges: [],
      requiresAcceptance: false,
      safety: false,
    };
  }
  if (/conflict|clash|friday|saturday|sunday|monday|tuesday|wednesday|thursday|\bweek\b|reschedule|schedule/.test(question)) {
    const conflictList = ctx.conflicts.length
      ? ctx.conflicts.map((conflict) => `${conflict.title}: ${conflict.explanation}`).join(" ")
      : "No open scheduling conflicts were found.";
    return {
      title: "Scheduling conflicts",
      answer: ctx.conflicts.length
        ? `There are ${ctx.conflicts.length} open conflict${ctx.conflicts.length > 1 ? "s" : ""} in the schedule. ${conflictList} Accepting a proposal is what changes the calendar. Asking does not move anything.`
        : "No open scheduling conflicts are in the plan right now. If you want to move a specific session, drag it on the plan page or use the date picker, and Tamreen will check for conflicts before saving.",
      factors: [
        { label: "Open conflicts", detail: String(ctx.conflicts.length) },
        { label: "Question", detail: ctx.question },
      ],
      proposedChanges: [],
      requiresAcceptance: false,
      safety: false,
    };
  }
  if (/miss|missed|skip|skipped|short|only (\d+) min|(\d+) minute|no time|limited time|less time/.test(question)) {
    const minutes = question.match(/(\d+)\s*min/)?.[1];
    const timeCap = minutes ? parseInt(minutes, 10) : null;
    const today = ctx.today;
    if (timeCap && today) {
      const feasible = timeCap >= 15;
      return {
        title: "Limited time today",
        answer: feasible
          ? `You have ${timeCap} minutes. Today's planned session is ${today.title} (${today.durationMin} min, ${today.intensity}). A shortened version can be done: keep the warm-up and the main set, cut the cool-down. If the session is quality work, consider whether ${timeCap} minutes is enough to run the intervals safely. This is a proposal until you accept it.`
          : `${timeCap} minutes is below the safe minimum for a productive session. A short walk or mobility work would be a better choice than a compressed high-intensity effort.`,
        factors: [
          { label: "Available time", detail: `${timeCap} minutes` },
          { label: "Planned", detail: today ? `${today.title} (${today.durationMin} min)` : "Nothing scheduled" },
        ],
        proposedChanges: feasible && today && today.durationMin > timeCap
          ? [{
              date: today.date,
              title: `${today.title} (shortened)`,
              sport: today.sport,
              durationMin: timeCap,
              intensity: today.intensity,
              why: `Duration reduced to match your available ${timeCap} minutes. Original plan was ${today.durationMin} minutes.`,
            }]
          : [],
        requiresAcceptance: true,
        safety: false,
      };
    }
    return {
      title: "Missed or shortened session",
      answer: ctx.today
        ? `Today is ${ctx.today.title}. If you missed it or need to shorten it, mark it as skipped or missed on the plan page. Tamreen will propose an adaptation — it stays a proposal until you accept it.`
        : "Mark the missed session on the plan page and Tamreen will propose an adaptation. The proposal shows the change before anything moves.",
      factors: [
        { label: "Session", detail: ctx.today ? ctx.today.title : "Nothing scheduled today" },
        { label: "Action", detail: "Mark missed or skipped on the plan page to trigger an adaptation proposal." },
      ],
      proposedChanges: [],
      requiresAcceptance: false,
      safety: false,
    };
  }
  return {
    title: `Coaching ${ctx.name || "athlete"}`,
    answer: ctx.today
      ? `Today is ${ctx.today.title} (${ctx.today.durationMin} min, ${ctx.today.intensity}). ${ctx.today.why} Your primary goal is ${ctx.primaryGoal.replaceAll("_", " ")}. Ask about a conflict, a missed session, available time, or a specific day and Tamreen will address it directly.`
      : `Nothing is scheduled today. The primary goal is ${ctx.primaryGoal.replaceAll("_", " ")}. Ask about a conflict, a missed session, available time, or a specific day and Tamreen will address it directly. Note: this is a rule-based response — no AI model is queried when the question does not match a known intent.`,
    factors: [
      { label: "Goal", detail: ctx.primaryGoal.replaceAll("_", " ") },
      { label: "Conflicts open", detail: String(ctx.conflicts.length) },
      { label: "Response type", detail: "Rule-based fallback. Intent was not matched to a specific handler." },
    ],
    proposedChanges: [],
    requiresAcceptance: false,
    safety: false,
  };
}

export function analyzeRun(input: {
  distanceM: number;
  durationSeconds: number;
  splitsSecPerKm: number[];
  hrStart: number | null;
  hrEnd: number | null;
}): { paceSecPerKm: number; consistency: number | null; aerobicEfficiency: number | null; insight: string } {
  const paceSecPerKm = input.distanceM > 0 ? input.durationSeconds / (input.distanceM / 1000) : 0;
  let consistency: number | null = null;
  if (input.splitsSecPerKm.length >= 3) {
    const mean = input.splitsSecPerKm.reduce((sum, split) => sum + split, 0) / input.splitsSecPerKm.length;
    const variance = input.splitsSecPerKm.reduce((sum, split) => sum + (split - mean) ** 2, 0) / input.splitsSecPerKm.length;
    const cv = mean > 0 ? Math.sqrt(variance) / mean : 0;
    consistency = clamp(Math.round(100 - cv * 400), 0, 100);
  }
  let aerobicEfficiency: number | null = null;
  if (input.hrStart && input.hrEnd && input.hrStart > 0) {
    const drift = (input.hrEnd - input.hrStart) / input.hrStart;
    aerobicEfficiency = clamp(Math.round(100 - drift * 250), 0, 100);
  }
  const insight = [
    consistency == null ? "Splits were not logged, so pace consistency is not scored." : `Pace consistency is ${consistency}, from the variation between the splits you entered.`,
    aerobicEfficiency == null
      ? "Heart rate was not logged at the start and end, so aerobic efficiency is not scored."
      : `Aerobic efficiency is ${aerobicEfficiency}, from heart-rate drift between the start and the end. This is a simple drift ratio, not a lab measurement.`,
  ].join(" ");
  return { paceSecPerKm, consistency, aerobicEfficiency, insight };
}

export function isPersonalRecord(best: number | null, next: number, higherIsBetter: boolean): boolean {
  if (best == null) return true;
  return higherIsBetter ? next > best : next < best;
}
