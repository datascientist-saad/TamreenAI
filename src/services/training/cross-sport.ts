/**
 * Cross-sport muscular and systemic conflict detection.
 * Extends name/sport heuristics with muscle-group and stimulus overlap.
 */

import {
  classifyActivity,
  classifyExercise,
  levelRank,
  muscleOverlap,
  type MuscleGroup,
} from "./classification";
import type { ConflictFinding, Intensity, PlannedSession } from "./engine";

export type SessionDemand = {
  sport: string;
  title: string;
  intensity: Intensity | string;
  date: string;
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  mechanical: number;
  impact: number;
  eccentric: number;
  cardio: number;
  systemic: number;
  isRecovery: boolean;
  isQuality: boolean;
  confidence: number;
};

function demandFromSession(session: PlannedSession): SessionDemand {
  const activity = classifyActivity(session.sport, session.title, session.intensity);
  const fromExercises = (session.exercises ?? []).map((ex) => classifyExercise(ex.slug || ex.name));
  const primary = new Set<MuscleGroup>(activity.primaryMuscles);
  const secondary = new Set<MuscleGroup>(activity.secondaryMuscles);
  for (const ex of fromExercises) {
    for (const m of ex.primaryMuscles) primary.add(m);
    for (const m of ex.secondaryMuscles) secondary.add(m);
  }
  const intensityBoost = ["tempo", "threshold", "vo2", "race", "max"].includes(session.intensity) ? 1 : 0;
  const isRecovery =
    session.sport === "mobility" ||
    session.sport === "recovery" ||
    session.intensity === "recovery" ||
    /mobility|recovery|stretch/i.test(session.title);
  return {
    sport: session.sport,
    title: session.title,
    intensity: session.intensity,
    date: session.date,
    primaryMuscles: [...primary],
    secondaryMuscles: [...secondary].filter((m) => !primary.has(m)),
    mechanical: levelRank(activity.mechanicalStress) + intensityBoost,
    impact: levelRank(activity.impactLevel),
    eccentric: levelRank(activity.eccentricLoading) + intensityBoost,
    cardio: levelRank(activity.cardioDemand) + intensityBoost,
    systemic: levelRank(activity.systemicFatigue) + intensityBoost,
    isRecovery,
    isQuality: Boolean(session.quality) || intensityBoost > 0,
    confidence: Math.min(
      activity.confidence,
      fromExercises.length ? fromExercises.reduce((s, e) => s + e.confidence, 0) / fromExercises.length : activity.confidence,
    ),
  };
}

function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`);
  return Math.round(ms / 86_400_000);
}

function compatibleLowIntensity(later: SessionDemand): boolean {
  return later.isRecovery || (!later.isQuality && later.systemic <= 2 && later.mechanical <= 2);
}

/**
 * Detect muscular / mechanical / systemic conflicts across sports and methodologies.
 * Strength and bodybuilding share the same muscle recovery system.
 */
export function findCrossSportConflicts(sessions: PlannedSession[]): ConflictFinding[] {
  const findings: ConflictFinding[] = [];
  const demands = sessions.map(demandFromSession);

  for (let i = 0; i < sessions.length; i += 1) {
    for (let j = i + 1; j < sessions.length; j += 1) {
      const a = sessions[i];
      const b = sessions[j];
      const gap = Math.abs(daysBetween(a.date, b.date));
      if (gap > 2) continue;
      if (a.sport === "brick" || b.sport === "brick") continue;

      const earlierIdx = a.date <= b.date ? i : j;
      const laterIdx = a.date <= b.date ? j : i;
      const earlier = demands[earlierIdx];
      const later = demands[laterIdx];

      if (earlier.isRecovery || compatibleLowIntensity(later) && gap >= 1 && earlier.systemic <= 2) {
        continue;
      }

      const overlap = muscleOverlap(earlier, later);
      const heavyEarlier = earlier.mechanical >= 3 || earlier.systemic >= 3 || earlier.isQuality;
      const heavyLater = later.mechanical >= 3 || later.systemic >= 3 || later.isQuality;

      // Primary muscular overlap between demanding sessions.
      if (overlap.primary.length >= 2 && heavyEarlier && heavyLater && gap <= 1) {
        findings.push({
          severity: gap === 0 ? "high" : "warning",
          title: "Excessive muscular overlap",
          explanation: `${earlier.title} and ${later.title} both heavily load ${overlap.primary.join(", ")}. Strength and bodybuilding share the same recovery system.`,
          factors: [
            `${earlier.title} on ${earlier.date}`,
            `${later.title} on ${later.date}`,
            `Primary overlap: ${overlap.primary.join(", ")}`,
            `Gap: ${gap} day${gap === 1 ? "" : "s"}`,
          ],
          sessionA: earlierIdx,
          sessionB: laterIdx,
        });
        continue;
      }

      // Secondary muscle chain (e.g. chest → triceps, back → deadlift grip).
      if (overlap.score >= 3 && heavyEarlier && heavyLater && gap <= 1) {
        findings.push({
          severity: "warning",
          title: "Secondary muscle overlap",
          explanation: `Recent work from ${earlier.title} overlaps supporting muscles needed for ${later.title}.`,
          factors: [
            `Overlap score ${overlap.score}`,
            overlap.primary.length ? `Primary: ${overlap.primary.join(", ")}` : "No primary clash",
            overlap.secondary.length ? `Secondary: ${overlap.secondary.join(", ")}` : "Secondary involvement",
          ],
          sessionA: earlierIdx,
          sessionB: laterIdx,
        });
      }

      // Impact / eccentric stacking (long run → heavy legs).
      if (earlier.impact >= 3 && later.mechanical >= 3 && later.primaryMuscles.some((m) => ["quadriceps", "hamstrings", "glutes", "calves"].includes(m)) && gap <= 1) {
        findings.push({
          severity: gap === 0 ? "high" : "warning",
          title: "Mechanical stress stacking",
          explanation: "High-impact endurance followed closely by heavy lower-body loading increases musculoskeletal stress.",
          factors: [`${earlier.title} impact`, `${later.title} mechanical load`, `Gap ${gap} day(s)`],
          sessionA: earlierIdx,
          sessionB: laterIdx,
        });
      }

      // Shoulder fatigue before intense swimming.
      if (
        earlier.primaryMuscles.some((m) => m.includes("deltoid") || m === "chest" || m === "upper_back" || m === "lats") &&
        earlier.mechanical >= 2 &&
        !earlier.isRecovery &&
        later.sport === "swimming" &&
        later.isQuality &&
        gap <= 1
      ) {
        findings.push({
          severity: "warning",
          title: "Shoulder fatigue before swimming",
          explanation: "Heavy upper-body or shoulder work before intense swimming can reduce stroke quality and raise injury risk.",
          factors: [`${earlier.title}`, `${later.title}`, `Gap ${gap} day(s)`],
          sessionA: earlierIdx,
          sessionB: laterIdx,
        });
      }

      // Cycling intervals → running intervals.
      if (
        earlier.sport === "cycling" &&
        earlier.isQuality &&
        later.sport === "running" &&
        later.isQuality &&
        gap <= 1
      ) {
        findings.push({
          severity: gap === 0 ? "high" : "warning",
          title: "Lower-body quality sessions too close",
          explanation: "Hard cycling and hard running both tax the same lower-body and systemic recovery budget.",
          factors: [`${earlier.title}`, `${later.title}`, `Gap ${gap} day(s)`],
          sessionA: earlierIdx,
          sessionB: laterIdx,
        });
      }

      // Full-body systemic overload.
      if (earlier.systemic >= 4 && later.systemic >= 4 && gap <= 1) {
        findings.push({
          severity: "warning",
          title: "Systemic overload risk",
          explanation: "Two high systemic-fatigue sessions are scheduled too closely.",
          factors: [`${earlier.title}`, `${later.title}`],
          sessionA: earlierIdx,
          sessionB: laterIdx,
        });
      }
    }
  }

  return dedupeFindings(findings);
}

function dedupeFindings(findings: ConflictFinding[]): ConflictFinding[] {
  const seen = new Set<string>();
  const out: ConflictFinding[] = [];
  for (const finding of findings) {
    const key = `${finding.sessionA}:${finding.sessionB}:${finding.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(finding);
  }
  return out;
}

export function mergeConflictFindings(base: ConflictFinding[], extra: ConflictFinding[]): ConflictFinding[] {
  return dedupeFindings([...base, ...extra]);
}
