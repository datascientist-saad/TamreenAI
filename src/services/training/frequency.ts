/**
 * Sport-specific training frequency preferences and conflict validation.
 * Gym attendance is distinct from resistance training stimulus.
 */

import { expandTrainingSports } from "./priorities";

export type FrequencyMode = "fixed" | "flexible" | "adaptive";
export type FrequencyChoice = 1 | 2 | 3 | 4 | 5 | 6 | 7 | "ai";

export interface SportFrequencyPreference {
  sport: string;
  /** Null / undefined = Let Tamreen AI decide. */
  sessionsPerWeek: number | null;
  mode: FrequencyMode;
  preferredDays?: number[] | null;
  strictAvailability?: boolean;
  experience?: "beginner" | "intermediate" | "advanced" | "elite";
  gymObjective?: string | null;
}

export interface FrequencyPlanInput {
  sports: string[];
  preferences: SportFrequencyPreference[];
  availableDays: number[];
  multipleSessionsPerDay: boolean;
  /** Shared gym visits when strength and/or bodybuilding are selected. */
  gymAttendancePerWeek?: number | null;
  maxSessionsPerDay?: number;
}

export interface FrequencyConflict {
  code: string;
  severity: "info" | "warning" | "blocking";
  title: string;
  explanation: string;
  suggestions: string[];
}

export interface ResolvedSportQuota {
  sport: string;
  targetSessions: number | null;
  mode: FrequencyMode;
  preferredDays: number[] | null;
  strictAvailability: boolean;
  /** When true, this sport shares the gym attendance budget. */
  sharesGymAttendance: boolean;
}

export const FREQUENCY_OPTIONS: Array<{ value: FrequencyChoice; label: string }> = [
  { value: 1, label: "1 session per week" },
  { value: 2, label: "2 sessions per week" },
  { value: 3, label: "3 sessions per week" },
  { value: 4, label: "4 sessions per week" },
  { value: 5, label: "5 sessions per week" },
  { value: 6, label: "6 sessions per week" },
  { value: 7, label: "Every day" },
  { value: "ai", label: "Let Tamreen AI decide" },
];

const GYM_SPORTS = new Set(["strength", "bodybuilding"]);

export function parseFrequencyChoice(raw: string | number | null | undefined): number | null {
  if (raw == null || raw === "" || raw === "ai") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 7) return null;
  return Math.round(n);
}

export function frequencyLabel(sessions: number | null): string {
  if (sessions == null) return "Let Tamreen AI decide";
  if (sessions === 7) return "Every day";
  if (sessions === 1) return "1 session per week";
  return `${sessions} sessions per week`;
}

/**
 * Collapse strength + bodybuilding into a shared gym attendance quota for capacity checks,
 * while still allowing separate stimulus objectives.
 */
export function resolveSportQuotas(input: FrequencyPlanInput): ResolvedSportQuota[] {
  const expanded = expandTrainingSports(input.sports);
  const bySport = new Map(input.preferences.map((row) => [row.sport, row]));
  const hasGymPair = expanded.includes("strength") && expanded.includes("bodybuilding");
  const gymAttendance = input.gymAttendancePerWeek ?? null;

  return expanded.map((sport) => {
    const pref = bySport.get(sport);
    const sharesGym = GYM_SPORTS.has(sport);
    let target = pref?.sessionsPerWeek ?? null;
    if (sharesGym && hasGymPair && gymAttendance != null) {
      // Shared attendance: distribute stimulus sessions across strength + bodybuilding.
      // Strength gets ceil(half), bodybuilding gets the remainder when both request gym days.
      const half = Math.ceil(gymAttendance / 2);
      target = sport === "strength" ? half : Math.max(0, gymAttendance - half);
    } else if (sharesGym && !hasGymPair && gymAttendance != null && target == null) {
      target = gymAttendance;
    }
    return {
      sport,
      targetSessions: target,
      mode: pref?.mode ?? "flexible",
      preferredDays: pref?.preferredDays ?? null,
      strictAvailability: Boolean(pref?.strictAvailability),
      sharesGymAttendance: sharesGym,
    };
  });
}

export function validateFrequencyPlan(input: FrequencyPlanInput): FrequencyConflict[] {
  const conflicts: FrequencyConflict[] = [];
  const available = input.availableDays.length;
  const maxPerDay = Math.min(2, Math.max(1, input.maxSessionsPerDay ?? (input.multipleSessionsPerDay ? 2 : 1)));
  const capacity = available * maxPerDay;
  const quotas = resolveSportQuotas(input);

  const explicit = quotas.filter((q) => q.targetSessions != null);
  const requested = explicit.reduce((sum, q) => sum + (q.targetSessions ?? 0), 0);

  // Shared gym attendance should not double-count strength + bodybuilding.
  const gymSports = quotas.filter((q) => q.sharesGymAttendance && q.targetSessions != null);
  let adjustedRequested = requested;
  if (gymSports.length === 2 && input.gymAttendancePerWeek != null) {
    const gymSum = gymSports.reduce((sum, q) => sum + (q.targetSessions ?? 0), 0);
    adjustedRequested = requested - gymSum + input.gymAttendancePerWeek;
  }

  if (adjustedRequested > capacity) {
    conflicts.push({
      code: "frequency_exceeds_availability",
      severity: "blocking",
      title: "Requested training does not fit your available days",
      explanation: `You asked for about ${adjustedRequested} sessions per week, but only ${capacity} session slots fit across ${available} available day${available === 1 ? "" : "s"}${maxPerDay > 1 ? " with up to two sessions a day" : ""}.`,
      suggestions: [
        "Add more available training days",
        input.multipleSessionsPerDay ? "Lower one or more sport frequencies" : "Allow two sessions on some days, or lower frequencies",
        "Switch some sports to “Let Tamreen AI decide”",
      ],
    });
  }

  if (!input.multipleSessionsPerDay && adjustedRequested > available) {
    conflicts.push({
      code: "needs_multiple_sessions",
      severity: "blocking",
      title: "Multiple sessions per day are required for this frequency",
      explanation: `You requested ${adjustedRequested} weekly sessions on ${available} days without allowing more than one workout per day.`,
      suggestions: [
        "Allow up to two workouts on some days",
        "Reduce weekly session targets",
        "Add more available days",
      ],
    });
  }

  for (const quota of quotas) {
    if (quota.targetSessions == null) continue;
    if (quota.strictAvailability && quota.preferredDays && quota.preferredDays.length > 0) {
      const dayCap = quota.preferredDays.length * maxPerDay;
      if (quota.targetSessions > dayCap) {
        conflicts.push({
          code: `strict_days_${quota.sport}`,
          severity: "blocking",
          title: `Strict ${quota.sport} days cannot hold the requested frequency`,
          explanation: `${quota.sport} is limited to ${quota.preferredDays.length} preferred day${quota.preferredDays.length === 1 ? "" : "s"}, which can hold at most ${dayCap} session${dayCap === 1 ? "" : "s"}, but ${quota.targetSessions} were requested.`,
          suggestions: [
            "Add preferred days for this sport",
            "Lower the frequency",
            "Turn off strict availability for this sport",
          ],
        });
      }
    }
    if (quota.mode === "fixed" && quota.targetSessions >= 6 && GYM_SPORTS.has(quota.sport)) {
      conflicts.push({
        code: "high_gym_fixed",
        severity: "info",
        title: "High gym frequency uses mixed stimuli",
        explanation: "Daily or near-daily gym attendance will include strength, hypertrophy, mobility, and recovery stimuli — not seven maximal resistance sessions.",
        suggestions: ["Keep frequency flexible if you want Tamreen to protect recovery automatically"],
      });
    }
  }

  const hasTri = input.sports.includes("triathlon");
  if (hasTri) {
    const endurance = quotas.filter((q) => ["running", "cycling", "swimming"].includes(q.sport));
    const enduranceTotal = endurance.reduce((sum, q) => sum + (q.targetSessions ?? 0), 0);
    if (enduranceTotal > capacity) {
      conflicts.push({
        code: "triathlon_frequency_overflow",
        severity: "warning",
        title: "Triathlon discipline frequencies exceed weekly capacity",
        explanation: "Swim, bike, and run frequencies are coordinated as one triathlon load. Together they currently ask for more sessions than your week can hold.",
        suggestions: ["Lower one discipline frequency", "Allow doubles", "Let Tamreen decide one or more disciplines"],
      });
    }
  }

  return conflicts;
}

/**
 * Pick how many templates of a sport to keep this week given quotas and capacity.
 * Adaptive / missing prefs return null so the legacy planner keeps its existing behaviour.
 */
export function targetCountForSport(
  quotas: ResolvedSportQuota[],
  sport: string,
  weekIndex: number,
): number | null {
  const quota = quotas.find((row) => row.sport === sport);
  if (!quota || quota.targetSessions == null || quota.mode === "adaptive") return null;
  // Mild week-to-week variation for flexible targets (±1 every other week when target >= 3).
  if (quota.mode === "flexible" && quota.targetSessions >= 3 && weekIndex % 4 === 3) {
    return Math.max(1, quota.targetSessions - 1);
  }
  return quota.targetSessions;
}

/**
 * When gym attendance is high, classify which stimulus a gym session should use
 * so we do not schedule seven heavy resistance days.
 */
export function gymStimulusForSlot(slotIndex: number, attendance: number): "strength" | "hypertrophy" | "power" | "mobility" | "recovery" | "stability" {
  if (attendance <= 3) {
    return slotIndex % 2 === 0 ? "strength" : "hypertrophy";
  }
  const cycle: Array<"strength" | "hypertrophy" | "stability" | "power" | "mobility" | "recovery"> = [
    "strength",
    "hypertrophy",
    "stability",
    "power",
    "mobility",
    "hypertrophy",
    "recovery",
  ];
  return cycle[slotIndex % cycle.length] ?? "strength";
}

export function defaultFrequencyForSport(sport: string, experience: string): number | null {
  // Returning null = adaptive (legacy behaviour) unless the athlete sets a preference.
  void sport;
  void experience;
  return null;
}
