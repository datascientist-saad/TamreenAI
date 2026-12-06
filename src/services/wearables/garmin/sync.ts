import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, encryptSecret } from "../core/crypto";
import type { ProviderCapabilities, SyncResult } from "../core/types";
import {
  exchangeGarminAuthorizationCode,
  exchangePersonalApiKey,
  fetchGarminPermissions,
  fetchGarminUserId,
  GarminHttpError,
  refreshGarminAccessToken,
  type GarminTokenSet,
} from "./auth";
import { capabilitiesFromEnv } from "./capabilities";
import {
  deregisterGarminUser,
  requestGarminBackfill,
} from "./client";
import type { GarminServerConfig } from "./config";
import { shiftIsoDate } from "@/lib/utils";
import {
  matchActivityToWorkouts,
  type ImportedActivityCandidate,
} from "../processing/activity-matching";
import {
  normalizeGarminActivity,
  normalizeGarminDaily,
  normalizeGarminHrv,
  normalizeGarminSleep,
  normalizeGarminUserMetrics,
} from "./normalization";
import { pullPersonalGarminData } from "./personal";

export type GarminActionResult = { ok: true; code: string; count?: number } | { ok: false; code: string };

type CredentialRow = {
  access_token_ciphertext: string;
  refresh_token_ciphertext: string | null;
  token_expires_at: string;
  scopes: string | null;
  mode: string;
  garmin_user_id: string | null;
};

function expiresAt(seconds: number, now: Date): string {
  return new Date(now.getTime() + seconds * 1000).toISOString();
}

function tokenIsFresh(expiry: string, now: Date): boolean {
  const at = Date.parse(expiry);
  // Garmin docs: refresh 600s early.
  return Number.isFinite(at) && at - now.getTime() > 600_000;
}

async function readCredentials(supabase: SupabaseClient, userId: string): Promise<CredentialRow | null> {
  const { data, error } = await supabase
    .from("garmin_credentials")
    .select("access_token_ciphertext, refresh_token_ciphertext, token_expires_at, scopes, mode, garmin_user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as CredentialRow | null;
}

async function saveCredentials(
  supabase: SupabaseClient,
  userId: string,
  token: GarminTokenSet,
  secret: string,
  mode: "oauth" | "personal",
  garminUserId: string | null,
  now: Date,
) {
  const { error } = await supabase.from("garmin_credentials").upsert({
    user_id: userId,
    access_token_ciphertext: encryptSecret(token.accessToken, secret),
    refresh_token_ciphertext: token.refreshToken ? encryptSecret(token.refreshToken, secret) : null,
    token_expires_at: expiresAt(token.expiresIn, now),
    refresh_token_expires_at: token.refreshTokenExpiresIn != null
      ? expiresAt(token.refreshTokenExpiresIn, now)
      : null,
    scopes: token.scope,
    mode,
    garmin_user_id: garminUserId,
    updated_at: now.toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
}

async function saveConnection(
  supabase: SupabaseClient,
  userId: string,
  fields: {
    status: "connected" | "error" | "disconnected" | "pending";
    externalAthleteId: string | null;
    connectedAt: string | null;
    /** Pass undefined to leave the previous successful sync timestamp untouched. */
    lastSyncAt?: string | null;
    lastSyncAttemptAt?: string | null;
    lastError?: string | null;
    syncStatus?: string;
    grantedScopes?: string[];
    authExpiresAt?: string | null;
    capabilities?: ProviderCapabilities;
    mode?: "oauth" | "personal" | "sdk";
    consentVersion?: string | null;
  },
) {
  const row: Record<string, unknown> = {
    user_id: userId,
    provider: "garmin",
    status: fields.status,
    external_athlete_id: fields.externalAthleteId,
    connected_at: fields.connectedAt,
    last_sync_attempt_at: fields.lastSyncAttemptAt ?? null,
    last_error: fields.lastError ?? null,
    sync_status: fields.syncStatus ?? "idle",
    granted_scopes: fields.grantedScopes ?? [],
    auth_expires_at: fields.authExpiresAt ?? null,
    capabilities: fields.capabilities ?? {},
    mode: fields.mode ?? "oauth",
    consent_version: fields.consentVersion ?? "garmin-v1",
  };
  if (fields.lastSyncAt !== undefined) {
    row.last_sync_at = fields.lastSyncAt;
  }
  const { error } = await supabase.from("wearable_connections").upsert(row, { onConflict: "user_id,provider" });
  if (error) throw new Error(error.message);
}

export async function storeGarminAuthorization(
  supabase: SupabaseClient,
  userId: string,
  token: GarminTokenSet,
  garminUserId: string,
  config: GarminServerConfig,
  options: {
    mode?: "oauth" | "personal";
    permissions?: string[];
    now?: Date;
  } = {},
) {
  const now = options.now ?? new Date();
  const mode = options.mode ?? "oauth";
  const permissions = options.permissions ?? [];
  const caps = capabilitiesFromEnv({
    workoutExportEnabled: config.workoutExportEnabled,
    liveStreamingEnabled: config.liveStreamingEnabled,
    personalMode: mode === "personal",
    permissions,
  });
  const { data: existing } = await supabase
    .from("wearable_connections")
    .select("connected_at, last_sync_at")
    .eq("user_id", userId)
    .eq("provider", "garmin")
    .maybeSingle();

  await saveCredentials(supabase, userId, token, config.tokenSecret, mode, garminUserId, now);
  await saveConnection(supabase, userId, {
    status: "connected",
    externalAthleteId: garminUserId,
    connectedAt: existing?.connected_at ?? now.toISOString(),
    lastSyncAt: existing?.last_sync_at ?? null,
    grantedScopes: permissions.length ? permissions : token.scope.split(/\s+/).filter(Boolean),
    authExpiresAt: expiresAt(token.expiresIn, now),
    capabilities: caps,
    mode,
    syncStatus: mode === "personal" ? "idle" : "awaiting_push",
    consentVersion: "garmin-v1",
  });

  await supabase.from("wearable_consents").insert({
    user_id: userId,
    provider: "garmin",
    consent_version: "garmin-v1",
    scopes: permissions.length ? permissions : token.scope.split(/\s+/).filter(Boolean),
    metadata: { mode },
  });
}

export async function completeGarminOAuth(
  supabase: SupabaseClient,
  userId: string,
  input: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  },
  config: GarminServerConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<GarminActionResult> {
  if (!config.integrationEnabled) return { ok: false, code: "disabled" };
  let token: GarminTokenSet;
  try {
    token = await exchangeGarminAuthorizationCode({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code: input.code,
      codeVerifier: input.codeVerifier,
      redirectUri: input.redirectUri,
    }, fetchImpl);
  } catch {
    return { ok: false, code: "exchange" };
  }

  let garminUserId: string;
  let permissions: string[] = [];
  try {
    garminUserId = await fetchGarminUserId(token.accessToken, fetchImpl);
    permissions = await fetchGarminPermissions(token.accessToken, fetchImpl);
  } catch {
    return { ok: false, code: "profile" };
  }

  await storeGarminAuthorization(supabase, userId, token, garminUserId, config, {
    mode: "oauth",
    permissions,
  });

  // Kick off backfill when the tier allows it; failures are non-fatal.
  await enqueueBackfill(supabase, userId, token.accessToken, fetchImpl).catch(() => undefined);
  return { ok: true, code: "connected" };
}

export async function connectGarminPersonalMode(
  supabase: SupabaseClient,
  userId: string,
  config: GarminServerConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<GarminActionResult> {
  if (!config.personalModeEnabled || !config.personalApiKey) {
    return { ok: false, code: "missing-config" };
  }
  let token: GarminTokenSet;
  try {
    token = await exchangePersonalApiKey(config.personalApiKey, fetchImpl);
  } catch {
    return { ok: false, code: "exchange" };
  }
  let garminUserId = `personal:${userId.slice(0, 8)}`;
  try {
    // Prefer Personal profile pk when available; wellness user/id is OAuth-tier.
    const pulled = await pullPersonalGarminData(token.accessToken, { days: 1, fetchImpl });
    if (pulled.garminUserId) garminUserId = pulled.garminUserId;
  } catch {
    try {
      garminUserId = await fetchGarminUserId(token.accessToken, fetchImpl);
    } catch {
      // Keep stable personal fallback id.
    }
  }
  try {
    await storeGarminAuthorization(supabase, userId, token, garminUserId, config, {
      mode: "personal",
      permissions: ["personal"],
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "store_failed";
    await saveConnection(supabase, userId, {
      status: "error",
      externalAthleteId: garminUserId,
      connectedAt: null,
      lastSyncAt: null,
      lastError: message.slice(0, 280),
      syncStatus: "error",
      mode: "personal",
    }).catch(() => undefined);
    return { ok: false, code: "store" };
  }
  // Personal API is pull-based — import a recent window immediately after linking.
  await syncGarminAccount(supabase, userId, config, { fetchImpl }).catch(() => undefined);
  return { ok: true, code: "personal_connected" };
}

async function resolveAccessToken(
  supabase: SupabaseClient,
  userId: string,
  config: GarminServerConfig,
  fetchImpl: typeof fetch,
  now: Date,
): Promise<{ accessToken: string; mode: "oauth" | "personal" } | { error: string }> {
  const credentials = await readCredentials(supabase, userId);
  if (!credentials) return { error: "disconnected" };

  try {
    if (credentials.mode === "personal") {
      if (!config.personalApiKey) return { error: "missing-config" };
      if (tokenIsFresh(credentials.token_expires_at, now)) {
        return {
          accessToken: decryptSecret(credentials.access_token_ciphertext, config.tokenSecret),
          mode: "personal",
        };
      }
      const fresh = await exchangePersonalApiKey(config.personalApiKey, fetchImpl);
      await saveCredentials(supabase, userId, fresh, config.tokenSecret, "personal", credentials.garmin_user_id, now);
      return { accessToken: fresh.accessToken, mode: "personal" };
    }

    if (tokenIsFresh(credentials.token_expires_at, now)) {
      return {
        accessToken: decryptSecret(credentials.access_token_ciphertext, config.tokenSecret),
        mode: "oauth",
      };
    }
    if (!credentials.refresh_token_ciphertext) return { error: "expired" };
    const refreshToken = decryptSecret(credentials.refresh_token_ciphertext, config.tokenSecret);
    const fresh = await refreshGarminAccessToken({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      refreshToken,
    }, fetchImpl);
    await saveCredentials(supabase, userId, fresh, config.tokenSecret, "oauth", credentials.garmin_user_id, now);
    return { accessToken: fresh.accessToken, mode: "oauth" };
  } catch (error) {
    const code = error instanceof GarminHttpError && (error.status === 401 || error.status === 403)
      ? "revoked"
      : "expired";
    await saveConnection(supabase, userId, {
      status: "error",
      externalAthleteId: credentials.garmin_user_id,
      connectedAt: null,
      lastSyncAt: null,
      lastError: code,
      syncStatus: "failed",
    });
    return { error: code };
  }
}

async function enqueueBackfill(
  supabase: SupabaseClient,
  userId: string,
  accessToken: string,
  fetchImpl: typeof fetch,
) {
  const end = Math.floor(Date.now() / 1000);
  const start = end - 30 * 24 * 3600;
  const types = ["dailies", "sleeps", "activities", "activityDetails", "hrv"] as const;
  for (const type of types) {
    const key = `backfill:${userId}:${type}:${start}`;
    await supabase.from("wearable_sync_jobs").upsert({
      user_id: userId,
      provider: "garmin",
      job_type: `backfill_${type}`,
      status: "queued",
      idempotency_key: key,
      payload_meta: { start, end },
    }, { onConflict: "provider,idempotency_key" });
    const result = await requestGarminBackfill({
      accessToken,
      type,
      summaryStartTimeInSeconds: start,
      summaryEndTimeInSeconds: end,
    }, fetchImpl);
    await supabase.from("wearable_sync_jobs").update({
      status: result.ok ? "succeeded" : "failed",
      completed_at: new Date().toISOString(),
      error_sanitized: result.ok ? null : `backfill_http_${result.status}`,
      attempt_count: 1,
    }).eq("provider", "garmin").eq("idempotency_key", key);
  }
}

export async function upsertGarminDailies(
  supabase: SupabaseClient,
  userId: string,
  rows: unknown[],
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const summary = normalizeGarminDaily(row as Record<string, unknown>);
    if (!summary) continue;
    const { error } = await supabase.from("wearable_daily_summaries").upsert({
      user_id: userId,
      provider: "garmin",
      summary_day: summary.summaryDay,
      timezone_offset: summary.timezoneOffset,
      steps: summary.steps,
      distance_m: summary.distanceM,
      active_minutes: summary.activeMinutes,
      intensity_minutes: summary.intensityMinutes,
      sedentary_seconds: summary.sedentarySeconds,
      floors_climbed: summary.floorsClimbed,
      elevation_gain_m: summary.elevationGainM,
      active_calories: summary.activeCalories,
      bmr_calories: summary.bmrCalories,
      total_calories: summary.totalCalories,
      resting_heart_rate: summary.restingHeartRate,
      min_heart_rate: summary.minHeartRate,
      max_heart_rate: summary.maxHeartRate,
      avg_heart_rate: summary.avgHeartRate,
      body_battery_charged: summary.bodyBatteryCharged,
      body_battery_drained: summary.bodyBatteryDrained,
      body_battery_highest: summary.bodyBatteryHighest,
      body_battery_lowest: summary.bodyBatteryLowest,
      body_battery_current: summary.bodyBatteryCurrent,
      stress_avg: summary.stressAvg,
      stress_max: summary.stressMax,
      spo2_avg: summary.spo2Avg,
      respiration_avg: summary.respirationAvg,
      provider_summary_id: summary.providerSummaryId,
      data_quality: summary.quality,
      synced_at: new Date().toISOString(),
      payload_meta: summary.meta ?? {},
    }, { onConflict: "user_id,provider,summary_day" });
    if (!error) {
      count += 1;
      await mirrorDailyToHealthMeasurements(supabase, userId, summary);
    }
  }
  return count;
}

async function replaceGarminHealthMeasurements(
  supabase: SupabaseClient,
  userId: string,
  metricSlugs: string[],
  measuredAt: string,
  method: string,
  rows: Array<{
    metric_slug: string;
    value?: number | null;
    value_text?: string | null;
    unit: string;
    notes?: string;
  }>,
) {
  const dayStart = `${measuredAt.slice(0, 10)}T00:00:00.000Z`;
  const dayEnd = `${measuredAt.slice(0, 10)}T23:59:59.999Z`;
  await supabase
    .from("health_measurements")
    .update({ deleted_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("source", "garmin")
    .eq("method", method)
    .in("metric_slug", metricSlugs)
    .gte("measured_at", dayStart)
    .lte("measured_at", dayEnd)
    .is("deleted_at", null);

  for (const row of rows) {
    if (row.value == null && (row.value_text == null || row.value_text === "")) continue;
    await supabase.from("health_measurements").insert({
      user_id: userId,
      metric_slug: row.metric_slug,
      value: row.value ?? null,
      value_text: row.value_text ?? null,
      unit: row.unit,
      measured_at: measuredAt,
      method,
      source: "garmin",
      notes: row.notes ?? "",
      data_origin: "system",
    });
  }
}

async function mirrorDailyToHealthMeasurements(
  supabase: SupabaseClient,
  userId: string,
  summary: NonNullable<ReturnType<typeof normalizeGarminDaily>>,
) {
  const measuredAt = `${summary.summaryDay}T12:00:00.000Z`;
  const bodyBattery = summary.bodyBatteryCurrent ?? summary.bodyBatteryHighest ?? null;
  const entries = [
    { metric_slug: "resting_hr", value: summary.restingHeartRate ?? null, unit: "bpm" },
    { metric_slug: "daily_steps", value: summary.steps ?? null, unit: "steps" },
    { metric_slug: "active_calories", value: summary.activeCalories ?? null, unit: "kcal" },
    { metric_slug: "stress_avg", value: summary.stressAvg ?? null, unit: "score" },
    { metric_slug: "body_battery", value: bodyBattery, unit: "score" },
    { metric_slug: "spo2", value: summary.spo2Avg ?? null, unit: "%" },
    { metric_slug: "respiration_rate", value: summary.respirationAvg ?? null, unit: "brpm" },
    { metric_slug: "intensity_minutes", value: summary.intensityMinutes ?? null, unit: "min" },
    { metric_slug: "floors_climbed", value: summary.floorsClimbed ?? null, unit: "floors" },
  ];
  await replaceGarminHealthMeasurements(
    supabase,
    userId,
    entries.map((entry) => entry.metric_slug),
    measuredAt,
    "garmin_daily",
    entries.map((entry) => ({ ...entry, notes: "Imported from Garmin daily summary" })),
  );
}

export async function upsertGarminSleeps(
  supabase: SupabaseClient,
  userId: string,
  rows: unknown[],
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const sleep = normalizeGarminSleep(row as Record<string, unknown>);
    if (!sleep) continue;
    const { error } = await supabase.from("wearable_sleep_sessions").upsert({
      user_id: userId,
      provider: "garmin",
      provider_sleep_id: sleep.providerSleepId,
      sleep_day: sleep.sleepDay,
      start_at: sleep.startAt,
      end_at: sleep.endAt,
      duration_seconds: sleep.durationSeconds,
      deep_seconds: sleep.deepSeconds,
      light_seconds: sleep.lightSeconds,
      rem_seconds: sleep.remSeconds,
      awake_seconds: sleep.awakeSeconds,
      sleep_score: sleep.sleepScore,
      interruptions: sleep.interruptions,
      average_respiration: sleep.averageRespiration,
      average_spo2: sleep.averageSpo2,
      average_stress: sleep.averageStress,
      average_heart_rate: sleep.averageHeartRate,
      overnight_hrv_ms: sleep.overnightHrvMs,
      is_nap: sleep.isNap,
      data_quality: sleep.quality,
      synced_at: new Date().toISOString(),
      payload_meta: sleep.meta ?? {},
    }, { onConflict: "user_id,provider,provider_sleep_id" });
    if (!error) {
      count += 1;
      const measuredAt = sleep.endAt ?? `${sleep.sleepDay}T08:00:00.000Z`;
      const sleepRows: Array<{
        metric_slug: string;
        value?: number | null;
        unit: string;
        notes?: string;
      }> = [];
      if (sleep.durationSeconds != null) {
        sleepRows.push({
          metric_slug: "sleep_duration",
          value: Math.round((sleep.durationSeconds / 3600) * 100) / 100,
          unit: "hours",
          notes: sleep.isNap ? "Nap" : "Main sleep",
        });
      }
      if (sleep.sleepScore != null) {
        sleepRows.push({
          metric_slug: "sleep_score",
          value: sleep.sleepScore,
          unit: "score",
        });
      }
      if (sleep.overnightHrvMs != null) {
        sleepRows.push({
          metric_slug: "overnight_hrv",
          value: sleep.overnightHrvMs,
          unit: "ms",
        });
        sleepRows.push({
          metric_slug: "hrv",
          value: sleep.overnightHrvMs,
          unit: "ms",
        });
      }
      if (sleepRows.length) {
        await replaceGarminHealthMeasurements(
          supabase,
          userId,
          [...new Set(sleepRows.map((row) => row.metric_slug))],
          measuredAt,
          "garmin_sleep",
          sleepRows,
        );
      }
    }
  }
  return count;
}

async function persistActivityWorkoutMatch(
  supabase: SupabaseClient,
  userId: string,
  activity: ImportedActivityCandidate,
): Promise<void> {
  const { data: existing } = await supabase
    .from("wearable_external_activities")
    .select("match_status")
    .eq("id", activity.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (existing?.match_status === "confirmed" || existing?.match_status === "rejected") return;

  const day = activity.startedAt.slice(0, 10);
  const { data: planned } = await supabase
    .from("workouts")
    .select("id, sport, scheduled_date, title, duration_min, status")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .gte("scheduled_date", shiftIsoDate(day, -1))
    .lte("scheduled_date", shiftIsoDate(day, 1));

  const decision = matchActivityToWorkouts(
    activity,
    (planned ?? []).map((row) => ({
      id: row.id,
      sport: row.sport,
      scheduledDate: row.scheduled_date,
      title: row.title,
      durationMin: row.duration_min == null ? null : Number(row.duration_min),
      status: row.status,
    })),
  );

  if (decision.status === "auto") {
    await supabase
      .from("wearable_external_activities")
      .update({
        matched_workout_id: decision.workoutId,
        match_status: "auto",
        match_confidence: decision.confidence,
      })
      .eq("id", activity.id)
      .eq("user_id", userId);
    return;
  }

  if (decision.status === "ambiguous") {
    await supabase
      .from("wearable_external_activities")
      .update({
        matched_workout_id: null,
        match_status: "ambiguous",
        match_confidence: decision.candidates[0]?.confidence ?? null,
      })
      .eq("id", activity.id)
      .eq("user_id", userId);
    return;
  }

  await supabase
    .from("wearable_external_activities")
    .update({
      matched_workout_id: null,
      match_status: "unmatched",
      match_confidence: null,
    })
    .eq("id", activity.id)
    .eq("user_id", userId);
}

export async function upsertGarminActivities(
  supabase: SupabaseClient,
  userId: string,
  rows: unknown[],
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const activity = normalizeGarminActivity(row as Record<string, unknown>);
    if (!activity) continue;

    // Deduplicate against existing provider id (unique constraint) and soft-flag near duplicates.
    const { data: nearDup } = await supabase
      .from("wearable_external_activities")
      .select("id, started_at, duration_seconds, distance_m, sport, provider")
      .eq("user_id", userId)
      .neq("provider_activity_id", activity.providerActivityId)
      .is("duplicate_of_id", null)
      .gte("started_at", new Date(Date.parse(activity.startedAt) - 30 * 60_000).toISOString())
      .lte("started_at", new Date(Date.parse(activity.startedAt) + 30 * 60_000).toISOString())
      .limit(5);

    let duplicateOf: string | null = null;
    let nearDupMatchStatus: string | null = null;
    for (const candidate of nearDup ?? []) {
      const sameSport = candidate.sport === activity.sport;
      const durClose = candidate.duration_seconds != null && activity.durationSeconds != null
        && Math.abs(Number(candidate.duration_seconds) - activity.durationSeconds) < 120;
      const distClose = candidate.distance_m != null && activity.distanceM != null
        && Math.abs(Number(candidate.distance_m) - activity.distanceM) < 100;
      if (sameSport && (durClose || distClose)) {
        // Ambiguous cross-provider or re-delivery — do not auto-merge; flag for review.
        if (candidate.provider !== "garmin") {
          nearDupMatchStatus = "ambiguous";
        } else {
          duplicateOf = candidate.id as string;
          nearDupMatchStatus = "auto";
        }
        break;
      }
    }

    const payload: Record<string, unknown> = {
      user_id: userId,
      provider: "garmin",
      provider_activity_id: activity.providerActivityId,
      sport: activity.sport,
      activity_type: activity.activityType,
      title: activity.title,
      started_at: activity.startedAt,
      ended_at: activity.endedAt,
      duration_seconds: activity.durationSeconds,
      moving_duration_seconds: activity.movingDurationSeconds,
      distance_m: activity.distanceM,
      elevation_gain_m: activity.elevationGainM,
      elevation_loss_m: activity.elevationLossM,
      avg_heart_rate: activity.avgHeartRate,
      max_heart_rate: activity.maxHeartRate,
      avg_speed_mps: activity.avgSpeedMps,
      max_speed_mps: activity.maxSpeedMps,
      avg_pace_sec_per_km: activity.avgPaceSecPerKm,
      avg_cadence: activity.avgCadence,
      avg_power_w: activity.avgPowerW,
      normalized_power_w: activity.normalizedPowerW,
      intensity_factor: activity.intensityFactor,
      training_stress_score: activity.trainingStressScore,
      aerobic_training_effect: activity.aerobicTrainingEffect,
      anaerobic_training_effect: activity.anaerobicTrainingEffect,
      calories: activity.calories,
      steps: activity.steps,
      pool_length_m: activity.poolLengthM,
      swim_stroke_count: activity.swimStrokeCount,
      swolf: activity.swolf,
      start_latitude: activity.startLatitude,
      start_longitude: activity.startLongitude,
      has_polyline: activity.hasPolyline ?? false,
      fit_available: activity.fitAvailable ?? false,
      duplicate_of_id: duplicateOf,
      data_quality: activity.quality,
      synced_at: new Date().toISOString(),
      payload_meta: activity.meta ?? {},
    };
    if (nearDupMatchStatus) {
      payload.match_status = nearDupMatchStatus;
    }

    const { data: upserted, error } = await supabase.from("wearable_external_activities").upsert(
      payload,
      { onConflict: "user_id,provider,provider_activity_id" },
    ).select("id").maybeSingle();

    if (!error) {
      count += 1;
      if (upserted?.id && !duplicateOf) {
        await persistActivityWorkoutMatch(supabase, userId, {
          id: upserted.id,
          sport: activity.sport,
          startedAt: activity.startedAt,
          durationSeconds: activity.durationSeconds ?? null,
          distanceM: activity.distanceM ?? null,
          title: activity.title ?? null,
        });
      }
      if (upserted?.id && activity.laps?.length) {
        for (const lap of activity.laps) {
          await supabase.from("wearable_activity_laps").upsert({
            activity_id: upserted.id,
            user_id: userId,
            lap_index: lap.lapIndex,
            start_at: lap.startAt,
            duration_seconds: lap.durationSeconds,
            distance_m: lap.distanceM,
            avg_heart_rate: lap.avgHeartRate,
            max_heart_rate: lap.maxHeartRate,
            avg_pace_sec_per_km: lap.avgPaceSecPerKm,
            avg_cadence: lap.avgCadence,
            avg_power_w: lap.avgPowerW,
            elevation_gain_m: lap.elevationGainM,
          }, { onConflict: "activity_id,lap_index" });
        }
      }
    }
  }
  return count;
}

export async function upsertGarminHrv(
  supabase: SupabaseClient,
  userId: string,
  rows: unknown[],
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const hrv = normalizeGarminHrv(row as Record<string, unknown>);
    if (!hrv || hrv.overnightHrvMs == null) continue;
    const measuredAt = `${hrv.day}T08:00:00.000Z`;
    // Drop prior Garmin HRV rows for the day across methods (sleep + hrv service)
    // so Sync Now does not stack duplicate history points.
    const dayStart = `${hrv.day}T00:00:00.000Z`;
    const dayEnd = `${hrv.day}T23:59:59.999Z`;
    await supabase
      .from("health_measurements")
      .update({ deleted_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("source", "garmin")
      .in("metric_slug", ["overnight_hrv", "hrv", "hrv_status"])
      .in("method", ["garmin_hrv", "garmin_sleep", "garmin_overnight_hrv"])
      .gte("measured_at", dayStart)
      .lte("measured_at", dayEnd)
      .is("deleted_at", null);

    await replaceGarminHealthMeasurements(
      supabase,
      userId,
      ["overnight_hrv", "hrv", "hrv_status"],
      measuredAt,
      "garmin_hrv",
      [
        {
          metric_slug: "overnight_hrv",
          value: hrv.overnightHrvMs,
          unit: "ms",
          notes: hrv.status ? `HRV status: ${hrv.status}` : "",
        },
        {
          metric_slug: "hrv",
          value: hrv.overnightHrvMs,
          unit: "ms",
        },
        ...(hrv.status
          ? [{
            metric_slug: "hrv_status",
            value: null as number | null,
            value_text: hrv.status,
            unit: "text",
          }]
          : []),
      ],
    );

    // Sleep DTOs often omit overnight HRV; keep the sleep row aligned with HRV service values
    // so home / Garmin strip can show the same number athletes see in Connect.
    await supabase
      .from("wearable_sleep_sessions")
      .update({ overnight_hrv_ms: hrv.overnightHrvMs, synced_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .eq("sleep_day", hrv.day)
      .eq("is_nap", false);

    count += 1;
  }
  return count;
}

export async function upsertGarminUserMetrics(
  supabase: SupabaseClient,
  userId: string,
  rows: unknown[],
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const metrics = normalizeGarminUserMetrics(row as Record<string, unknown>);
    if (!metrics) continue;
    const measuredAt = `${metrics.day}T12:00:00.000Z`;
    const metricRows: Array<{ metric_slug: string; value: number | null; unit: string }> = [];
    if (metrics.vo2Max != null) {
      metricRows.push({ metric_slug: "vo2_max", value: metrics.vo2Max, unit: "ml/kg/min" });
    }
    if (metrics.fitnessAge != null) {
      metricRows.push({ metric_slug: "fitness_age", value: metrics.fitnessAge, unit: "years" });
    }
    if (metricRows.length) {
      await replaceGarminHealthMeasurements(
        supabase,
        userId,
        metricRows.map((row) => row.metric_slug),
        measuredAt,
        "garmin_user_metrics",
        metricRows,
      );
      count += metricRows.length;
    }
  }
  return count;
}

export async function syncGarminAccount(
  supabase: SupabaseClient,
  userId: string,
  config: GarminServerConfig,
  options: { fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<SyncResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const resolved = await resolveAccessToken(supabase, userId, config, fetchImpl, now);
  if ("error" in resolved) return { ok: false, code: resolved.error };

  const credentials = await readCredentials(supabase, userId);
  const { data: existingConnection } = await supabase
    .from("wearable_connections")
    .select("connected_at, external_athlete_id, last_sync_at")
    .eq("user_id", userId)
    .eq("provider", "garmin")
    .maybeSingle();

  // Mark syncing without clearing the last successful sync timestamp — otherwise a hung
  // pull leaves the UI spinning with no prior sync time to fall back on.
  await saveConnection(supabase, userId, {
    status: "connected",
    externalAthleteId: credentials?.garmin_user_id ?? existingConnection?.external_athlete_id ?? null,
    connectedAt: existingConnection?.connected_at ?? null,
    lastSyncAttemptAt: now.toISOString(),
    syncStatus: "syncing",
    mode: resolved.mode,
    lastError: null,
  });

  let imported = 0;
  let syncStatus = "awaiting_push";
  let details =
    "Token refreshed and backfill/push intake armed. Metrics appear when Garmin delivers authorized data.";

  try {
    if (resolved.mode === "personal") {
      // Personal API has no webhooks — Sync Now pulls official Personal endpoints.
      try {
        const pulled = await pullPersonalGarminData(resolved.accessToken, { days: 14, now, fetchImpl });
        if (pulled.garminUserId) {
          const latest = await readCredentials(supabase, userId);
          if (latest && latest.garmin_user_id !== pulled.garminUserId) {
            await supabase.from("garmin_credentials").update({
              garmin_user_id: pulled.garminUserId,
              updated_at: now.toISOString(),
            }).eq("user_id", userId);
          }
        }
        imported += await upsertGarminDailies(supabase, userId, pulled.dailies);
        imported += await upsertGarminSleeps(supabase, userId, pulled.sleeps);
        imported += await upsertGarminActivities(supabase, userId, pulled.activities);
        imported += await upsertGarminHrv(supabase, userId, pulled.hrv);
        imported += await upsertGarminUserMetrics(supabase, userId, pulled.userMetrics);
        syncStatus = "idle";
        details = `Personal API pull imported ${imported} record(s) from the last 14 days.`;
        await supabase.from("wearable_sync_jobs").upsert({
          user_id: userId,
          provider: "garmin",
          job_type: "personal_pull",
          status: "succeeded",
          idempotency_key: `personal_pull:${userId}:${now.toISOString().slice(0, 13)}`,
          payload_meta: {
            dailies: pulled.dailies.length,
            sleeps: pulled.sleeps.length,
            activities: pulled.activities.length,
            hrv: pulled.hrv.length,
            imported,
          },
          completed_at: now.toISOString(),
          attempt_count: 1,
        }, { onConflict: "provider,idempotency_key" });
      } catch (error) {
        const code = error instanceof GarminHttpError
          ? (error.status === 408 ? "sync_timeout" : `pull_http_${error.status}`)
          : "sync_failed";
        await saveConnection(supabase, userId, {
          status: "error",
          externalAthleteId: (await readCredentials(supabase, userId))?.garmin_user_id
            ?? existingConnection?.external_athlete_id
            ?? null,
          connectedAt: existingConnection?.connected_at ?? null,
          lastSyncAttemptAt: now.toISOString(),
          lastError: code,
          syncStatus: "failed",
          mode: "personal",
        });
        return { ok: false, code };
      }
    } else {
      await enqueueBackfill(supabase, userId, resolved.accessToken, fetchImpl).catch(() => undefined);
    }

    const { data: connection } = await supabase
      .from("wearable_connections")
      .select("connected_at, external_athlete_id")
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .maybeSingle();

    await saveConnection(supabase, userId, {
      status: "connected",
      externalAthleteId: connection?.external_athlete_id
        ?? (await readCredentials(supabase, userId))?.garmin_user_id
        ?? null,
      connectedAt: connection?.connected_at ?? existingConnection?.connected_at ?? now.toISOString(),
      lastSyncAt: now.toISOString(),
      lastSyncAttemptAt: now.toISOString(),
      syncStatus,
      mode: resolved.mode,
      lastError: null,
    });

    return {
      ok: true,
      code: "synced",
      details,
      imported: imported || undefined,
    };
  } catch (error) {
    // Never leave the connection stuck on "syncing" — that freezes Sync Now in the UI.
    const code = error instanceof GarminHttpError
      ? (error.status === 408 ? "sync_timeout" : `pull_http_${error.status}`)
      : "sync_failed";
    await saveConnection(supabase, userId, {
      status: "error",
      externalAthleteId: (await readCredentials(supabase, userId))?.garmin_user_id
        ?? existingConnection?.external_athlete_id
        ?? null,
      connectedAt: existingConnection?.connected_at ?? null,
      lastSyncAttemptAt: now.toISOString(),
      lastError: code,
      syncStatus: "failed",
      mode: resolved.mode,
    }).catch(() => undefined);
    return { ok: false, code };
  }
}

export async function disconnectGarminAccount(
  supabase: SupabaseClient,
  userId: string,
  config: GarminServerConfig | null,
  fetchImpl: typeof fetch = fetch,
): Promise<GarminActionResult> {
  if (config) {
    const credentials = await readCredentials(supabase, userId).catch(() => null);
    // Wellness deregistration is OAuth-only; Personal API has no registration endpoint.
    if (credentials?.mode !== "personal") {
      const resolved = await resolveAccessToken(supabase, userId, config, fetchImpl, new Date()).catch(() => null);
      if (resolved && "accessToken" in resolved) {
        await deregisterGarminUser(resolved.accessToken, fetchImpl).catch(() => undefined);
      }
    }
  }
  await supabase.from("garmin_credentials").delete().eq("user_id", userId);
  await supabase.from("wearable_connections").upsert({
    user_id: userId,
    provider: "garmin",
    status: "disconnected",
    external_athlete_id: null,
    connected_at: null,
    last_sync_at: null,
    last_error: null,
    sync_status: "idle",
    granted_scopes: [],
    capabilities: {},
  }, { onConflict: "user_id,provider" });
  await supabase.from("wearable_consents").update({
    withdrawn_at: new Date().toISOString(),
  }).eq("user_id", userId).eq("provider", "garmin").is("withdrawn_at", null);
  return { ok: true, code: "disconnected" };
}

export { resolveAccessToken };
