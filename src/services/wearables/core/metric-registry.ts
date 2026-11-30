import type { MetricAvailability, MetricSource, WearableProviderId } from "./types";

export interface MetricDefinition {
  id: string;
  displayName: string;
  category:
    | "cardiovascular"
    | "sleep"
    | "recovery"
    | "fitness"
    | "daily_activity"
    | "running"
    | "cycling"
    | "swimming"
    | "strength"
    | "body"
    | "nutrition"
    | "hydration"
    | "load"
    | "other";
  unit: string;
  aggregation: "latest" | "mean" | "sum" | "max" | "min" | "duration" | "none";
  applicableDecisions: string[];
  /** Providers that may supply this metric when authorized and device-capable. */
  knownProviders: Array<WearableProviderId | "tamreen" | "manual" | "estimate">;
  proprietary?: boolean;
  description: string;
  howTamreenUsesIt: string;
}

export const METRIC_REGISTRY: Record<string, MetricDefinition> = {
  current_hr: {
    id: "current_hr",
    displayName: "Current heart rate",
    category: "cardiovascular",
    unit: "bpm",
    aggregation: "latest",
    applicableDecisions: ["live_training"],
    knownProviders: ["garmin"],
    description: "Instantaneous heart rate from an active sensor stream or recent sample.",
    howTamreenUsesIt: "Shown during live sessions; not used alone to declare dangerous fatigue.",
  },
  resting_hr: {
    id: "resting_hr",
    displayName: "Resting heart rate",
    category: "cardiovascular",
    unit: "bpm",
    aggregation: "mean",
    applicableDecisions: ["readiness", "adaptation", "baselines"],
    knownProviders: ["garmin", "whoop", "manual"],
    description: "Heart rate at rest, typically overnight or morning.",
    howTamreenUsesIt: "Compared with personal baseline for readiness and recovery guidance.",
  },
  hrv: {
    id: "hrv",
    displayName: "Heart rate variability",
    category: "cardiovascular",
    unit: "ms",
    aggregation: "mean",
    applicableDecisions: ["readiness", "adaptation", "baselines"],
    knownProviders: ["garmin", "whoop", "manual"],
    description: "HRV (often RMSSD). Method should be recorded when known.",
    howTamreenUsesIt: "Relative change vs personal baseline informs Tamreen Readiness.",
  },
  overnight_hrv: {
    id: "overnight_hrv",
    displayName: "Overnight HRV",
    category: "cardiovascular",
    unit: "ms",
    aggregation: "mean",
    applicableDecisions: ["readiness", "baselines"],
    knownProviders: ["garmin"],
    description: "Overnight HRV summary from sleep.",
    howTamreenUsesIt: "Primary wearable HRV input when daily HRV is unavailable.",
  },
  spo2: {
    id: "spo2",
    displayName: "Blood oxygen",
    category: "cardiovascular",
    unit: "%",
    aggregation: "mean",
    applicableDecisions: ["context"],
    knownProviders: ["garmin", "whoop"],
    description: "Blood oxygen saturation.",
    howTamreenUsesIt: "Context only; not a medical diagnosis.",
  },
  respiration_rate: {
    id: "respiration_rate",
    displayName: "Respiration rate",
    category: "cardiovascular",
    unit: "brpm",
    aggregation: "mean",
    applicableDecisions: ["context"],
    knownProviders: ["garmin", "whoop"],
    description: "Breaths per minute.",
    howTamreenUsesIt: "Shown in recovery context when available.",
  },
  sleep_duration: {
    id: "sleep_duration",
    displayName: "Sleep duration",
    category: "sleep",
    unit: "hours",
    aggregation: "sum",
    applicableDecisions: ["readiness", "adaptation", "nutrition"],
    knownProviders: ["garmin", "whoop", "manual"],
    description: "Total sleep duration for the main sleep opportunity.",
    howTamreenUsesIt: "Weighted into Tamreen Readiness with sleep quality.",
  },
  sleep_score: {
    id: "sleep_score",
    displayName: "Sleep score",
    category: "sleep",
    unit: "score",
    aggregation: "latest",
    applicableDecisions: ["readiness", "adaptation"],
    knownProviders: ["garmin", "whoop", "manual"],
    description: "Provider sleep score when available.",
    howTamreenUsesIt: "Used as one sleep-quality signal; not double-weighted with correlated metrics blindly.",
  },
  body_battery: {
    id: "body_battery",
    displayName: "Body Battery",
    category: "recovery",
    unit: "score",
    aggregation: "latest",
    applicableDecisions: ["readiness", "adaptation"],
    knownProviders: ["garmin"],
    proprietary: true,
    description: "Garmin Body Battery energy reserve estimate.",
    howTamreenUsesIt: "Shown as Garmin-provided. Tamreen Readiness may include it without inventing values when missing.",
  },
  stress_avg: {
    id: "stress_avg",
    displayName: "Average stress",
    category: "recovery",
    unit: "score",
    aggregation: "mean",
    applicableDecisions: ["readiness", "adaptation"],
    knownProviders: ["garmin"],
    description: "Average daily stress score from wearable.",
    howTamreenUsesIt: "Recovery context; correlated with Body Battery / HRV so weighting is moderated.",
  },
  training_readiness_garmin: {
    id: "training_readiness_garmin",
    displayName: "Garmin Training Readiness",
    category: "recovery",
    unit: "score",
    aggregation: "latest",
    applicableDecisions: ["context"],
    knownProviders: ["garmin"],
    proprietary: true,
    description: "Garmin proprietary Training Readiness when the device and API expose it.",
    howTamreenUsesIt: "Displayed separately from Tamreen Readiness Score. Never fabricated.",
  },
  vo2_max: {
    id: "vo2_max",
    displayName: "VO₂ max",
    category: "fitness",
    unit: "ml/kg/min",
    aggregation: "latest",
    applicableDecisions: ["performance", "event_prep"],
    knownProviders: ["garmin", "manual", "estimate"],
    description: "Maximal oxygen uptake estimate.",
    howTamreenUsesIt: "Fitness tracking and race preparation context.",
  },
  daily_steps: {
    id: "daily_steps",
    displayName: "Daily steps",
    category: "daily_activity",
    unit: "steps",
    aggregation: "sum",
    applicableDecisions: ["nutrition", "load"],
    knownProviders: ["garmin", "manual"],
    description: "Step count for the calendar day.",
    howTamreenUsesIt: "Daily movement context for nutrition and load.",
  },
  active_calories: {
    id: "active_calories",
    displayName: "Active calories",
    category: "daily_activity",
    unit: "kcal",
    aggregation: "sum",
    applicableDecisions: ["nutrition"],
    knownProviders: ["garmin", "whoop"],
    description: "Estimated active energy expenditure — not food intake.",
    howTamreenUsesIt: "Nutrition engine treats this as an estimate and avoids double-counting session calories.",
  },
  training_load: {
    id: "training_load",
    displayName: "Training load",
    category: "load",
    unit: "score",
    aggregation: "sum",
    applicableDecisions: ["adaptation", "readiness", "event_prep"],
    knownProviders: ["garmin", "tamreen"],
    description: "Session or daily training load.",
    howTamreenUsesIt: "Feeds cross-sport load dimensions; incompatible raw scores are not blindly summed.",
  },
  body_weight: {
    id: "body_weight",
    displayName: "Body weight",
    category: "body",
    unit: "kg",
    aggregation: "latest",
    applicableDecisions: ["nutrition", "strength"],
    knownProviders: ["garmin", "manual"],
    description: "Body mass.",
    howTamreenUsesIt: "Nutrition targets and relative strength context.",
  },
  body_fat_pct: {
    id: "body_fat_pct",
    displayName: "Body-fat percentage",
    category: "body",
    unit: "%",
    aggregation: "latest",
    applicableDecisions: ["nutrition"],
    knownProviders: ["garmin", "manual"],
    description: "Body-fat percentage from compatible scale or manual entry.",
    howTamreenUsesIt: "Optional nutrition / body-composition context.",
  },
  hydration_ml: {
    id: "hydration_ml",
    displayName: "Hydration",
    category: "hydration",
    unit: "ml",
    aggregation: "sum",
    applicableDecisions: ["nutrition", "fueling"],
    knownProviders: ["garmin", "manual"],
    description: "Recorded fluid intake.",
    howTamreenUsesIt: "Hydration guidance; sweat losses are never invented.",
  },
};

export function metricDefinition(id: string): MetricDefinition | undefined {
  return METRIC_REGISTRY[id];
}

export function unavailableMetric(
  id: string,
  availability: MetricAvailability,
  source: MetricSource = "garmin",
): {
  metricSlug: string;
  displayName: string;
  value: null;
  unit: string;
  availability: MetricAvailability;
  source: MetricSource;
  note: string;
} {
  const def = METRIC_REGISTRY[id];
  return {
    metricSlug: id,
    displayName: def?.displayName ?? id,
    value: null,
    unit: def?.unit ?? "",
    availability,
    source,
    note:
      availability === "unsupported_by_device"
        ? "This metric is not available from the connected device."
        : availability === "permission_required"
          ? "Additional Garmin permission is required."
          : availability === "awaiting_synchronization"
            ? "Waiting for Garmin synchronization."
            : availability === "unsupported_by_integration"
              ? "Not available through the current authorized Garmin APIs."
              : "Metric unavailable. Tamreen will not display zero or invent a value.",
  };
}

export function sourceLabel(source: string): string {
  switch (source) {
    case "garmin":
      return "Garmin";
    case "whoop":
      return "WHOOP";
    case "strava":
      return "Strava";
    case "manual":
      return "Manual entry";
    case "tamreen":
      return "Tamreen calculated";
    case "lab":
      return "Lab";
    case "estimate":
      return "Estimate";
    default:
      return source;
  }
}
