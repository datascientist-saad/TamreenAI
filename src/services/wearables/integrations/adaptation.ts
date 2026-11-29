/**
 * Garmin-aware plan adaptation proposals.
 * Substantial changes require review unless the athlete enables auto-accept.
 */

import { crossSportInterference } from "../processing/training-load";
import type { WearableReadinessResult } from "../processing/readiness";

export interface AdaptationContext {
  readiness: WearableReadinessResult | null;
  todaySportBreakdown: Record<string, number>;
  upcoming: Array<{
    id: string;
    title: string;
    sport: string;
    scheduledDate: string;
    durationMin: number | null;
    intensity: string | null;
  }>;
  unplannedActivityToday: boolean;
  missedYesterday: boolean;
  autoAcceptRoutine: boolean;
  lastAdaptationAt?: string | null;
  cooldownHours?: number;
}

export interface AdaptationProposal {
  kind: "reduce_intensity" | "reduce_volume" | "swap_recovery" | "keep" | "reschedule_missed" | "account_for_extra";
  workoutId: string | null;
  title: string;
  reason: string;
  triggeringMetrics: Array<{ metric: string; detail: string }>;
  confidence: "low" | "medium" | "high";
  expectedEffect: string;
  requiresReview: boolean;
  original: Record<string, unknown> | null;
  proposed: Record<string, unknown> | null;
}

function withinCooldown(lastAdaptationAt: string | null | undefined, hours: number): boolean {
  if (!lastAdaptationAt) return false;
  const elapsed = Date.now() - Date.parse(lastAdaptationAt);
  return Number.isFinite(elapsed) && elapsed < hours * 3600_000;
}

export function proposeDailyAdaptations(ctx: AdaptationContext): AdaptationProposal[] {
  const proposals: AdaptationProposal[] = [];
  const cooldown = ctx.cooldownHours ?? 18;
  if (withinCooldown(ctx.lastAdaptationAt, cooldown)) {
    return [{
      kind: "keep",
      workoutId: null,
      title: "Adaptation cooldown",
      reason: "A recent adaptation already ran. Skipping minor re-evaluation to avoid thrash.",
      triggeringMetrics: [],
      confidence: "high",
      expectedEffect: "Plan stability",
      requiresReview: false,
      original: null,
      proposed: null,
    }];
  }

  const next = ctx.upcoming[0] ?? null;
  const interference = crossSportInterference(ctx.todaySportBreakdown);
  const readiness = ctx.readiness;

  if (!next) {
    return proposals;
  }

  if (readiness && readiness.score != null && readiness.trainRecommendation === "rest") {
    proposals.push({
      kind: "swap_recovery",
      workoutId: next.id,
      title: `Replace with recovery: ${next.title}`,
      reason: readiness.explanation,
      triggeringMetrics: readiness.negativeFactors.map((f) => ({ metric: f.label, detail: f.detail })),
      confidence: readiness.confidence === "insufficient" ? "low" : readiness.confidence,
      expectedEffect: "Protect recovery when multiple indicators are poor.",
      requiresReview: !ctx.autoAcceptRoutine,
      original: { ...next },
      proposed: {
        ...next,
        title: "Recovery / mobility",
        sport: "recovery",
        intensity: "recovery",
        durationMin: Math.min(next.durationMin ?? 40, 40),
        objective: "Restore rather than load",
      },
    });
    return proposals;
  }

  if (readiness && readiness.score != null && readiness.trainRecommendation === "easy_only") {
    if (next.intensity && /tempo|threshold|vo2|max|race/i.test(next.intensity)) {
      proposals.push({
        kind: "reduce_intensity",
        workoutId: next.id,
        title: `Ease intensity: ${next.title}`,
        reason: readiness.explanation,
        triggeringMetrics: readiness.negativeFactors.map((f) => ({ metric: f.label, detail: f.detail })),
        confidence: readiness.confidence === "high" ? "high" : "medium",
        expectedEffect: "Keep the stimulus without compounding fatigue.",
        requiresReview: !ctx.autoAcceptRoutine,
        original: { ...next },
        proposed: {
          ...next,
          intensity: "easy",
          title: next.title.replace(/interval|tempo|threshold|vo2/ig, "easy").slice(0, 80),
          objective: "Aerobic maintenance",
        },
      });
    } else if ((next.durationMin ?? 0) > 60) {
      proposals.push({
        kind: "reduce_volume",
        workoutId: next.id,
        title: `Shorten session: ${next.title}`,
        reason: readiness.explanation,
        triggeringMetrics: readiness.negativeFactors.map((f) => ({ metric: f.label, detail: f.detail })),
        confidence: "medium",
        expectedEffect: "Lower volume while preserving the session.",
        requiresReview: !ctx.autoAcceptRoutine,
        original: { ...next },
        proposed: {
          ...next,
          durationMin: Math.round((next.durationMin ?? 60) * 0.7),
        },
      });
    }
  }

  if (ctx.unplannedActivityToday && next) {
    proposals.push({
      kind: "account_for_extra",
      workoutId: next.id,
      title: `Adjust after unplanned activity: ${next.title}`,
      reason: "An unplanned Garmin activity was imported. Upcoming load should be re-checked.",
      triggeringMetrics: [{ metric: "external_activity", detail: "Unplanned session imported today" }],
      confidence: "medium",
      expectedEffect: "Avoid stacking hard sessions after unexpected load.",
      requiresReview: true,
      original: { ...next },
      proposed: {
        ...next,
        intensity: next.intensity === "easy" || next.intensity === "recovery" ? next.intensity : "easy",
        objective: "Adjusted after extra activity",
      },
    });
  }

  if (ctx.missedYesterday && next) {
    proposals.push({
      kind: "reschedule_missed",
      workoutId: next.id,
      title: "Missed session policy",
      reason: "A session was missed. Do not stack two demanding days automatically.",
      triggeringMetrics: [{ metric: "missed_workout", detail: "Yesterday's workout incomplete" }],
      confidence: "medium",
      expectedEffect: "Preserve event priorities and recovery spacing.",
      requiresReview: true,
      original: { ...next },
      proposed: null,
    });
  }

  for (const note of interference) {
    if (next && /running|cycling|strength/i.test(next.sport)) {
      proposals.push({
        kind: "reduce_intensity",
        workoutId: next.id,
        title: `Cross-sport caution: ${next.title}`,
        reason: note,
        triggeringMetrics: Object.entries(ctx.todaySportBreakdown).map(([sport, load]) => ({
          metric: `${sport}_load`,
          detail: String(load),
        })),
        confidence: "medium",
        expectedEffect: "Account for fatigue transfer across sports.",
        requiresReview: true,
        original: { ...next },
        proposed: {
          ...next,
          intensity: "easy",
        },
      });
      break;
    }
  }

  // Strong readiness: keep plan — do not auto-escalate daily.
  if (
    readiness
    && readiness.trainRecommendation === "push_ok"
    && !proposals.length
  ) {
    proposals.push({
      kind: "keep",
      workoutId: next.id,
      title: "Keep planned workout",
      reason: "Readiness is strong, but Tamreen does not automatically increase intensity every day.",
      triggeringMetrics: readiness.positiveFactors.map((f) => ({ metric: f.label, detail: f.detail })),
      confidence: readiness.confidence === "insufficient" ? "low" : readiness.confidence,
      expectedEffect: "Maintain planned progression.",
      requiresReview: false,
      original: { ...next },
      proposed: { ...next },
    });
  }

  return proposals;
}
