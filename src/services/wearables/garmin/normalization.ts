/**
 * Normalize Garmin Health / Activity JSON into wearable-agnostic records.
 * Field names follow Garmin Wellness / Activity push payload conventions.
 * Missing proprietary metrics stay null — never coerced to zero.
 */

import type {
  NormalizedDailySummary,
  NormalizedExternalActivity,
  NormalizedSleepSession,
} from "../core/types";

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function int(value: unknown): number | null {
  const n = num(value);
  return n == null ? null : Math.round(n);
}

function str(value: unknown): string | null {
  if (value == null) return null;
  const s = String(value).trim();
  return s || null;
}

function isoDay(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = Date.parse(s);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString().slice(0, 10);
}

function isoInstant(value: unknown): string | null {
  const s = str(value);
  if (!s) return null;
  const parsed = Date.parse(s);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function mapGarminSport(activityType: string | null | undefined): NormalizedExternalActivity["sport"] {
  const t = (activityType ?? "").toLowerCase();
  if (!t) return "other";
  if (/(run|trail_run|treadmill|track)/.test(t)) return "running";
  if (/(cycl|bike|biking|indoor_cycling|virtual_ride)/.test(t)) return "cycling";
  if (/(swim|open_water|lap_swimming|pool)/.test(t)) return "swimming";
  if (/(strength|weight|gym|hiit|functional|cross.?train|pilates|yoga|mobility)/.test(t)) return "strength";
  if (/(walk|hiking|hike|casual_walking|speed_walking)/.test(t)) return "walking";
  return "other";
}

/** Garmin Intensity Minutes = moderate + 2 × vigorous. */
export function garminIntensityMinutes(moderate: number | null, vigorous: number | null): number | null {
  if (moderate == null && vigorous == null) return null;
  const m = moderate ?? 0;
  const v = vigorous ?? 0;
  if (!Number.isFinite(m) || !Number.isFinite(v)) return null;
  return Math.round(m + 2 * v);
}

export function normalizeGarminDaily(raw: Record<string, unknown>): NormalizedDailySummary | null {
  const day =
    isoDay(raw.calendarDate)
    ?? isoDay(raw.summaryDate)
    ?? isoDay(raw.day)
    ?? isoDay(raw.startTimeInSeconds != null ? new Date(Number(raw.startTimeInSeconds) * 1000).toISOString() : null);
  if (!day) return null;

  const bodyBattery = raw.bodyBattery as Record<string, unknown> | undefined;
  const hr = raw.timeOffsetHeartRateSamples as unknown;
  void hr;

  const moderateSeconds = num(raw.moderateIntensityDurationInSeconds);
  const vigorousSeconds = num(raw.vigorousIntensityDurationInSeconds);
  const intensityFromSeconds = moderateSeconds != null || vigorousSeconds != null
    ? garminIntensityMinutes(
      moderateSeconds != null ? moderateSeconds / 60 : null,
      vigorousSeconds != null ? vigorousSeconds / 60 : null,
    )
    : null;

  const bodyBatteryCurrent = int(
    bodyBattery?.latest
    ?? bodyBattery?.mostRecent
    ?? raw.bodyBatteryMostRecentValue
    ?? raw.bodyBatteryCurrent
    ?? raw.latestValue,
  );
  const bodyBatteryHighest = int(
    bodyBattery?.highest
    ?? raw.bodyBatteryHighestValue
    ?? raw.maxValue
    ?? bodyBatteryCurrent,
  );
  const bodyBatteryLowest = int(bodyBattery?.lowest ?? raw.bodyBatteryLowestValue ?? raw.minValue);

  return {
    provider: "garmin",
    summaryDay: day,
    timezoneOffset: str(raw.timeOffset) ?? str(raw.timezoneOffset),
    steps: int(raw.steps ?? raw.totalSteps),
    distanceM: num(raw.distanceInMeters ?? raw.distance),
    activeMinutes: int(raw.activeTimeInSeconds != null ? Number(raw.activeTimeInSeconds) / 60 : raw.activeMinutes),
    intensityMinutes: intensityFromSeconds ?? int(raw.intensityMinutes),
    sedentarySeconds: int(raw.sedentarySeconds ?? raw.sedentaryDurationInSeconds),
    floorsClimbed: num(raw.floorsClimbed ?? raw.floors),
    elevationGainM: num(raw.elevationGainInMeters ?? raw.elevationGain),
    activeCalories: num(raw.activeKilocalories ?? raw.activeCalories),
    bmrCalories: num(raw.bmrKilocalories ?? raw.bmrCalories),
    totalCalories: num(raw.totalKilocalories ?? raw.calories),
    restingHeartRate: int(raw.restingHeartRateInBeatsPerMinute ?? raw.restingHeartRate),
    minHeartRate: int(raw.minHeartRateInBeatsPerMinute ?? raw.minHeartRate),
    maxHeartRate: int(raw.maxHeartRateInBeatsPerMinute ?? raw.maxHeartRate),
    avgHeartRate: int(raw.averageHeartRateInBeatsPerMinute ?? raw.averageHeartRate),
    bodyBatteryCharged: int(bodyBattery?.charged ?? raw.bodyBatteryChargedValue ?? raw.chargedValue),
    bodyBatteryDrained: int(bodyBattery?.drained ?? raw.bodyBatteryDrainedValue ?? raw.drainedValue),
    bodyBatteryHighest,
    bodyBatteryLowest,
    bodyBatteryCurrent: bodyBatteryCurrent ?? bodyBatteryHighest,
    stressAvg: num(raw.averageStressLevel ?? raw.stressAvg),
    stressMax: num(raw.maxStressLevel ?? raw.stressMax),
    spo2Avg: num(raw.averageSpo2 ?? raw.spo2Average),
    respirationAvg: num(raw.avgWakingRespirationValue ?? raw.averageRespiration),
    providerSummaryId: str(raw.summaryId ?? raw.id),
    quality: "medium",
    meta: {
      startTimeInSeconds: raw.startTimeInSeconds ?? null,
      durationInSeconds: raw.durationInSeconds ?? null,
      bodyBatteryCurrent: bodyBatteryCurrent ?? bodyBatteryHighest,
    },
  };
}

export function normalizeGarminSleep(raw: Record<string, unknown>): NormalizedSleepSession | null {
  const providerSleepId = str(raw.summaryId ?? raw.id ?? raw.sleepId);
  if (!providerSleepId) return null;
  const startAt = isoInstant(
    raw.startTimeInSeconds != null
      ? new Date(Number(raw.startTimeInSeconds) * 1000).toISOString()
      : raw.startTime,
  );
  const durationSeconds = int(raw.durationInSeconds ?? raw.duration);
  const endAt = startAt && durationSeconds != null
    ? new Date(Date.parse(startAt) + durationSeconds * 1000).toISOString()
    : isoInstant(raw.endTime);
  const sleepDay =
    isoDay(raw.calendarDate)
    ?? isoDay(raw.sleepDate)
    ?? (startAt ? startAt.slice(0, 10) : null);
  if (!sleepDay) return null;

  const levels = (raw.sleepLevelsMap ?? raw.sleepScores ?? {}) as Record<string, unknown>;
  void levels;

  const napSeconds = int(raw.napTimeSeconds ?? raw.napDurationInSeconds);
  const explicitNap = Boolean(raw.nap ?? raw.isNap)
    || (napSeconds != null && napSeconds > 0 && (durationSeconds == null || durationSeconds <= napSeconds + 60));
  // Short fragments (< 90 min) with almost no REM are almost always naps / aborted sleeps.
  const shortFragmentNap = durationSeconds != null
    && durationSeconds > 0
    && durationSeconds < 90 * 60
    && (int(raw.remSleepInSeconds ?? raw.remSleepSeconds) ?? 0) === 0;

  return {
    provider: "garmin",
    providerSleepId,
    sleepDay,
    startAt,
    endAt,
    durationSeconds,
    deepSeconds: int(raw.deepSleepDurationInSeconds ?? raw.deepSleepSeconds),
    lightSeconds: int(raw.lightSleepDurationInSeconds ?? raw.lightSleepSeconds),
    remSeconds: int(raw.remSleepInSeconds ?? raw.remSleepSeconds),
    awakeSeconds: int(raw.awakeDurationInSeconds ?? raw.awakeSeconds),
    sleepScore: num(
      (raw.overallSleepScore && typeof raw.overallSleepScore === "object"
        ? (raw.overallSleepScore as { value?: unknown }).value
        : null)
      ?? raw.sleepScore
      ?? raw.score,
    ),
    interruptions: int(raw.awakeCount ?? raw.interruptions),
    averageRespiration: num(raw.averageRespirationValue ?? raw.averageRespiration),
    averageSpo2: num(raw.averageSpO2Value ?? raw.averageSpo2),
    averageStress: num(raw.averageStressLevel ?? raw.averageStress),
    averageHeartRate: int(raw.averageHeartRate ?? raw.avgHeartRate),
    overnightHrvMs: num(raw.avgOvernightHrv ?? raw.hrv ?? raw.lastNightAvg),
    isNap: explicitNap || shortFragmentNap,
    quality: "medium",
    meta: {
      validation: raw.validation ?? null,
      unmeasurableSleep: raw.unmeasurableSleep ?? null,
    },
  };
}

export function normalizeGarminActivity(raw: Record<string, unknown>): NormalizedExternalActivity | null {
  const providerActivityId = str(raw.activityId ?? raw.summaryId ?? raw.id);
  if (!providerActivityId) return null;
  const activityType =
    str((raw.activityType as { typeKey?: string } | undefined)?.typeKey)
    ?? str(raw.activityType)
    ?? str(raw.type)
    ?? "other";
  const startedAt = isoInstant(
    raw.startTimeInSeconds != null
      ? new Date(Number(raw.startTimeInSeconds) * 1000).toISOString()
      : raw.startTimeGMT ?? raw.startTimeLocal ?? raw.startTime,
  );
  if (!startedAt) return null;

  const durationSeconds = int(raw.durationInSeconds ?? raw.elapsedDuration ?? raw.duration);
  const distanceM = num(raw.distanceInMeters ?? raw.distance);
  const moving = int(raw.movingDurationInSeconds ?? raw.movingDuration);
  const avgSpeed = num(raw.averageSpeedInMetersPerSecond ?? raw.averageSpeed);
  let avgPace: number | null = null;
  if (avgSpeed && avgSpeed > 0) avgPace = 1000 / avgSpeed;
  else if (distanceM && durationSeconds && distanceM > 0) avgPace = (durationSeconds / distanceM) * 1000;

  return {
    provider: "garmin",
    providerActivityId,
    sport: mapGarminSport(activityType),
    activityType,
    title: str(raw.activityName ?? raw.name ?? activityType),
    startedAt,
    endedAt: durationSeconds != null
      ? new Date(Date.parse(startedAt) + durationSeconds * 1000).toISOString()
      : null,
    durationSeconds,
    movingDurationSeconds: moving,
    distanceM,
    elevationGainM: num(raw.elevationGainInMeters ?? raw.elevationGain),
    elevationLossM: num(raw.elevationLossInMeters ?? raw.elevationLoss),
    avgHeartRate: int(raw.averageHeartRateInBeatsPerMinute ?? raw.averageHR ?? raw.averageHeartRate),
    maxHeartRate: int(raw.maxHeartRateInBeatsPerMinute ?? raw.maxHR ?? raw.maxHeartRate),
    avgSpeedMps: avgSpeed,
    maxSpeedMps: num(raw.maxSpeedInMetersPerSecond ?? raw.maxSpeed),
    avgPaceSecPerKm: avgPace,
    avgCadence: num(raw.averageRunningCadenceInStepsPerMinute ?? raw.averageBikeCadenceInRoundsPerMinute ?? raw.averageCadence),
    avgPowerW: num(raw.averagePowerInWatts ?? raw.avgPower),
    normalizedPowerW: num(raw.normalizedPowerInWatts ?? raw.normalizedPower),
    intensityFactor: num(raw.intensityFactor),
    trainingStressScore: num(raw.trainingStressScore ?? raw.tss),
    aerobicTrainingEffect: num(raw.aerobicTrainingEffect),
    anaerobicTrainingEffect: num(raw.anaerobicTrainingEffect),
    calories: num(raw.activeKilocalories ?? raw.calories),
    steps: int(raw.steps),
    poolLengthM: num(raw.poolLength ?? raw.poolLengthMetric),
    swimStrokeCount: int(raw.totalNumberOfStrokes ?? raw.strokes),
    swolf: num(raw.averageSWOLF ?? raw.swolf),
    startLatitude: num(raw.startingLatitudeInDegree ?? raw.startLatitude),
    startLongitude: num(raw.startingLongitudeInDegree ?? raw.startLongitude),
    hasPolyline: Boolean(raw.encodedPolyline ?? raw.polyline),
    fitAvailable: Boolean(raw.fitFile ?? raw.hasPolyline === false ? raw.activityId : false),
    quality: "medium",
    meta: {
      deviceName: raw.deviceName ?? null,
      isParent: raw.isParent ?? null,
      parentSummaryId: raw.parentSummaryId ?? null,
    },
  };
}

export function normalizeGarminHrv(raw: Record<string, unknown>): {
  day: string;
  overnightHrvMs: number | null;
  status: string | null;
  providerId: string | null;
} | null {
  const day = isoDay(raw.calendarDate ?? raw.summaryDate ?? raw.day);
  if (!day) return null;
  return {
    day,
    overnightHrvMs: num(raw.lastNightAvg ?? raw.hrvValue ?? raw.averageHrv ?? raw.weeklyAvg),
    status: str(raw.status ?? raw.hrvStatus),
    providerId: str(raw.summaryId ?? raw.id),
  };
}

export function normalizeGarminUserMetrics(raw: Record<string, unknown>): {
  day: string;
  vo2Max: number | null;
  fitnessAge: number | null;
} | null {
  const day = isoDay(raw.calendarDate ?? raw.summaryDate ?? raw.day) ?? new Date().toISOString().slice(0, 10);
  return {
    day,
    vo2Max: num(raw.vo2Max ?? raw.vo2MaxValue),
    fitnessAge: int(raw.fitnessAge),
  };
}
