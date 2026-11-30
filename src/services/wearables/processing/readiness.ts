/**
 * Tamreen Readiness Score — deterministic, documented rules.
 * Distinguishes Garmin-provided metrics from Tamreen-calculated scores.
 * Does not invent proprietary Garmin Training Readiness.
 */

import type { BaselineResult } from "./baselines";
import { relativeToBaseline } from "./baselines";

export type ReadinessCategory = "rest" | "pay_attention" | "ready" | "prime" | "unavailable";
export type ReadinessConfidence = "insufficient" | "low" | "medium" | "high";

export interface WearableReadinessInput {
  /** Subjective 1–5 from check-in */
  sleepHours: number | null;
  sleepQuality: number | null;
  sleepScore: number | null;
  soreness: number | null;
  fatigue: number | null;
  stressSubjective: number | null;
  motivation: number | null;
  hrv: number | null;
  hrvBaseline: BaselineResult | null;
  restingHr: number | null;
  restingHrBaseline: BaselineResult | null;
  bodyBattery: number | null;
  stressWearable: number | null;
  acuteLoad: number;
  chronicLoad: number;
  lowerBodyLoad48h: number;
  hardEnduranceLoad48h: number;
  illnessOrInjury: boolean;
  severeSymptoms: string[];
  /** Garmin Training Readiness if present — shown separately, lightly contextual */
  garminTrainingReadiness: number | null;
  loggedOn?: string | null;
}

export interface WearableReadinessResult {
  score: number | null;
  category: ReadinessCategory;
  confidence: ReadinessConfidence;
  trainRecommendation: "seek_care" | "rest" | "easy_only" | "train_as_planned" | "push_ok";
  positiveFactors: Array<{ label: string; detail: string; source: string }>;
  negativeFactors: Array<{ label: string; detail: string; source: string }>;
  contributingMetrics: Array<{ metric: string; weight: number; source: string }>;
  explanation: string;
  calculationVersion: "tamreen_v1";
  /** Never claim this is Garmin Training Readiness */
  displayName: "Tamreen Readiness Score";
  garminTrainingReadiness: number | null;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function invertSubjective(value: number | null): number | null {
  if (value == null) return null;
  return ((6 - value) / 5) * 100;
}

export function computeTamreenReadiness(input: WearableReadinessInput): WearableReadinessResult {
  const positive: WearableReadinessResult["positiveFactors"] = [];
  const negative: WearableReadinessResult["negativeFactors"] = [];
  const contributing: WearableReadinessResult["contributingMetrics"] = [];

  if (input.severeSymptoms.length || input.illnessOrInjury && input.severeSymptoms.length) {
    // severe symptoms always block
  }
  if (input.severeSymptoms.length) {
    return {
      score: null,
      category: "unavailable",
      confidence: "high",
      trainRecommendation: "seek_care",
      positiveFactors: [],
      negativeFactors: input.severeSymptoms.map((s) => ({
        label: "Safety flag",
        detail: s.replaceAll("_", " "),
        source: "manual",
      })),
      contributingMetrics: [],
      explanation: "Safety symptoms were reported. Tamreen will not score readiness — seek appropriate medical assessment.",
      calculationVersion: "tamreen_v1",
      displayName: "Tamreen Readiness Score",
      garminTrainingReadiness: input.garminTrainingReadiness,
    };
  }

  // Sleep component
  let sleep: number | null = null;
  if (input.sleepScore != null) {
    sleep = clamp(input.sleepScore, 0, 100);
    contributing.push({ metric: "sleep_score", weight: 0.2, source: input.sleepScore != null ? "wearable_or_manual" : "manual" });
  } else if (input.sleepQuality != null) {
    sleep = (input.sleepQuality / 5) * 100;
    contributing.push({ metric: "sleep_quality", weight: 0.2, source: "manual" });
  }
  if (sleep != null && input.sleepHours != null) {
    if (input.sleepHours < 5) sleep = clamp(sleep - 30, 0, 100);
    else if (input.sleepHours < 6) sleep = clamp(sleep - 15, 0, 100);
    else if (input.sleepHours >= 7.5) sleep = clamp(sleep + 5, 0, 100);
  }
  if (sleep != null) {
    if (sleep >= 70) positive.push({ label: "Sleep", detail: `Sleep component ${Math.round(sleep)}.`, source: "mixed" });
    else negative.push({ label: "Sleep", detail: `Sleep component ${Math.round(sleep)}.`, source: "mixed" });
  }

  // Subjective recovery — avoid double-counting with wearable stress/Body Battery by lower weight when wearables present
  const soreness = invertSubjective(input.soreness);
  const fatigue = invertSubjective(input.fatigue);
  const stressSub = invertSubjective(input.stressSubjective);
  const motivation = input.motivation == null ? null : (input.motivation / 5) * 100;
  const subjectiveParts = [soreness, fatigue, stressSub, motivation].filter((v): v is number => v != null);
  const subjective = subjectiveParts.length
    ? subjectiveParts.reduce((a, b) => a + b, 0) / subjectiveParts.length
    : null;
  if (subjective != null) {
    contributing.push({ metric: "subjective_recovery", weight: 0.2, source: "manual" });
    if (subjective >= 70) positive.push({ label: "How you feel", detail: `Subjective recovery ${Math.round(subjective)}.`, source: "manual" });
    else negative.push({ label: "How you feel", detail: `Subjective recovery ${Math.round(subjective)}.`, source: "manual" });
  }

  // HRV vs baseline
  let hrvScore: number | null = null;
  const hrvRel = relativeToBaseline(input.hrv, input.hrvBaseline);
  if (input.hrv != null && hrvRel.direction !== "unknown") {
    if (hrvRel.direction === "near") hrvScore = 75;
    else if (hrvRel.direction === "above") hrvScore = clamp(80 + Math.min(15, Math.abs(hrvRel.pct ?? 0) / 2), 0, 100);
    else hrvScore = clamp(70 - Math.min(40, Math.abs(hrvRel.pct ?? 0)), 0, 100);
    contributing.push({ metric: "hrv", weight: 0.15, source: "wearable" });
    if ((hrvScore ?? 0) >= 70) positive.push({ label: "HRV", detail: `HRV ${input.hrv} vs personal baseline.`, source: "wearable" });
    else negative.push({ label: "HRV", detail: `HRV ${input.hrv} below personal baseline.`, source: "wearable" });
  }

  // Resting HR vs baseline (elevated RHR is negative)
  let rhrScore: number | null = null;
  const rhrRel = relativeToBaseline(input.restingHr, input.restingHrBaseline);
  if (input.restingHr != null && rhrRel.direction !== "unknown") {
    if (rhrRel.direction === "near") rhrScore = 75;
    else if (rhrRel.direction === "below") rhrScore = clamp(80 + Math.min(15, Math.abs(rhrRel.pct ?? 0) / 2), 0, 100);
    else rhrScore = clamp(70 - Math.min(35, Math.abs(rhrRel.pct ?? 0)), 0, 100);
    contributing.push({ metric: "resting_hr", weight: 0.1, source: "wearable" });
    if ((rhrScore ?? 0) >= 70) positive.push({ label: "Resting HR", detail: `Resting HR ${input.restingHr} near/below baseline.`, source: "wearable" });
    else negative.push({ label: "Resting HR", detail: `Resting HR ${input.restingHr} elevated vs baseline.`, source: "wearable" });
  }

  // Body Battery — Garmin proprietary; include at reduced weight to limit overlap with HRV/stress/sleep
  let batteryScore: number | null = null;
  if (input.bodyBattery != null) {
    batteryScore = clamp(input.bodyBattery, 0, 100);
    contributing.push({ metric: "body_battery", weight: 0.08, source: "garmin" });
    if (batteryScore >= 70) positive.push({ label: "Body Battery", detail: `Garmin Body Battery ${batteryScore}.`, source: "garmin" });
    else negative.push({ label: "Body Battery", detail: `Garmin Body Battery ${batteryScore}.`, source: "garmin" });
  }

  // Wearable stress — reduced weight when Body Battery already present
  let stressWearableScore: number | null = null;
  if (input.stressWearable != null) {
    stressWearableScore = clamp(100 - input.stressWearable, 0, 100);
    const weight = input.bodyBattery != null ? 0.05 : 0.1;
    contributing.push({ metric: "stress_avg", weight, source: "garmin" });
  }

  // Load balance
  let loadScore: number | null = null;
  if (input.chronicLoad > 0) {
    const ratio = input.acuteLoad / input.chronicLoad;
    loadScore = clamp(Math.round(100 - Math.abs(ratio - 1) * 80), 0, 100);
    contributing.push({ metric: "training_load_balance", weight: 0.12, source: "tamreen" });
  }
  const muscle = clamp(Math.round(100 - input.lowerBodyLoad48h / 2), 20, 100);
  const cardio = clamp(Math.round(100 - input.hardEnduranceLoad48h / 2), 20, 100);
  contributing.push({ metric: "muscular_load_48h", weight: 0.08, source: "tamreen" });
  contributing.push({ metric: "cardio_load_48h", weight: 0.07, source: "tamreen" });

  type Part = { value: number; weight: number };
  const parts: Part[] = [];
  const push = (value: number | null, weight: number) => {
    if (value != null && weight > 0) parts.push({ value, weight });
  };
  push(sleep, 0.2);
  push(subjective, 0.2);
  push(hrvScore, 0.15);
  push(rhrScore, 0.1);
  push(batteryScore, input.bodyBattery != null ? 0.08 : 0);
  push(stressWearableScore, input.stressWearable != null ? (input.bodyBattery != null ? 0.05 : 0.1) : 0);
  push(loadScore, 0.12);

  // Require at least one recovery/physiological signal before including load proxies.
  const hasRecoverySignal = sleep != null || subjective != null || hrvScore != null
    || rhrScore != null || batteryScore != null || stressWearableScore != null;
  if (hasRecoverySignal) {
    push(muscle, 0.08);
    push(cardio, 0.07);
  }

  if (!parts.length || !hasRecoverySignal) {
    return {
      score: null,
      category: "unavailable",
      confidence: "insufficient",
      trainRecommendation: "train_as_planned",
      positiveFactors: positive,
      negativeFactors: negative,
      contributingMetrics: contributing,
      explanation: "Insufficient data for Tamreen Readiness. Log a check-in or connect a wearable. Tamreen will not invent a score.",
      calculationVersion: "tamreen_v1",
      displayName: "Tamreen Readiness Score",
      garminTrainingReadiness: input.garminTrainingReadiness,
    };
  }

  const weightSum = parts.reduce((s, p) => s + p.weight, 0);
  const score = Math.round(parts.reduce((s, p) => s + p.value * p.weight, 0) / weightSum);

  let confidence: ReadinessConfidence = "low";
  if (parts.length >= 5 && (input.hrv != null || input.bodyBattery != null)) confidence = "high";
  else if (parts.length >= 3) confidence = "medium";

  let trainRecommendation: WearableReadinessResult["trainRecommendation"] = "train_as_planned";
  let category: ReadinessCategory = "ready";
  if (score < 40) {
    trainRecommendation = "rest";
    category = "rest";
  } else if (score < 60 || muscle < 50) {
    trainRecommendation = "easy_only";
    category = "pay_attention";
  } else if (score >= 80 && confidence !== "low") {
    trainRecommendation = "push_ok";
    category = "prime";
  }

  // Strong readiness must not auto-escalate every day — recommendation only.
  let staleness = "";
  if (input.loggedOn) {
    const ageDays = Math.floor((Date.now() - Date.parse(`${input.loggedOn}T00:00:00Z`)) / 86_400_000);
    if (ageDays >= 2) {
      staleness = ` Check-in is ${ageDays} days old.`;
      confidence = confidence === "high" ? "medium" : confidence;
    }
  }

  return {
    score,
    category,
    confidence,
    trainRecommendation,
    positiveFactors: positive,
    negativeFactors: negative,
    contributingMetrics: contributing,
    explanation:
      `Tamreen Readiness is ${score}/100 (${category.replaceAll("_", " ")}, confidence ${confidence}). `
      + `This is a Tamreen calculation — not Garmin Training Readiness.`
      + (input.garminTrainingReadiness != null
        ? ` Garmin Training Readiness (separate): ${input.garminTrainingReadiness}.`
        : " Garmin Training Readiness is unavailable.")
      + ` Recommendation: ${trainRecommendation.replaceAll("_", " ")}.${staleness}`,
    calculationVersion: "tamreen_v1",
    displayName: "Tamreen Readiness Score",
    garminTrainingReadiness: input.garminTrainingReadiness,
  };
}
