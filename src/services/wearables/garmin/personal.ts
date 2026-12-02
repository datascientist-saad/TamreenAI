/**
 * Garmin Connect Personal API (own account only).
 * Base URL and paths match the official garmin/connect-personal-api-python SDK.
 * https://personal.connectapi.garmin.com
 */

import { GarminHttpError } from "./auth";
import { garminIntensityMinutes } from "./normalization";

export const GARMIN_PERSONAL_BASE_URL = "https://personal.connectapi.garmin.com";

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function daysAgo(n: number, now: Date): string {
  const d = new Date(now.getTime());
  d.setUTCDate(d.getUTCDate() - n);
  return isoDay(d);
}

/** Abort hung Garmin Personal API calls so Sync Now cannot spin forever. */
export const GARMIN_PERSONAL_FETCH_TIMEOUT_MS = 20_000;

export async function personalAuthorizedGet(
  path: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
  options: { timeoutMs?: number } = {},
): Promise<unknown> {
  const url = path.startsWith("http") ? path : `${GARMIN_PERSONAL_BASE_URL}${path}`;
  const timeoutMs = options.timeoutMs ?? GARMIN_PERSONAL_FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: controller.signal,
    });
    if (response.status === 204) return null;
    if (!response.ok) {
      throw new GarminHttpError(response.status, `Garmin Personal GET ${path} failed (${response.status}).`);
    }
    const text = await response.text();
    if (!text) return null;
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new GarminHttpError(408, `Garmin Personal GET ${path} timed out after ${timeoutMs}ms.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nestedNum(...values: unknown[]): number | null {
  for (const value of values) {
    if (value == null || value === "") continue;
    if (typeof value === "object" && value !== null && "value" in value) {
      const n = Number((value as { value: unknown }).value);
      if (Number.isFinite(n)) return n;
      continue;
    }
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** Flatten Personal `dailysummaries` row into wellness-like fields for normalizeGarminDaily. */
export function flattenPersonalDaily(raw: Record<string, unknown>): Record<string, unknown> {
  const movement = asRecord(raw.movement) ?? {};
  const steps = asRecord(movement.steps) ?? {};
  const floors = asRecord(movement.floorsAscended) ?? {};
  const calories = asRecord(raw.calories) ?? {};
  const heartRate = asRecord(raw.heartRate) ?? {};
  const intensity = asRecord(raw.intensityMinutes) ?? {};
  const stress = asRecord(raw.stress) ?? {};
  const bodyBattery = asRecord(raw.bodyBattery) ?? {};
  const respiration = asRecord(raw.respiration) ?? {};
  const pulseOx = asRecord(raw.pulseOx) ?? {};

  const moderate = nestedNum(intensity.moderate, intensity.moderateMinutes);
  const vigorous = nestedNum(intensity.vigorous, intensity.vigorousMinutes);
  // Prefer an explicit total when Garmin already applied the ×2 vigorous rule.
  const intensityTotal = nestedNum(intensity.total, intensity.value, raw.intensityMinutes);

  return {
    calendarDate: raw.calendarDate,
    summaryId: raw.uuid ?? raw.userProfilePk,
    steps: nestedNum(steps.value, raw.steps),
    distanceInMeters: nestedNum(steps.distanceInMeters, raw.distanceInMeters),
    floorsClimbed: nestedNum(floors.value),
    activeKilocalories: nestedNum(calories.burnedActive),
    bmrKilocalories: nestedNum(calories.burnedResting),
    totalKilocalories: nestedNum(calories.burnedTotal),
    restingHeartRateInBeatsPerMinute: nestedNum(heartRate.restingValue),
    minHeartRateInBeatsPerMinute: nestedNum(heartRate.minValue),
    maxHeartRateInBeatsPerMinute: nestedNum(heartRate.maxValue),
    // Personal intensity fields are minutes. Garmin Connect total = moderate + 2×vigorous.
    intensityMinutes: intensityTotal ?? garminIntensityMinutes(moderate, vigorous),
    averageStressLevel: nestedNum(stress.avgLevel),
    maxStressLevel: nestedNum(stress.maxLevel),
    bodyBatteryChargedValue: nestedNum(bodyBattery.chargedValue),
    bodyBatteryDrainedValue: nestedNum(bodyBattery.drainedValue),
    bodyBatteryHighestValue: nestedNum(bodyBattery.maxValue),
    bodyBatteryLowestValue: nestedNum(bodyBattery.minValue),
    bodyBatteryMostRecentValue: nestedNum(bodyBattery.latestValue, bodyBattery.mostRecentValue),
    avgWakingRespirationValue: nestedNum(respiration.avgValue),
    averageSpo2: nestedNum(pulseOx.avgValue, pulseOx.averageSpO2),
  };
}

/** Flatten Personal dailySleep payload for normalizeGarminSleep. */
export function flattenPersonalSleep(raw: Record<string, unknown>): Record<string, unknown> | null {
  const dto = asRecord(raw.dailySleepDTO) ?? raw;
  const calendarDate = dto.calendarDate ?? raw.calendarDate;
  const id = dto.id ?? raw.id;
  if (calendarDate == null && id == null) return null;
  if (dto.sleepTimeSeconds == null && dto.deepSleepSeconds == null && id == null) return null;

  const startMs = nestedNum(dto.sleepStartTimestampGMT, dto.sleepStartTimestampLocal);
  const endMs = nestedNum(dto.sleepEndTimestampGMT, dto.sleepEndTimestampLocal);
  const scores = asRecord(dto.sleepScores) ?? asRecord(raw.sleepScores);
  const overall = scores ? asRecord(scores.overall) : null;
  const napTimeSeconds = nestedNum(dto.napTimeSeconds, raw.napTimeSeconds);
  const sleepTimeSeconds = nestedNum(dto.sleepTimeSeconds, raw.sleepTimeSeconds);

  return {
    summaryId: id != null ? String(id) : `sleep:${calendarDate}`,
    calendarDate,
    startTimeInSeconds: startMs != null ? Math.floor(startMs / 1000) : null,
    endTime: endMs != null ? new Date(endMs).toISOString() : null,
    durationInSeconds: sleepTimeSeconds ?? napTimeSeconds,
    deepSleepDurationInSeconds: nestedNum(dto.deepSleepSeconds),
    lightSleepDurationInSeconds: nestedNum(dto.lightSleepSeconds),
    remSleepInSeconds: nestedNum(dto.remSleepSeconds),
    awakeDurationInSeconds: nestedNum(dto.awakeSleepSeconds),
    overallSleepScore: overall ?? dto.overallSleepScore,
    awakeCount: nestedNum(dto.awakeCount, raw.awakeCount),
    averageRespirationValue: nestedNum(dto.averageRespirationValue, raw.averageRespirationValue),
    averageSpO2Value: nestedNum(dto.averageSpO2Value, raw.averageSpO2Value),
    averageStressLevel: nestedNum(dto.avgSleepStress, raw.avgSleepStress),
    averageHeartRate: nestedNum(dto.avgHeartRate, raw.avgHeartRate),
    avgOvernightHrv: nestedNum(dto.avgOvernightHrv, raw.avgOvernightHrv),
    napTimeSeconds,
    nap: Boolean(dto.nap ?? raw.nap)
      || (napTimeSeconds != null && napTimeSeconds > 0 && (sleepTimeSeconds == null || sleepTimeSeconds <= napTimeSeconds + 60)),
  };
}

/** Flatten Personal activity search row for normalizeGarminActivity. */
export function flattenPersonalActivity(raw: Record<string, unknown>): Record<string, unknown> {
  const startGmt = typeof raw.startTimeGMT === "string"
    ? raw.startTimeGMT.replace(" ", "T") + (raw.startTimeGMT.includes("Z") ? "" : "Z")
    : null;
  const startLocal = typeof raw.startTimeLocal === "string"
    ? raw.startTimeLocal.replace(" ", "T")
    : null;
  const beginMs = nestedNum(raw.beginTimestamp);

  return {
    ...raw,
    activityId: raw.activityId,
    activityName: raw.activityName,
    activityType: raw.activityType,
    startTimeGMT: startGmt,
    startTimeLocal: startLocal,
    startTimeInSeconds: beginMs != null ? Math.floor(beginMs / 1000) : undefined,
    durationInSeconds: nestedNum(raw.duration, raw.elapsedDuration),
    movingDurationInSeconds: nestedNum(raw.movingDuration),
    distanceInMeters: nestedNum(raw.distance),
    elevationGainInMeters: nestedNum(raw.elevationGain),
    elevationLossInMeters: nestedNum(raw.elevationLoss),
    averageSpeedInMetersPerSecond: nestedNum(raw.averageSpeed),
    maxSpeedInMetersPerSecond: nestedNum(raw.maxSpeed),
    averageHeartRateInBeatsPerMinute: nestedNum(raw.averageHR, raw.averageHeartRate),
    maxHeartRateInBeatsPerMinute: nestedNum(raw.maxHR, raw.maxHeartRate),
    averagePowerInWatts: nestedNum(raw.avgPower),
    activeKilocalories: nestedNum(raw.calories),
    startingLatitudeInDegree: nestedNum(raw.startLatitude),
    startingLongitudeInDegree: nestedNum(raw.startLongitude),
    steps: nestedNum(raw.steps),
  };
}

export function flattenPersonalHrv(raw: Record<string, unknown>): Record<string, unknown> {
  const summary = asRecord(raw.hrvSummary) ?? raw;
  const calendarDate = summary.calendarDate ?? raw.calendarDate;
  return {
    calendarDate,
    lastNightAvg: nestedNum(summary.lastNightAvg, raw.lastNightAvg),
    weeklyAvg: nestedNum(summary.weeklyAvg, raw.weeklyAvg),
    status: summary.status ?? raw.status,
    summaryId: calendarDate != null ? `hrv:${calendarDate}` : null,
  };
}

export function flattenPersonalVo2(raw: Record<string, unknown>): Record<string, unknown> | null {
  const generic = asRecord(raw.generic) ?? (raw.calendarDate != null ? raw : null);
  if (!generic) return null;
  return {
    calendarDate: generic.calendarDate,
    vo2Max: nestedNum(generic.vo2MaxValue, generic.vo2MaxPreciseValue, generic.vo2Max),
    fitnessAge: nestedNum(generic.fitnessAge),
  };
}

export interface PersonalPullBundle {
  dailies: Record<string, unknown>[];
  sleeps: Record<string, unknown>[];
  activities: Record<string, unknown>[];
  hrv: Record<string, unknown>[];
  userMetrics: Record<string, unknown>[];
  garminUserId: string | null;
}

/**
 * Pull a recent window from Personal Connect API endpoints.
 * Defaults to the last 14 calendar days (inclusive).
 */
export async function pullPersonalGarminData(
  accessToken: string,
  options: { days?: number; now?: Date; fetchImpl?: typeof fetch } = {},
): Promise<PersonalPullBundle> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const days = options.days ?? 14;
  const end = isoDay(now);
  const start = daysAgo(Math.max(1, days) - 1, now);

  const bundle: PersonalPullBundle = {
    dailies: [],
    sleeps: [],
    activities: [],
    hrv: [],
    userMetrics: [],
    garminUserId: null,
  };

  const get = (path: string) => personalAuthorizedGet(path, accessToken, fetchImpl);

  const [dailiesRaw, sleepSumRaw, activitiesRaw, hrvRaw, vo2Raw] = await Promise.all([
    get(`/usersummary-service/v2/dailysummaries?startDate=${start}&endDate=${end}`).catch(() => null),
    get(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${start}&endDate=${end}`).catch(() => null),
    get(`/activitylist-service/activities/search/activities?start=0&limit=100&startDate=${start}&endDate=${end}`).catch(() => null),
    get(`/hrv-service/hrv/daily/${start}/${end}`).catch(() => null),
    get(`/metrics-service/metrics/maxmet/daily/${start}/${end}`).catch(() => null),
  ]);

  const dailyList = Array.isArray(asRecord(dailiesRaw)?.data)
    ? (asRecord(dailiesRaw)!.data as unknown[])
    : Array.isArray(dailiesRaw) ? dailiesRaw : [];
  for (const row of dailyList) {
    const rec = asRecord(row);
    if (!rec?.calendarDate) continue;
    bundle.dailies.push(flattenPersonalDaily(rec));
  }

  // Summaries are lighter; fetch full dailySleep for days that have a real sleep id.
  const sleepSummaries = Array.isArray(sleepSumRaw) ? sleepSumRaw : [];
  const sleepDays = new Set<string>();
  for (const row of sleepSummaries) {
    const rec = asRecord(row);
    const day = rec?.calendarDate != null ? String(rec.calendarDate) : null;
    if (day && rec?.id != null) sleepDays.add(day);
  }
  // Always try the last few nights even if summary list is sparse.
  for (let i = 0; i < Math.min(days, 14); i += 1) {
    sleepDays.add(daysAgo(i, now));
  }

  const sleepResults = await Promise.all(
    [...sleepDays].map(async (day) => {
      const raw = await get(`/sleep-service/sleep/dailySleep?date=${day}`).catch(() => null);
      const rec = asRecord(raw);
      if (!rec) return null;
      return flattenPersonalSleep(rec);
    }),
  );
  for (const sleep of sleepResults) {
    if (sleep) bundle.sleeps.push(sleep);
  }

  const activityList = Array.isArray(activitiesRaw) ? activitiesRaw : [];
  for (const row of activityList) {
    const rec = asRecord(row);
    if (!rec) continue;
    bundle.activities.push(flattenPersonalActivity(rec));
  }

  const hrvList = Array.isArray(asRecord(hrvRaw)?.hrvSummaries)
    ? (asRecord(hrvRaw)!.hrvSummaries as unknown[])
    : Array.isArray(hrvRaw) ? hrvRaw : [];
  for (const row of hrvList) {
    const rec = asRecord(row);
    if (!rec?.calendarDate) continue;
    bundle.hrv.push(flattenPersonalHrv(rec));
  }
  const profilePk = asRecord(hrvRaw)?.userProfilePk;
  if (profilePk != null) bundle.garminUserId = String(profilePk);

  const vo2List = Array.isArray(vo2Raw) ? vo2Raw : [];
  for (const row of vo2List) {
    const rec = asRecord(row);
    if (!rec) continue;
    const flat = flattenPersonalVo2(rec);
    if (flat) bundle.userMetrics.push(flat);
  }

  return bundle;
}
