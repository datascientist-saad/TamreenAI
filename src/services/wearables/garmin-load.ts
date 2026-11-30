import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProviderCapabilities } from "./core/types";
import { GARMIN_DEFAULT_CAPABILITIES } from "./garmin/capabilities";

export interface GarminConnectionView {
  status: "disconnected" | "pending" | "connected" | "error";
  syncStatus: string;
  mode: string;
  lastSyncAt: string | null;
  lastSyncAttemptAt: string | null;
  lastError: string | null;
  externalAthleteId: string | null;
  grantedScopes: string[];
  capabilities: ProviderCapabilities;
  connectedAt: string | null;
}

export interface GarminSnapshot {
  connection: GarminConnectionView;
  daily: Record<string, unknown> | null;
  sleep: Record<string, unknown> | null;
  recentActivities: Array<Record<string, unknown>>;
  readinessAssessment: Record<string, unknown> | null;
  /** Best-effort device name from recent activity metadata. */
  deviceName: string | null;
}

function deviceNameFromMeta(meta: unknown): string | null {
  if (!meta || typeof meta !== "object") return null;
  const record = meta as Record<string, unknown>;
  const name = record.deviceName ?? record.device_name ?? record.product;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

const disconnected: GarminConnectionView = {
  status: "disconnected",
  syncStatus: "idle",
  mode: "oauth",
  lastSyncAt: null,
  lastSyncAttemptAt: null,
  lastError: null,
  externalAthleteId: null,
  grantedScopes: [],
  capabilities: GARMIN_DEFAULT_CAPABILITIES,
  connectedAt: null,
};

export async function loadGarminSnapshot(
  supabase: SupabaseClient,
  userId: string,
  activityLimit = 5,
): Promise<GarminSnapshot> {
  const [{ data: connection }, { data: daily }, { data: sleep }, { data: activities }, { data: readiness }] = await Promise.all([
    supabase
      .from("wearable_connections")
      .select("status, sync_status, mode, last_sync_at, last_sync_attempt_at, last_error, external_athlete_id, granted_scopes, capabilities, connected_at")
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .maybeSingle(),
    supabase
      .from("wearable_daily_summaries")
      .select("*")
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .order("summary_day", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("wearable_sleep_sessions")
      .select("*")
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .eq("is_nap", false)
      .order("sleep_day", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("wearable_external_activities")
      .select("id, sport, title, started_at, duration_seconds, distance_m, avg_heart_rate, match_status, provider, payload_meta, calories, training_stress_score")
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .is("duplicate_of_id", null)
      .order("started_at", { ascending: false })
      .limit(activityLimit),
    supabase
      .from("readiness_assessments")
      .select("*")
      .eq("user_id", userId)
      .order("scored_on", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (!connection) {
    return {
      connection: disconnected,
      daily: null,
      sleep: null,
      recentActivities: [],
      readinessAssessment: null,
      deviceName: null,
    };
  }

  const recentActivities = (activities ?? []) as Array<Record<string, unknown>>;
  const deviceName = recentActivities
    .map((row) => deviceNameFromMeta(row.payload_meta))
    .find((name): name is string => Boolean(name)) ?? null;

  let syncStatus = connection.sync_status ?? "idle";
  // A hung Sync Now can leave sync_status = syncing forever; treat stale attempts as failed.
  if (syncStatus === "syncing" && connection.last_sync_attempt_at) {
    const started = Date.parse(connection.last_sync_attempt_at);
    if (Number.isFinite(started) && Date.now() - started > 90_000) {
      syncStatus = "failed";
      void supabase.from("wearable_connections").update({
        sync_status: "failed",
        last_error: connection.last_error || "sync_timeout",
      }).eq("user_id", userId).eq("provider", "garmin");
    }
  }

  return {
    connection: {
      status: (connection.status as GarminConnectionView["status"]) ?? "disconnected",
      syncStatus,
      mode: connection.mode ?? "oauth",
      lastSyncAt: connection.last_sync_at,
      lastSyncAttemptAt: connection.last_sync_attempt_at,
      lastError: syncStatus === "failed" && !connection.last_error ? "sync_timeout" : connection.last_error,
      externalAthleteId: connection.external_athlete_id,
      grantedScopes: Array.isArray(connection.granted_scopes) ? connection.granted_scopes as string[] : [],
      capabilities: (connection.capabilities as ProviderCapabilities) ?? GARMIN_DEFAULT_CAPABILITIES,
      connectedAt: connection.connected_at,
    },
    daily: daily as Record<string, unknown> | null,
    sleep: sleep as Record<string, unknown> | null,
    recentActivities,
    readinessAssessment: readiness as Record<string, unknown> | null,
    deviceName,
  };
}
