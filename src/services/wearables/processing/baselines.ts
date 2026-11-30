/**
 * Personalized physiological baselines. Early estimates are marked insufficient/low
 * confidence — never treated as established physiology.
 */

export type BaselineConfidence = "insufficient" | "low" | "medium" | "high";

export interface BaselineObservation {
  day: string;
  value: number;
}

export interface BaselineResult {
  metricSlug: string;
  windowDays: 7 | 14 | 28 | 90;
  mean: number | null;
  median: number | null;
  stddev: number | null;
  min: number | null;
  max: number | null;
  sampleCount: number;
  confidence: BaselineConfidence;
  asOfDay: string;
}

function sorted(values: number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const s = sorted(values);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function meanOf(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function stddevOf(values: number[], mean: number | null): number | null {
  if (mean == null || values.length < 2) return null;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/** Remove extreme outliers using a simple IQR fence when enough samples exist. */
export function rejectOutliers(values: number[]): number[] {
  if (values.length < 6) return values;
  const s = sorted(values);
  const q1 = s[Math.floor((s.length - 1) * 0.25)];
  const q3 = s[Math.floor((s.length - 1) * 0.75)];
  const iqr = q3 - q1;
  if (iqr <= 0) return values;
  const low = q1 - 1.5 * iqr;
  const high = q3 + 1.5 * iqr;
  return values.filter((v) => v >= low && v <= high);
}

export function confidenceFor(sampleCount: number, windowDays: number): BaselineConfidence {
  if (sampleCount < Math.min(3, Math.ceil(windowDays * 0.3))) return "insufficient";
  if (sampleCount < Math.ceil(windowDays * 0.5)) return "low";
  if (sampleCount < Math.ceil(windowDays * 0.75)) return "medium";
  return "high";
}

export function computeBaseline(
  metricSlug: string,
  observations: BaselineObservation[],
  windowDays: 7 | 14 | 28 | 90,
  asOfDay: string,
): BaselineResult {
  const end = Date.parse(`${asOfDay}T12:00:00Z`);
  const start = end - (windowDays - 1) * 86_400_000;
  const inWindow = observations.filter((obs) => {
    const t = Date.parse(`${obs.day}T12:00:00Z`);
    return Number.isFinite(t) && t >= start && t <= end && Number.isFinite(obs.value);
  });
  const cleaned = rejectOutliers(inWindow.map((obs) => obs.value));
  const mean = meanOf(cleaned);
  const median = medianOf(cleaned);
  const stddev = stddevOf(cleaned, mean);
  return {
    metricSlug,
    windowDays,
    mean: mean == null ? null : Math.round(mean * 100) / 100,
    median: median == null ? null : Math.round(median * 100) / 100,
    stddev: stddev == null ? null : Math.round(stddev * 100) / 100,
    min: cleaned.length ? Math.min(...cleaned) : null,
    max: cleaned.length ? Math.max(...cleaned) : null,
    sampleCount: cleaned.length,
    confidence: confidenceFor(cleaned.length, windowDays),
    asOfDay,
  };
}

export function relativeToBaseline(
  value: number | null,
  baseline: BaselineResult | null,
): { delta: number | null; pct: number | null; direction: "above" | "below" | "near" | "unknown" } {
  if (value == null || !baseline || baseline.mean == null || baseline.confidence === "insufficient") {
    return { delta: null, pct: null, direction: "unknown" };
  }
  const delta = value - baseline.mean;
  const pct = baseline.mean === 0 ? null : (delta / baseline.mean) * 100;
  const band = baseline.stddev != null && baseline.stddev > 0 ? baseline.stddev : Math.abs(baseline.mean) * 0.05;
  if (Math.abs(delta) <= band) return { delta, pct, direction: "near" };
  return { delta, pct, direction: delta > 0 ? "above" : "below" };
}
