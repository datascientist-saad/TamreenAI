/**
 * Wearable-agnostic contracts. Training, recovery, nutrition, and AI consume
 * these shapes — never Garmin-specific payloads.
 */

export type WearableProviderId =
  | "garmin"
  | "apple_health"
  | "health_connect"
  | "whoop"
  | "strava"
  | "oura"
  | "coros"
  | "polar"
  | "fitbit"
  | "suunto"
  | "samsung_health"
  | "wahoo";

export type ConnectionStatus = "disconnected" | "pending" | "connected" | "error";
export type SyncStatus = "idle" | "syncing" | "partial" | "failed" | "awaiting_push";
export type ConnectionMode = "oauth" | "personal" | "sdk";

export type MetricAvailability =
  | "available"
  | "temporarily_unavailable"
  | "unsupported_by_device"
  | "unsupported_by_integration"
  | "permission_required"
  | "awaiting_synchronization"
  | "manually_recorded"
  | "derived_by_tamreen";

export type DataQuality = "high" | "medium" | "low" | "unknown" | "partial";
export type MetricClassification = "raw" | "derived" | "manual";
export type MetricSource =
  | "garmin"
  | "whoop"
  | "strava"
  | "manual"
  | "tamreen"
  | "lab"
  | "estimate"
  | "device"
  | "other";

export interface AuthContext {
  userId: string;
  origin: string;
  state: string;
  codeChallenge?: string;
  redirectUri: string;
}

export interface AuthCallback {
  userId: string;
  code?: string | null;
  state?: string | null;
  error?: string | null;
  codeVerifier?: string | null;
  redirectUri: string;
}

export interface WearableConnection {
  id: string;
  userId: string;
  provider: WearableProviderId;
  status: ConnectionStatus;
  syncStatus: SyncStatus;
  mode: ConnectionMode;
  externalAthleteId: string | null;
  grantedScopes: string[];
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastSyncAttemptAt: string | null;
  authExpiresAt: string | null;
  lastError: string | null;
  capabilities: ProviderCapabilities;
}

export interface ProviderCapabilities {
  healthSync: boolean;
  activitySync: boolean;
  workoutExport: boolean;
  coursesExport: boolean;
  liveStreaming: boolean;
  historicalBackfill: boolean;
  pushDelivery: boolean;
  pullDelivery: boolean;
  metricCategories: string[];
  notes?: string[];
}

export interface SyncRequest {
  userId: string;
  connectionId: string;
  since?: string | null;
  kinds?: string[];
  force?: boolean;
}

export interface SyncResult {
  ok: boolean;
  code: string;
  imported?: number;
  updated?: number;
  skipped?: number;
  details?: string;
}

export interface StructuredWorkout {
  id: string;
  title: string;
  description?: string | null;
  sport: string;
  scheduledDate?: string | null;
  durationMin?: number | null;
  segments: Array<{
    type: "warmup" | "work" | "recovery" | "cooldown" | "rest" | "repeat" | "other";
    durationSeconds?: number | null;
    distanceM?: number | null;
    targetHrZone?: number | null;
    targetPaceSecPerKm?: number | null;
    targetPowerW?: number | null;
    targetCadence?: number | null;
    notes?: string | null;
    repeatCount?: number | null;
    exercises?: Array<{
      name: string;
      sets?: number | null;
      reps?: string | null;
      weightKg?: number | null;
    }>;
  }>;
}

export interface WorkoutExportResult {
  ok: boolean;
  code: string;
  externalWorkoutId?: string | null;
  status?: string;
}

export interface LiveSessionRequest {
  userId: string;
  connectionId: string;
  metrics: string[];
}

export interface LiveSession {
  id: string;
  status: "live" | "disconnected" | "unsupported";
  startedAt: string;
  message?: string;
}

export interface NormalizedHealthMetric {
  metricSlug: string;
  displayName: string;
  category: string;
  value: number | null;
  valueText?: string | null;
  unit: string;
  observedAt: string;
  syncedAt: string;
  provider: WearableProviderId | "tamreen" | "manual";
  deviceUid?: string | null;
  classification: MetricClassification;
  quality: DataQuality;
  availability: MetricAvailability;
  aggregation?: string | null;
  permissionsOk: boolean;
  applicableDecisions: string[];
}

export interface NormalizedDailySummary {
  provider: WearableProviderId;
  summaryDay: string;
  timezoneOffset?: string | null;
  steps?: number | null;
  distanceM?: number | null;
  activeMinutes?: number | null;
  intensityMinutes?: number | null;
  sedentarySeconds?: number | null;
  floorsClimbed?: number | null;
  elevationGainM?: number | null;
  activeCalories?: number | null;
  bmrCalories?: number | null;
  totalCalories?: number | null;
  restingHeartRate?: number | null;
  minHeartRate?: number | null;
  maxHeartRate?: number | null;
  avgHeartRate?: number | null;
  bodyBatteryCharged?: number | null;
  bodyBatteryDrained?: number | null;
  bodyBatteryHighest?: number | null;
  bodyBatteryLowest?: number | null;
  /** Most recent Body Battery reading (Garmin Connect card value). */
  bodyBatteryCurrent?: number | null;
  stressAvg?: number | null;
  stressMax?: number | null;
  spo2Avg?: number | null;
  respirationAvg?: number | null;
  providerSummaryId?: string | null;
  quality: DataQuality;
  meta?: Record<string, unknown>;
}

export interface NormalizedSleepSession {
  provider: WearableProviderId;
  providerSleepId: string;
  sleepDay: string;
  startAt?: string | null;
  endAt?: string | null;
  durationSeconds?: number | null;
  deepSeconds?: number | null;
  lightSeconds?: number | null;
  remSeconds?: number | null;
  awakeSeconds?: number | null;
  sleepScore?: number | null;
  interruptions?: number | null;
  averageRespiration?: number | null;
  averageSpo2?: number | null;
  averageStress?: number | null;
  averageHeartRate?: number | null;
  overnightHrvMs?: number | null;
  isNap: boolean;
  quality: DataQuality;
  meta?: Record<string, unknown>;
}

export interface NormalizedExternalActivity {
  provider: WearableProviderId;
  providerActivityId: string;
  sport: "running" | "cycling" | "swimming" | "strength" | "walking" | "other";
  activityType?: string | null;
  title?: string | null;
  startedAt: string;
  endedAt?: string | null;
  durationSeconds?: number | null;
  movingDurationSeconds?: number | null;
  distanceM?: number | null;
  elevationGainM?: number | null;
  elevationLossM?: number | null;
  avgHeartRate?: number | null;
  maxHeartRate?: number | null;
  avgSpeedMps?: number | null;
  maxSpeedMps?: number | null;
  avgPaceSecPerKm?: number | null;
  avgCadence?: number | null;
  avgPowerW?: number | null;
  normalizedPowerW?: number | null;
  intensityFactor?: number | null;
  trainingStressScore?: number | null;
  aerobicTrainingEffect?: number | null;
  anaerobicTrainingEffect?: number | null;
  calories?: number | null;
  steps?: number | null;
  poolLengthM?: number | null;
  swimStrokeCount?: number | null;
  swolf?: number | null;
  startLatitude?: number | null;
  startLongitude?: number | null;
  hasPolyline?: boolean;
  fitAvailable?: boolean;
  quality: DataQuality;
  meta?: Record<string, unknown>;
  laps?: Array<{
    lapIndex: number;
    startAt?: string | null;
    durationSeconds?: number | null;
    distanceM?: number | null;
    avgHeartRate?: number | null;
    maxHeartRate?: number | null;
    avgPaceSecPerKm?: number | null;
    avgCadence?: number | null;
    avgPowerW?: number | null;
    elevationGainM?: number | null;
  }>;
}

/**
 * Full wearable provider contract. Existing WHOOP/Strava modules remain;
 * Garmin implements this interface. Unconnected providers return unsupported.
 */
export interface WearableProviderAdapter {
  id: WearableProviderId;
  displayName: string;
  getAuthorizationUrl(context: AuthContext): Promise<string>;
  handleAuthorizationCallback(callback: AuthCallback): Promise<WearableConnection>;
  refreshAuthorization(connection: WearableConnection): Promise<WearableConnection>;
  disconnect(connectionId: string, userId: string): Promise<void>;
  syncHealthMetrics(request: SyncRequest): Promise<SyncResult>;
  syncActivities(request: SyncRequest): Promise<SyncResult>;
  getCapabilities(connectionId: string): Promise<ProviderCapabilities>;
  exportWorkout?(workout: StructuredWorkout, userId: string): Promise<WorkoutExportResult>;
  startLiveSession?(request: LiveSessionRequest): Promise<LiveSession>;
}
