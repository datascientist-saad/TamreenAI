import type { MetricSource } from "./types";

/**
 * Metric-specific source selection.
 * Subjective experiences stay manual-authoritative.
 * Objective activity measurements prefer reliable recorded activity data.
 */
const SUBJECTIVE = new Set([
  "fatigue",
  "muscle_soreness",
  "energy",
  "stress",
  "readiness",
  "sleep_quality",
  "mood",
]);

export interface MeasurementCandidate {
  source: MetricSource | string;
  measuredAt: string;
  value: number | null;
  valueText?: string | null;
}

export function sourceRank(metricSlug: string, source: string): number {
  if (SUBJECTIVE.has(metricSlug)) {
    if (source === "manual") return 100;
    if (source === "tamreen") return 40;
    return 10;
  }
  // Objective metrics
  if (source === "garmin") return 90;
  if (source === "whoop") return 85;
  if (source === "strava") return 80;
  if (source === "device") return 75;
  if (source === "lab") return 95;
  if (source === "manual") return 70;
  if (source === "tamreen") return 60;
  if (source === "estimate") return 40;
  return 20;
}

/** Pick the preferred measurement without blindly overwriting newer values. */
export function pickPreferredMeasurement(
  metricSlug: string,
  candidates: MeasurementCandidate[],
  asOf: Date = new Date(),
): MeasurementCandidate | null {
  if (!candidates.length) return null;
  const scored = candidates
    .map((candidate) => {
      const ageMs = asOf.getTime() - Date.parse(candidate.measuredAt);
      const freshness = Number.isFinite(ageMs) ? Math.max(0, 50 - ageMs / 86_400_000) : 0;
      return {
        candidate,
        score: sourceRank(metricSlug, candidate.source) + freshness,
        at: Date.parse(candidate.measuredAt),
      };
    })
    .sort((a, b) => b.score - a.score || b.at - a.at);
  return scored[0]?.candidate ?? null;
}

export function shouldOverwrite(input: {
  metricSlug: string;
  existing: MeasurementCandidate;
  incoming: MeasurementCandidate;
}): boolean {
  // Never let older sync data overwrite a newer measurement.
  if (Date.parse(input.incoming.measuredAt) < Date.parse(input.existing.measuredAt)) {
    return false;
  }
  if (SUBJECTIVE.has(input.metricSlug) && input.existing.source === "manual" && input.incoming.source !== "manual") {
    return false;
  }
  return sourceRank(input.metricSlug, input.incoming.source) >= sourceRank(input.metricSlug, input.existing.source);
}
