/**
 * Wearable adapters normalize provider payloads into Tamreen sessions.
 * WHOOP / Strava / Garmin OAuth live in dedicated modules.
 * Unconnected providers must not invent a sync.
 */

import type {
  LiveSession,
  ProviderCapabilities,
  SyncResult,
  WearableConnection,
  WearableProviderAdapter,
  WearableProviderId,
  WorkoutExportResult,
} from "./core/types";
import { GARMIN_DEFAULT_CAPABILITIES } from "./garmin/capabilities";

export interface NormalizedActivity {
  provider: string;
  sport: "running" | "cycling" | "swimming" | "strength" | "walking" | "other";
  startedAt: string;
  durationSeconds: number;
  distanceM: number | null;
  avgHeartRate: number | null;
  load: number | null;
}

/** @deprecated Prefer WearableProviderAdapter for new code. Kept for DeviceList compatibility. */
export interface WearableProvider {
  id: WearableProviderId;
  displayName: string;
  connected: false;
  connect(): Promise<{ ok: false; reason: string }>;
  normalize(payload: unknown): NormalizedActivity[];
}

function disconnected(id: WearableProviderId, displayName: string): WearableProvider {
  return {
    id,
    displayName,
    connected: false,
    async connect() {
      return {
        ok: false,
        reason: `${displayName} is not connected. Tamreen will not show imported workouts until a real authorization exists.`,
      };
    },
    normalize() {
      return [];
    },
  };
}

export const wearableProviders: WearableProvider[] = [
  disconnected("garmin", "Garmin"),
  disconnected("apple_health", "Apple Health"),
  disconnected("health_connect", "Health Connect"),
  disconnected("whoop", "WHOOP"),
  disconnected("strava", "Strava"),
  disconnected("oura", "Oura"),
  disconnected("coros", "COROS"),
  disconnected("polar", "Polar"),
  disconnected("fitbit", "Fitbit"),
  disconnected("suunto", "Suunto"),
  disconnected("samsung_health", "Samsung Health"),
  disconnected("wahoo", "Wahoo"),
];

export function providerById(id: string): WearableProvider | undefined {
  return wearableProviders.find((provider) => provider.id === id);
}

const unsupportedCapabilities: ProviderCapabilities = {
  healthSync: false,
  activitySync: false,
  workoutExport: false,
  coursesExport: false,
  liveStreaming: false,
  historicalBackfill: false,
  pushDelivery: false,
  pullDelivery: false,
  metricCategories: [],
  notes: ["Provider not connected in this build."],
};

function stubAdapter(id: WearableProviderId, displayName: string): WearableProviderAdapter {
  const fail = async (): Promise<never> => {
    throw new Error(`${displayName} is not connected.`);
  };
  return {
    id,
    displayName,
    async getAuthorizationUrl() {
      throw new Error(`${displayName} authorization is not available yet.`);
    },
    handleAuthorizationCallback: fail as WearableProviderAdapter["handleAuthorizationCallback"],
    refreshAuthorization: fail as WearableProviderAdapter["refreshAuthorization"],
    async disconnect() {
      return;
    },
    async syncHealthMetrics(): Promise<SyncResult> {
      return { ok: false, code: "unsupported" };
    },
    async syncActivities(): Promise<SyncResult> {
      return { ok: false, code: "unsupported" };
    },
    async getCapabilities(): Promise<ProviderCapabilities> {
      return unsupportedCapabilities;
    },
  };
}

/** Registry for future multi-provider orchestration. Garmin routes call garmin modules directly. */
export const providerRegistry: Record<string, WearableProviderAdapter> = {
  garmin: {
    id: "garmin",
    displayName: "Garmin",
    async getAuthorizationUrl(): Promise<string> {
      throw new Error("Use /api/garmin/connect for Garmin OAuth PKCE.");
    },
    async handleAuthorizationCallback(): Promise<WearableConnection> {
      throw new Error("Use /api/garmin/callback for Garmin OAuth PKCE.");
    },
    async refreshAuthorization(connection: WearableConnection): Promise<WearableConnection> {
      return connection;
    },
    async disconnect() {
      return;
    },
    async syncHealthMetrics(): Promise<SyncResult> {
      return { ok: false, code: "use_garmin_sync_action" };
    },
    async syncActivities(): Promise<SyncResult> {
      return { ok: false, code: "use_garmin_sync_action" };
    },
    async getCapabilities(): Promise<ProviderCapabilities> {
      return GARMIN_DEFAULT_CAPABILITIES;
    },
    async exportWorkout(): Promise<WorkoutExportResult> {
      return { ok: false, code: "use_garmin_export_action" };
    },
    async startLiveSession(): Promise<LiveSession> {
      return {
        id: "unsupported",
        status: "unsupported",
        startedAt: new Date().toISOString(),
        message: "True live streaming requires the Garmin Health Companion SDK on a native app.",
      };
    },
  },
  whoop: stubAdapter("whoop", "WHOOP"),
  strava: stubAdapter("strava", "Strava"),
  apple_health: stubAdapter("apple_health", "Apple Health"),
  health_connect: stubAdapter("health_connect", "Health Connect"),
  oura: stubAdapter("oura", "Oura"),
  coros: stubAdapter("coros", "COROS"),
  polar: stubAdapter("polar", "Polar"),
  fitbit: stubAdapter("fitbit", "Fitbit"),
  suunto: stubAdapter("suunto", "Suunto"),
  samsung_health: stubAdapter("samsung_health", "Samsung Health"),
  wahoo: stubAdapter("wahoo", "Wahoo"),
};

export function adapterById(id: string): WearableProviderAdapter | undefined {
  return providerRegistry[id];
}
