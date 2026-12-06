import assert from "node:assert/strict";
import test from "node:test";
import { createPkceChallenge, createPkceVerifier, decryptSecret, encryptSecret } from "./core/crypto";
import { pickPreferredMeasurement, shouldOverwrite, sourceRank } from "./core/source-priority";
import { unavailableMetric } from "./core/metric-registry";
import {
  createGarminPkceSession,
  exchangePersonalApiKey,
  garminAuthorizeUrl,
  garminRedirectUri,
  jwtExpiresInSeconds,
} from "./garmin/auth";
import { resolveGarminTokenSecret } from "./garmin/token-secret";
import { classifyMetricAvailability } from "./garmin/capabilities";
import {
  mapGarminSport,
  normalizeGarminActivity,
  normalizeGarminDaily,
  normalizeGarminHrv,
  normalizeGarminSleep,
} from "./garmin/normalization";
import {
  flattenPersonalActivity,
  flattenPersonalDaily,
  flattenPersonalHrv,
  flattenPersonalSleep,
} from "./garmin/personal";
import { toGarminWorkoutPayload, validateWorkoutForExport } from "./garmin/training";
import { matchActivityToWorkouts, prescribedVersusActual } from "./processing/activity-matching";
import { computeBaseline, relativeToBaseline } from "./processing/baselines";
import { inspectFitHeader, parseGarminActivityDetailsJson } from "./processing/fit-parser";
import { computeTamreenReadiness } from "./processing/readiness";
import {
  aggregateDailyLoads,
  crossSportInterference,
  sessionDimensionalLoad,
} from "./processing/training-load";
import { proposeDailyAdaptations } from "./integrations/adaptation";
import { nutritionFromWearables } from "./integrations/nutrition";
import { classifyLiveStatus, liveHrZone, mergeSessionTimeline } from "./integrations/live-bridge";

test("PKCE verifier and challenge are S256-compatible lengths", () => {
  const verifier = createPkceVerifier();
  assert.ok(verifier.length >= 43);
  const challenge = createPkceChallenge(verifier);
  assert.equal(challenge.length, 43);
});

test("wearable token encryption round-trips", () => {
  const secret = "test-secret-value-16";
  const cipher = encryptSecret("access-token-value", secret);
  assert.notEqual(cipher, "access-token-value");
  assert.equal(decryptSecret(cipher, secret), "access-token-value");
});

test("Garmin authorize URL uses PKCE and keeps secrets off the query", () => {
  const session = createGarminPkceSession();
  const url = new URL(garminAuthorizeUrl({
    clientId: "client-id",
    redirectUri: "https://tamreen.ai/api/garmin/callback",
    state: session.state,
    codeChallenge: session.codeChallenge,
  }));
  assert.equal(url.origin + url.pathname, "https://connect.garmin.com/oauth2Confirm");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("code_challenge"), session.codeChallenge);
  assert.equal(url.searchParams.has("client_secret"), false);
  assert.equal(garminRedirectUri("https://tamreen.ai"), "https://tamreen.ai/api/garmin/callback");
});

test("Personal API mode can derive encryption secret from the API key", () => {
  const key = "GCDC_test_personal_api_key_123456";
  const derived = resolveGarminTokenSecret(key, {});
  assert.ok(derived.length >= 16);
  assert.equal(derived, resolveGarminTokenSecret(key, {}));
  assert.equal(
    resolveGarminTokenSecret(key, { WEARABLE_TOKEN_ENCRYPTION_KEY: "explicit-secret-16chars" }),
    "explicit-secret-16chars",
  );
  assert.equal(resolveGarminTokenSecret("short", {}), "");
});

test("Personal API token exchange accepts raw JWT body", async () => {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + 3_600;
  const payload = Buffer.from(JSON.stringify({ exp, sub: "personal" })).toString("base64url");
  const jwt = `${header}.${payload}.sig`;
  const token = await exchangePersonalApiKey("test-key", async () => new Response(jwt, { status: 200 }));
  assert.equal(token.accessToken, jwt);
  assert.equal(token.refreshToken, null);
  assert.equal(token.scope, "personal");
  assert.ok((token.expiresIn ?? 0) > 3_000);
  assert.ok((jwtExpiresInSeconds(jwt) ?? 0) > 3_000);
});

test("Personal API GET times out instead of hanging Sync Now", async () => {
  const { personalAuthorizedGet, GARMIN_PERSONAL_FETCH_TIMEOUT_MS } = await import("./garmin/personal");
  assert.ok(GARMIN_PERSONAL_FETCH_TIMEOUT_MS >= 5_000);
  await assert.rejects(
    () => personalAuthorizedGet("/slow", "token", async (_url, init) => new Promise((resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        resolve(new Response("{}", { status: 200 }));
        return;
      }
      signal.addEventListener("abort", () => {
        const error = new Error("Aborted");
        error.name = "AbortError";
        reject(error);
      });
    }), { timeoutMs: 20 }),
    (error: unknown) => error instanceof Error && /timed out/i.test(error.message),
  );
});

test("Personal API flatteners map nested Connect payloads", () => {
  const daily = normalizeGarminDaily(flattenPersonalDaily({
    calendarDate: "2026-11-26",
    uuid: "day-1",
    movement: { steps: { value: 16300, distanceInMeters: 12088 }, floorsAscended: { value: 4 } },
    calories: { burnedActive: 500, burnedResting: 1800, burnedTotal: 2300 },
    heartRate: { restingValue: 52, minValue: 45, maxValue: 160 },
    intensityMinutes: { moderate: 20, vigorous: 10 },
    stress: { avgLevel: 28, maxLevel: 80 },
    bodyBattery: { chargedValue: 40, drainedValue: 50, maxValue: 90, minValue: 20, latestValue: 35 },
    respiration: { avgValue: 14 },
  }));
  assert.equal(daily?.steps, 16300);
  assert.equal(daily?.restingHeartRate, 52);
  // Garmin Intensity Minutes = moderate + 2×vigorous → 20 + 2×10 = 40
  assert.equal(daily?.intensityMinutes, 40);
  assert.equal(daily?.bodyBatteryHighest, 90);
  assert.equal(daily?.bodyBatteryCurrent, 35);
  assert.equal(daily?.activeCalories, 500);

  const sleep = normalizeGarminSleep(flattenPersonalSleep({
    id: 1795645548000,
    calendarDate: "2026-11-26",
    sleepTimeSeconds: 16740,
    deepSleepSeconds: 6900,
    lightSleepSeconds: 9000,
    remSleepSeconds: 840,
    awakeSleepSeconds: 900,
    sleepStartTimestampGMT: 1795645548000,
    sleepEndTimestampGMT: 1795663188000,
    sleepScores: { overall: { value: 54, qualifierKey: "POOR" } },
    awakeCount: 2,
    avgHeartRate: 58,
  })!);
  assert.equal(sleep?.sleepScore, 54);
  assert.equal(sleep?.durationSeconds, 16740);
  assert.equal(sleep?.deepSeconds, 6900);

  const activity = normalizeGarminActivity(flattenPersonalActivity({
    activityId: 25224518210,
    activityName: "Doha Running",
    startTimeGMT: "2026-11-27 02:00:45",
    duration: 3716.48,
    distance: 8942.69,
    averageHR: 191,
    activityType: { typeKey: "running" },
  }));
  assert.equal(activity?.sport, "running");
  assert.equal(activity?.providerActivityId, "25224518210");
  assert.ok((activity?.durationSeconds ?? 0) >= 3716);

  const hrv = normalizeGarminHrv(flattenPersonalHrv({
    calendarDate: "2026-11-24",
    lastNightAvg: 96,
    status: "BALANCED",
  }));
  assert.equal(hrv?.overnightHrvMs, 96);
  assert.equal(hrv?.status, "BALANCED");
});

test("normalize Garmin daily / sleep / activity without inventing zeros", () => {
  const daily = normalizeGarminDaily({
    calendarDate: "2026-11-28",
    steps: 8123,
    restingHeartRateInBeatsPerMinute: 52,
    bodyBatteryMostRecentValue: 71,
    moderateIntensityDurationInSeconds: 600,
    vigorousIntensityDurationInSeconds: 300,
  });
  assert.equal(daily?.steps, 8123);
  assert.equal(daily?.restingHeartRate, 52);
  assert.equal(daily?.activeCalories, null);
  assert.equal(daily?.bodyBatteryCurrent, 71);
  assert.equal(daily?.intensityMinutes, 20); // 10 + 2×5

  const sleep = normalizeGarminSleep({
    summaryId: "sleep-1",
    calendarDate: "2026-11-28",
    durationInSeconds: 25_200,
    deepSleepDurationInSeconds: 4800,
    overallSleepScore: { value: 82 },
  });
  assert.equal(sleep?.durationSeconds, 25_200);
  assert.equal(sleep?.sleepScore, 82);
  assert.equal(sleep?.overnightHrvMs, null);
  assert.equal(sleep?.isNap, false);

  const nap = normalizeGarminSleep({
    summaryId: "nap-1",
    calendarDate: "2026-11-27",
    durationInSeconds: 1440,
    remSleepInSeconds: 0,
    overallSleepScore: { value: 25 },
  });
  assert.equal(nap?.isNap, true);

  const activity = normalizeGarminActivity({
    activityId: "act-9",
    activityType: { typeKey: "trail_running" },
    startTimeInSeconds: 1700000000,
    durationInSeconds: 3600,
    distanceInMeters: 10000,
  });
  assert.equal(activity?.sport, "running");
  assert.equal(mapGarminSport("lap_swimming"), "swimming");
  assert.equal(mapGarminSport("walking"), "walking");
  assert.equal(normalizeGarminHrv({ calendarDate: "2026-11-28" })?.overnightHrvMs, null);
  assert.equal(
    normalizeGarminHrv(flattenPersonalHrv({
      hrvSummary: { calendarDate: "2026-11-28", lastNightAvg: 79, status: "UNBALANCED" },
    }))?.overnightHrvMs,
    79,
  );
});

test("unavailable metrics stay null — never display as zero", () => {
  const missing = unavailableMetric("body_battery", "unsupported_by_device");
  assert.equal(missing.value, null);
  assert.match(missing.note, /not available/i);
});

test("baselines mark early estimates as insufficient", () => {
  const baseline = computeBaseline("hrv", [
    { day: "2026-11-27", value: 40 },
    { day: "2026-11-28", value: 42 },
  ], 28, "2026-11-28");
  assert.equal(baseline.confidence, "insufficient");
  assert.equal(relativeToBaseline(30, baseline).direction, "unknown");
});

test("Tamreen readiness does not invent Garmin Training Readiness", () => {
  const result = computeTamreenReadiness({
    sleepHours: 7.5,
    sleepQuality: 4,
    sleepScore: null,
    soreness: 2,
    fatigue: 2,
    stressSubjective: 2,
    motivation: 4,
    hrv: null,
    hrvBaseline: null,
    restingHr: null,
    restingHrBaseline: null,
    bodyBattery: null,
    stressWearable: null,
    acuteLoad: 50,
    chronicLoad: 55,
    lowerBodyLoad48h: 20,
    hardEnduranceLoad48h: 15,
    illnessOrInjury: false,
    severeSymptoms: [],
    garminTrainingReadiness: null,
  });
  assert.equal(result.displayName, "Tamreen Readiness Score");
  assert.equal(result.garminTrainingReadiness, null);
  assert.ok(result.score != null);
  assert.match(result.explanation, /not Garmin Training Readiness/i);

  const empty = computeTamreenReadiness({
    sleepHours: null,
    sleepQuality: null,
    sleepScore: null,
    soreness: null,
    fatigue: null,
    stressSubjective: null,
    motivation: null,
    hrv: null,
    hrvBaseline: null,
    restingHr: null,
    restingHrBaseline: null,
    bodyBattery: null,
    stressWearable: null,
    acuteLoad: 0,
    chronicLoad: 0,
    lowerBodyLoad48h: 0,
    hardEnduranceLoad48h: 0,
    illnessOrInjury: false,
    severeSymptoms: [],
    garminTrainingReadiness: null,
  });
  // muscle/cardio still contribute from load zeros → score may exist; confidence low
  assert.ok(empty.score == null || empty.confidence !== "high");
});

test("cross-sport load dimensions do not blindly sum TSS", () => {
  const run = sessionDimensionalLoad({
    sport: "running",
    durationSeconds: 3600,
    distanceM: 10_000,
    rpe: 6,
  });
  const lift = sessionDimensionalLoad({
    sport: "strength",
    durationSeconds: 3600,
    strengthVolume: 8000,
    muscleGroups: ["quads", "glutes"],
  });
  const day = aggregateDailyLoads("2026-11-28", [run, lift], []);
  assert.ok(day.mechanicalImpact > 0);
  assert.ok(day.muscular > 0);
  assert.ok(crossSportInterference(day.sportBreakdown).length >= 1);
});

test("activity matching auto vs ambiguous", () => {
  const activity = {
    id: "a1",
    sport: "running",
    startedAt: "2026-11-28T06:00:00.000Z",
    durationSeconds: 3600,
    distanceM: 10000,
    title: "Run",
  };
  const auto = matchActivityToWorkouts(activity, [{
    id: "w1",
    sport: "running",
    scheduledDate: "2026-11-28",
    title: "Easy run",
    durationMin: 60,
    distanceM: 10000,
    status: "planned",
  }]);
  assert.equal(auto.status, "auto");

  const ambiguous = matchActivityToWorkouts(activity, [
    {
      id: "w1",
      sport: "running",
      scheduledDate: "2026-11-28",
      title: "Easy run",
      durationMin: 55,
      distanceM: 9000,
      status: "planned",
    },
    {
      id: "w2",
      sport: "running",
      scheduledDate: "2026-11-28",
      title: "Other run",
      durationMin: 65,
      distanceM: 11000,
      status: "planned",
    },
  ]);
  assert.ok(ambiguous.status === "ambiguous" || ambiguous.status === "auto");

  const cardioVsStrength = matchActivityToWorkouts({
    id: "a2",
    sport: "other",
    startedAt: "2026-11-28T06:00:00.000Z",
    durationSeconds: 2400,
    distanceM: null,
    title: "Cardio",
  }, [{
    id: "w3",
    sport: "bodybuilding",
    scheduledDate: "2026-11-28",
    title: "Lift",
    durationMin: 40,
    status: "planned",
  }]);
  assert.equal(cardioVsStrength.status, "unmatched");

  const pv = prescribedVersusActual({
    plannedDurationMin: 60,
    actualDurationSeconds: 1800,
    plannedDistanceM: 10000,
    actualDistanceM: 5000,
  });
  assert.equal(pv.completion, "partial");
});

test("workout export validation and conversion", () => {
  const invalid = validateWorkoutForExport({
    id: "1",
    title: "",
    sport: "running",
    segments: [],
  });
  assert.equal(invalid.ok, false);

  const payload = toGarminWorkoutPayload({
    id: "1",
    title: "Intervals",
    sport: "running",
    segments: [
      { type: "warmup", durationSeconds: 600 },
      { type: "work", durationSeconds: 180, targetHrZone: 4 },
      { type: "cooldown", durationSeconds: 600 },
    ],
  });
  assert.equal(payload.sport, "RUNNING");
  assert.equal(payload.steps.length, 3);
});

test("FIT header inspection and JSON details parsing", () => {
  const bad = inspectFitHeader(new Uint8Array([1, 2, 3]));
  assert.equal(bad.ok, false);
  const header = new Uint8Array(14);
  header[0] = 14;
  header[8] = ".".charCodeAt(0);
  header[9] = "F".charCodeAt(0);
  header[10] = "I".charCodeAt(0);
  header[11] = "T".charCodeAt(0);
  assert.equal(inspectFitHeader(header).ok, true);

  const details = parseGarminActivityDetailsJson({
    summary: { durationInSeconds: 100, distanceInMeters: 400 },
    samples: [{ heartRate: 140, startTime: 1700000000 }],
    laps: [{ durationInSeconds: 100, distanceInMeters: 400 }],
  });
  assert.equal(details.ok, true);
  assert.equal(details.records?.length, 1);
});

test("source priority keeps subjective manual authoritative", () => {
  assert.ok(sourceRank("fatigue", "manual") > sourceRank("fatigue", "garmin"));
  assert.equal(
    shouldOverwrite({
      metricSlug: "fatigue",
      existing: { source: "manual", measuredAt: "2026-11-28T08:00:00Z", value: 2 },
      incoming: { source: "garmin", measuredAt: "2026-11-28T09:00:00Z", value: 50 },
    }),
    false,
  );
  const preferred = pickPreferredMeasurement("resting_hr", [
    { source: "manual", measuredAt: "2026-11-27T08:00:00Z", value: 60 },
    { source: "garmin", measuredAt: "2026-11-28T08:00:00Z", value: 52 },
  ]);
  assert.equal(preferred?.source, "garmin");
});

test("adaptation cooldown and poor recovery swap", () => {
  const proposals = proposeDailyAdaptations({
    readiness: {
      score: 35,
      category: "rest",
      confidence: "high",
      trainRecommendation: "rest",
      positiveFactors: [],
      negativeFactors: [{ label: "Sleep", detail: "Low", source: "mixed" }],
      contributingMetrics: [],
      explanation: "Poor recovery",
      calculationVersion: "tamreen_v1",
      displayName: "Tamreen Readiness Score",
      garminTrainingReadiness: null,
    },
    todaySportBreakdown: {},
    upcoming: [{
      id: "w1",
      title: "Threshold run",
      sport: "running",
      scheduledDate: "2026-11-29",
      durationMin: 50,
      intensity: "threshold",
    }],
    unplannedActivityToday: false,
    missedYesterday: false,
    autoAcceptRoutine: false,
  });
  assert.equal(proposals[0]?.kind, "swap_recovery");
  assert.equal(proposals[0]?.requiresReview, true);
});

test("nutrition avoids inventing sweat losses and flags estimate limits", () => {
  const targets = nutritionFromWearables({
    weightKg: 70,
    heightCm: 175,
    ageYears: 30,
    sex: "male",
    dayType: "training",
    primaryGoal: "endurance",
  }, {
    activeCalories: 900,
    longEnduranceDay: true,
  });
  assert.ok(targets.carbsG > 0);
  assert.ok(targets.limitations.some((l) => /estimate/i.test(l)));
});

test("nutrition does not double-count session calories already inside active calories", () => {
  const withGuard = nutritionFromWearables({
    weightKg: 70,
    heightCm: 175,
    ageYears: 30,
    sex: "male",
    dayType: "training",
    primaryGoal: "endurance",
    completedExerciseKcal: 400,
  }, {
    activeCalories: 900,
    completedExerciseKcal: 400,
  });
  const withoutGuard = nutritionFromWearables({
    weightKg: 70,
    heightCm: 175,
    ageYears: 30,
    sex: "male",
    dayType: "training",
    primaryGoal: "endurance",
    completedExerciseKcal: 400,
  }, {
    completedExerciseKcal: 400,
  });
  assert.ok(withGuard.exerciseKcal < withoutGuard.exerciseKcal);
  assert.equal(withGuard.exerciseKcal, 0);
});

test("live status never claims Live without fresh samples", () => {
  assert.equal(classifyLiveStatus({ streaming: false, lastSampleAt: null }), "disconnected");
  assert.equal(classifyLiveStatus({
    streaming: true,
    lastSampleAt: new Date().toISOString(),
  }), "live");
  assert.equal(liveHrZone(160, 190), 4);
  const timeline = mergeSessionTimeline(
    [{ at: "2026-11-28T10:00:00Z", source: "camera", kind: "rep", payload: { n: 1 } }],
    [{ metric: "heart_rate", value: 140, unit: "bpm", observedAt: "2026-11-28T10:00:01Z", quality: "high" }],
  );
  assert.equal(timeline.length, 2);
});

test("capability classification distinguishes missing permission vs device", () => {
  assert.equal(classifyMetricAvailability({
    received: false,
    permissionOk: false,
    deviceSupports: null,
    integrationSupports: true,
    derived: false,
    manual: false,
    syncedOnce: true,
  }), "permission_required");
  assert.equal(classifyMetricAvailability({
    received: false,
    permissionOk: true,
    deviceSupports: false,
    integrationSupports: true,
    derived: false,
    manual: false,
    syncedOnce: true,
  }), "unsupported_by_device");
});
