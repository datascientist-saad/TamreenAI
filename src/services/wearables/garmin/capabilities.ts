import type { ProviderCapabilities } from "../core/types";

export const GARMIN_DEFAULT_CAPABILITIES: ProviderCapabilities = {
  healthSync: true,
  activitySync: true,
  workoutExport: false,
  coursesExport: false,
  liveStreaming: false,
  historicalBackfill: false,
  pushDelivery: true,
  pullDelivery: false,
  metricCategories: [
    "cardiovascular",
    "sleep",
    "recovery",
    "fitness",
    "daily_activity",
    "running",
    "cycling",
    "swimming",
    "strength",
    "body",
  ],
  notes: [
    "Starter Access is push-only; historical backfill requires Enterprise or Personal API pathways where authorized.",
    "True live sensor streaming requires Garmin Health Companion SDK on a native app — not the browser.",
    "Workout export requires Training API authorization (GARMIN_WORKOUT_EXPORT_ENABLED).",
  ],
};

export function capabilitiesFromEnv(flags: {
  workoutExportEnabled: boolean;
  liveStreamingEnabled: boolean;
  personalMode: boolean;
  permissions: string[];
}): ProviderCapabilities {
  const perms = new Set(flags.permissions.map((p) => p.toUpperCase()));
  const hasHealth = perms.size === 0 || [...perms].some((p) => p.includes("HEALTH") || p.includes("CONNECT_READ") || p.includes("PARTNER_READ"));
  const hasActivity = perms.size === 0 || [...perms].some((p) => p.includes("ACTIVITY") || p.includes("CONNECT_READ") || p.includes("PARTNER_READ"));
  const hasHistorical = [...perms].some((p) => p.includes("HISTORICAL"));
  const hasTraining = [...perms].some((p) => p.includes("TRAINING") || p.includes("PARTNER_WRITE") || p.includes("CONNECT_WRITE"));

  return {
    ...GARMIN_DEFAULT_CAPABILITIES,
    healthSync: hasHealth,
    activitySync: hasActivity,
    historicalBackfill: flags.personalMode || hasHistorical,
    pullDelivery: flags.personalMode,
    workoutExport: flags.workoutExportEnabled && (hasTraining || flags.personalMode),
    coursesExport: flags.workoutExportEnabled && (hasTraining || flags.personalMode),
    liveStreaming: flags.liveStreamingEnabled,
    notes: [
      ...GARMIN_DEFAULT_CAPABILITIES.notes ?? [],
      flags.personalMode
        ? "Running in Personal API mode — single Garmin account, development only."
        : "Running in Connect Developer Program OAuth mode.",
    ],
  };
}

export type MetricCapabilityStatus =
  | "available"
  | "awaiting_synchronization"
  | "permission_required"
  | "unsupported_by_device"
  | "unsupported_by_integration"
  | "derived_by_tamreen"
  | "manually_recorded";

export function classifyMetricAvailability(input: {
  received: boolean;
  permissionOk: boolean;
  deviceSupports: boolean | null;
  integrationSupports: boolean;
  derived: boolean;
  manual: boolean;
  syncedOnce: boolean;
}): MetricCapabilityStatus {
  if (input.received) return "available";
  if (input.manual) return "manually_recorded";
  if (input.derived) return "derived_by_tamreen";
  if (!input.integrationSupports) return "unsupported_by_integration";
  if (!input.permissionOk) return "permission_required";
  if (input.deviceSupports === false) return "unsupported_by_device";
  if (!input.syncedOnce) return "awaiting_synchronization";
  return "unsupported_by_device";
}
