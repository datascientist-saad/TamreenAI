import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatClock, todayInTimeZone } from "@/lib/utils";
import { stravaServerConfig } from "@/services/wearables/strava-config";
import { loadStravaSnapshot } from "@/services/wearables/strava-load";
import { loadStravaFeed } from "@/services/wearables/strava-sync";
import type { StravaActivity, StravaActivityStats } from "@/services/wearables/strava";
import {
  SOURCE_COLORS,
  SPORT_CONFIG,
  fmtDistance,
  formatValue,
  normalizeSport,
  shiftIso,
  shortDay,
  weekKey,
} from "./format";
import type {
  ChartPoint,
  GarminActivityRow,
  GarminDailyRow,
  GarminSleepRow,
  NamedSlice,
  RecordMark,
  RecordsBoardData,
  RecordsView,
  StravaActivityRow,
} from "./types";
import { RECORDS_VIEWS } from "./types";

const RANGE_DAYS: Record<string, number> = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "180d": 180,
  "1y": 365,
};

function parseView(raw: string | undefined): RecordsView {
  return RECORDS_VIEWS.some((item) => item.id === raw) ? (raw as RecordsView) : "overview";
}

function parseRange(raw: string | undefined): string {
  return raw && raw in RANGE_DAYS ? raw : "30d";
}

function avg(values: number[]): number | null {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function maxOf(values: number[]): number | null {
  if (!values.length) return null;
  return Math.max(...values);
}

function buildWeeklyBars(
  rows: Array<{ day: string; value: number }>,
): ChartPoint[] {
  const byWeek = new Map<string, number>();
  for (const row of rows) {
    const key = weekKey(row.day);
    byWeek.set(key, (byWeek.get(key) ?? 0) + row.value);
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([label, value]) => ({
      label: shortDay(label),
      value: Math.round(value * 10) / 10,
      full: label,
    }));
}

function garminBests(activities: GarminActivityRow[]): RecordMark[] {
  const marks: RecordMark[] = [];
  const bySport = new Map<string, GarminActivityRow[]>();
  for (const activity of activities) {
    const sport = normalizeSport(activity.sport || activity.activity_type);
    const list = bySport.get(sport) ?? [];
    list.push(activity);
    bySport.set(sport, list);
  }

  for (const [sport, list] of bySport) {
    const withDistance = list.filter((row) => Number(row.distance_m ?? 0) > 0);
    const longest = withDistance.slice().sort((a, b) => Number(b.distance_m) - Number(a.distance_m))[0];
    if (longest?.distance_m) {
      marks.push({
        key: `garmin_longest_${sport}`,
        label: `Longest ${SPORT_CONFIG[sport]?.label ?? sport}`,
        value: fmtDistance(Number(longest.distance_m)),
        raw: Number(longest.distance_m) / 1000,
        unit: "km",
        kind: "garmin",
        achievedOn: longest.started_at.slice(0, 10),
        dataOrigin: "garmin",
        sport,
        source: "garmin",
      });
    }

    const withDuration = list.filter((row) => Number(row.duration_seconds ?? 0) > 0);
    const longestTime = withDuration.slice().sort((a, b) => Number(b.duration_seconds) - Number(a.duration_seconds))[0];
    if (longestTime?.duration_seconds) {
      marks.push({
        key: `garmin_duration_${sport}`,
        label: `Longest ${SPORT_CONFIG[sport]?.label ?? sport} time`,
        value: formatClock(Number(longestTime.duration_seconds)),
        raw: Number(longestTime.duration_seconds),
        unit: "seconds",
        kind: "garmin",
        achievedOn: longestTime.started_at.slice(0, 10),
        dataOrigin: "garmin",
        sport,
        source: "garmin",
      });
    }

    const withPace = list.filter((row) => Number(row.avg_pace_sec_per_km ?? 0) > 0 && sport === "running");
    const bestPace = withPace.slice().sort((a, b) => Number(a.avg_pace_sec_per_km) - Number(b.avg_pace_sec_per_km))[0];
    if (bestPace?.avg_pace_sec_per_km) {
      marks.push({
        key: `garmin_pace_${sport}`,
        label: "Best Garmin pace",
        value: `${formatClock(Number(bestPace.avg_pace_sec_per_km))}/km`,
        raw: Number(bestPace.avg_pace_sec_per_km),
        unit: "seconds_pace",
        kind: "garmin",
        achievedOn: bestPace.started_at.slice(0, 10),
        dataOrigin: "garmin",
        sport,
        source: "garmin",
      });
    }

    const withPower = list.filter((row) => Number(row.avg_power_w ?? 0) > 0);
    const bestPower = withPower.slice().sort((a, b) => Number(b.avg_power_w) - Number(a.avg_power_w))[0];
    if (bestPower?.avg_power_w) {
      marks.push({
        key: `garmin_power_${sport}`,
        label: "Best avg power",
        value: `${Math.round(Number(bestPower.avg_power_w))} W`,
        raw: Number(bestPower.avg_power_w),
        unit: "watts",
        kind: "garmin",
        achievedOn: bestPower.started_at.slice(0, 10),
        dataOrigin: "garmin",
        sport,
        source: "garmin",
      });
    }

    const withTss = list.filter((row) => Number(row.training_stress_score ?? 0) > 0);
    const bestTss = withTss.slice().sort((a, b) => Number(b.training_stress_score) - Number(a.training_stress_score))[0];
    if (bestTss?.training_stress_score) {
      marks.push({
        key: `garmin_tss_${sport}`,
        label: "Peak training stress",
        value: `${Math.round(Number(bestTss.training_stress_score))} TSS`,
        raw: Number(bestTss.training_stress_score),
        unit: "tss",
        kind: "garmin",
        achievedOn: bestTss.started_at.slice(0, 10),
        dataOrigin: "garmin",
        sport,
        source: "garmin",
      });
    }
  }

  return marks;
}

export async function loadRecordsBoard(
  supabase: SupabaseClient,
  userId: string,
  options: { view?: string; range?: string } = {},
): Promise<RecordsBoardData> {
  const view = parseView(options.view);
  const range = parseRange(options.range);
  const days = RANGE_DAYS[range];

  const [
    { data: athlete },
    { data: records },
    { data: garminConnection },
    { data: garminDailyRaw },
    { data: garminSleepRaw },
    { data: garminActivitiesRaw },
    stravaSnap,
  ] = await Promise.all([
    supabase
      .from("athlete_profiles")
      .select(
        "timezone, reported_5k_seconds, reported_10k_seconds, reported_half_seconds, reported_marathon_seconds, weekly_run_km, ftp_watts, weekly_bike_km, swim_100m_seconds, swim_400m_seconds, weekly_swim_m, squat_kg, bench_kg, deadlift_kg",
      )
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("personal_records")
      .select("id, sport, record_type, value, unit, achieved_on, data_origin")
      .eq("user_id", userId)
      .order("achieved_on", { ascending: false }),
    supabase
      .from("wearable_connections")
      .select("status, last_sync_at")
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .maybeSingle(),
    supabase
      .from("wearable_daily_summaries")
      .select(
        "summary_day, steps, distance_m, active_calories, resting_heart_rate, avg_heart_rate, max_heart_rate, body_battery_highest, body_battery_lowest, body_battery_current, stress_avg, active_minutes, intensity_minutes",
      )
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .order("summary_day", { ascending: false })
      .limit(Math.min(days + 5, 400)),
    supabase
      .from("wearable_sleep_sessions")
      .select(
        "sleep_day, duration_seconds, sleep_score, deep_seconds, light_seconds, rem_seconds, awake_seconds, overnight_hrv_ms, average_heart_rate",
      )
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .eq("is_nap", false)
      .order("sleep_day", { ascending: false })
      .limit(Math.min(days + 5, 400)),
    supabase
      .from("wearable_external_activities")
      .select(
        "id, sport, activity_type, title, started_at, duration_seconds, distance_m, avg_heart_rate, max_heart_rate, avg_pace_sec_per_km, avg_power_w, training_stress_score, calories, elevation_gain_m, match_status",
      )
      .eq("user_id", userId)
      .eq("provider", "garmin")
      .is("duplicate_of_id", null)
      .order("started_at", { ascending: false })
      .limit(250),
    loadStravaSnapshot(supabase, userId),
  ]);

  const today = todayInTimeZone(athlete?.timezone || "Asia/Qatar");
  const from = shiftIso(today, -(days - 1));
  const weekAgo = shiftIso(today, -7);

  const garminDaily = ((garminDailyRaw ?? []) as GarminDailyRow[])
    .filter((row) => row.summary_day >= from)
    .slice()
    .sort((a, b) => a.summary_day.localeCompare(b.summary_day));
  const garminSleep = ((garminSleepRaw ?? []) as GarminSleepRow[])
    .filter((row) => row.sleep_day >= from)
    .slice()
    .sort((a, b) => a.sleep_day.localeCompare(b.sleep_day));
  const garminActivities = ((garminActivitiesRaw ?? []) as GarminActivityRow[])
    .filter((row) => row.started_at.slice(0, 10) >= from);

  const stravaConfig = stravaServerConfig();
  let stravaActivities: StravaActivity[] = [];
  let stravaStats: StravaActivityStats | null = null;
  if (stravaSnap.connection.status === "connected" && stravaConfig) {
    try {
      const feed = await loadStravaFeed(supabase, userId, stravaConfig);
      stravaActivities = feed.activities.filter((row) => {
        const day = (row.start_date_local ?? row.start_date).slice(0, 10);
        return day >= from;
      });
      stravaStats = feed.stats;
    } catch {
      // non-fatal
    }
  }

  const marks: RecordMark[] = [];
  const baselineByKey = new Map<string, RecordMark>();

  function addBaseline(key: string, sport: string, label: string, seconds: number | null, unit: string, kind: "baseline" | "volume") {
    if (!seconds) return;
    const item: RecordMark = {
      key,
      label,
      sport,
      value: formatValue(seconds, unit),
      raw: seconds,
      unit,
      kind,
      source: "baseline",
      dataOrigin: "baseline",
    };
    baselineByKey.set(`${sport}::${key}`, item);
    marks.push(item);
  }

  addBaseline("5k", "running", "5K", athlete?.reported_5k_seconds ?? null, "seconds", "baseline");
  addBaseline("10k", "running", "10K", athlete?.reported_10k_seconds ?? null, "seconds", "baseline");
  addBaseline("half_marathon", "running", "Half Marathon", athlete?.reported_half_seconds ?? null, "seconds", "baseline");
  addBaseline("marathon", "running", "Marathon", athlete?.reported_marathon_seconds ?? null, "seconds", "baseline");
  addBaseline("weekly_run_km", "running", "Weekly Volume", athlete?.weekly_run_km ? Number(athlete.weekly_run_km) : null, "km", "volume");
  addBaseline("ftp", "cycling", "FTP", athlete?.ftp_watts ? Number(athlete.ftp_watts) : null, "watts", "baseline");
  addBaseline("weekly_bike_km", "cycling", "Weekly Volume", athlete?.weekly_bike_km ? Number(athlete.weekly_bike_km) : null, "km", "volume");
  addBaseline("swim_100m", "swimming", "100 m Pace", athlete?.swim_100m_seconds ?? null, "seconds", "baseline");
  addBaseline("swim_400m", "swimming", "400 m Pace", athlete?.swim_400m_seconds ?? null, "seconds", "baseline");
  addBaseline("weekly_swim_m", "swimming", "Weekly Volume", athlete?.weekly_swim_m ? Number(athlete.weekly_swim_m) : null, "m", "volume");
  addBaseline("squat", "strength", "Squat", athlete?.squat_kg ? Number(athlete.squat_kg) : null, "kg", "baseline");
  addBaseline("bench", "strength", "Bench Press", athlete?.bench_kg ? Number(athlete.bench_kg) : null, "kg", "baseline");
  addBaseline("deadlift", "strength", "Deadlift", athlete?.deadlift_kg ? Number(athlete.deadlift_kg) : null, "kg", "baseline");

  const allRecords = records ?? [];
  for (const rec of allRecords) {
    marks.push({
      key: rec.record_type,
      label: rec.record_type.replaceAll("_", " "),
      value: rec.unit.includes("second") ? formatClock(Number(rec.value)) : `${rec.value} ${rec.unit}`,
      raw: Number(rec.value),
      unit: rec.unit,
      kind: "pr",
      achievedOn: rec.achieved_on,
      dataOrigin: rec.data_origin,
      sport: rec.sport,
      source: "tamreen",
    });
  }

  const garminMarks = garminBests(garminActivities);
  marks.push(...garminMarks);

  const fresh = allRecords.filter((r) => r.achieved_on >= weekAgo);
  const prs = marks.filter((m) => m.kind === "pr" && m.dataOrigin !== "demo");
  const sports = [...new Set(marks.map((m) => m.sport))].sort((a, b) => {
    const order = ["running", "cycling", "swimming", "strength"];
    const ai = order.indexOf(a);
    const bi = order.indexOf(b);
    if (ai === -1 && bi === -1) return a.localeCompare(b);
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });

  const highlights = [
    ...prs,
    ...garminMarks,
    ...Array.from(baselineByKey.values()),
  ].slice(0, 6);

  const prTimeline: ChartPoint[] = allRecords
    .filter((row) => row.achieved_on >= from && row.data_origin !== "demo")
    .slice()
    .sort((a, b) => a.achieved_on.localeCompare(b.achieved_on))
    .map((row) => ({
      label: shortDay(row.achieved_on),
      value: Number(row.value),
      full: `${row.sport} · ${row.record_type.replaceAll("_", " ")} · ${row.achieved_on}`,
    }));

  const weeklyVolumeKm = buildWeeklyBars([
    ...garminActivities
      .filter((row) => Number(row.distance_m ?? 0) > 0)
      .map((row) => ({ day: row.started_at.slice(0, 10), value: Number(row.distance_m) / 1000 })),
    ...stravaActivities
      .filter((row) => row.distance > 0)
      .map((row) => ({
        day: (row.start_date_local ?? row.start_date).slice(0, 10),
        value: row.distance / 1000,
      })),
  ]);

  const activityDurationByWeek = buildWeeklyBars(
    garminActivities
      .filter((row) => Number(row.duration_seconds ?? 0) > 0)
      .map((row) => ({
        day: row.started_at.slice(0, 10),
        value: Number(row.duration_seconds) / 60,
      })),
  );

  const sportDuration = new Map<string, number>();
  for (const activity of garminActivities) {
    const sport = normalizeSport(activity.sport || activity.activity_type);
    sportDuration.set(sport, (sportDuration.get(sport) ?? 0) + Number(activity.duration_seconds ?? 0) / 60);
  }
  for (const activity of stravaActivities) {
    const sport = normalizeSport(activity.sport_type ?? activity.type);
    sportDuration.set(sport, (sportDuration.get(sport) ?? 0) + activity.moving_time / 60);
  }

  const sportMix: NamedSlice[] = [...sportDuration.entries()]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({
      name: SPORT_CONFIG[name]?.label ?? name,
      value: Math.round(value),
      color: SPORT_CONFIG[name]?.color ?? "#6b7280",
    }));

  const garminOnlyDuration = new Map<string, number>();
  for (const activity of garminActivities) {
    const sport = normalizeSport(activity.sport || activity.activity_type);
    garminOnlyDuration.set(
      sport,
      (garminOnlyDuration.get(sport) ?? 0) + Number(activity.duration_seconds ?? 0) / 60,
    );
  }
  const garminSportDuration: NamedSlice[] = [...garminOnlyDuration.entries()]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({
      name: SPORT_CONFIG[name]?.label ?? name,
      value: Math.round(value),
      color: SPORT_CONFIG[name]?.color ?? "#6b7280",
    }));

  const sourceMix: NamedSlice[] = [
    { name: "Tamreen PRs", value: prs.length, color: SOURCE_COLORS.tamreen },
    { name: "Baselines", value: baselineByKey.size, color: SOURCE_COLORS.baseline },
    { name: "Garmin marks", value: garminMarks.length, color: SOURCE_COLORS.garmin },
    { name: "Garmin activities", value: garminActivities.length, color: "#4BA3D9" },
    { name: "Strava activities", value: stravaActivities.length, color: SOURCE_COLORS.strava },
  ].filter((row) => row.value > 0);

  const toSeries = (
    rows: Array<{ day: string; value: number | null | undefined }>,
  ): ChartPoint[] =>
    rows
      .filter((row) => row.value != null && Number.isFinite(Number(row.value)))
      .map((row) => ({
        label: shortDay(row.day),
        value: Math.round(Number(row.value) * 10) / 10,
        full: row.day,
      }));

  const avgSteps = avg(garminDaily.map((row) => Number(row.steps)).filter((n) => Number.isFinite(n) && n > 0));
  const avgSleep = avg(
    garminSleep
      .map((row) => (row.sleep_score != null ? Number(row.sleep_score) : null))
      .filter((n): n is number => n != null),
  );
  const avgRhr = avg(
    garminDaily
      .map((row) => (row.resting_heart_rate != null ? Number(row.resting_heart_rate) : null))
      .filter((n): n is number => n != null),
  );
  const totalGarminKm = garminActivities.reduce((sum, row) => sum + Number(row.distance_m ?? 0), 0) / 1000;
  const peakBattery = maxOf(
    garminDaily
      .map((row) => {
        const value = row.body_battery_current ?? row.body_battery_highest;
        return value != null ? Number(value) : null;
      })
      .filter((n): n is number => n != null),
  );

  const kpis: RecordsBoardData["kpis"] = [
    {
      label: "PRs",
      value: String(prs.length),
      hint: fresh.length ? `${fresh.length} this week` : "Logged marks",
      accent: "maroon",
    },
    {
      label: "Garmin acts",
      value: String(garminActivities.length),
      hint: totalGarminKm > 0 ? `${totalGarminKm.toFixed(0)} km` : "In range",
      accent: "garmin",
    },
    {
      label: "Avg steps",
      value: avgSteps != null ? String(Math.round(avgSteps)) : "—",
      hint: garminDaily.length ? `${garminDaily.length} days` : "Connect Garmin",
      accent: "gold",
    },
    {
      label: "Sleep",
      value: avgSleep != null ? String(Math.round(avgSleep)) : "—",
      hint: avgRhr != null ? `RHR ${Math.round(avgRhr)}` : "Score avg",
      accent: "success",
    },
    {
      label: "Sports",
      value: String(sports.length || sportMix.length),
      hint: peakBattery != null ? `Battery ${peakBattery}` : "Tracked",
      accent: "muted",
    },
    {
      label: "Strava",
      value: stravaStats?.all_run_totals?.count
        ? String(stravaActivities.length)
        : String(stravaActivities.length),
      hint: stravaSnap.connection.status === "connected" ? "Connected" : "Offline",
      accent: "strava",
    },
  ];

  const stravaRows: StravaActivityRow[] = stravaActivities.map((activity) => ({
    id: activity.id,
    name: activity.name,
    type: activity.type,
    sport_type: activity.sport_type,
    start_date: activity.start_date,
    start_date_local: activity.start_date_local,
    moving_time: activity.moving_time,
    distance: activity.distance,
    average_heartrate: activity.average_heartrate ?? null,
    total_elevation_gain: activity.total_elevation_gain,
  }));

  return {
    view,
    range,
    today,
    from,
    connection: {
      garmin: (garminConnection?.status as RecordsBoardData["connection"]["garmin"]) ?? "disconnected",
      strava: stravaSnap.connection.status,
      garminLastSync: garminConnection?.last_sync_at ?? null,
    },
    kpis,
    marks,
    highlights,
    freshLabels: fresh.map((r) => r.record_type.replaceAll("_", " ")),
    sports,
    garminDaily,
    garminSleep,
    garminActivities,
    stravaActivities: stravaRows,
    series: {
      prTimeline,
      weeklyVolumeKm,
      garminSteps: toSeries(garminDaily.map((row) => ({ day: row.summary_day, value: row.steps }))),
      garminRhr: toSeries(garminDaily.map((row) => ({ day: row.summary_day, value: row.resting_heart_rate }))),
      garminBodyBattery: toSeries(
        garminDaily.map((row) => ({
          day: row.summary_day,
          value: row.body_battery_current ?? row.body_battery_highest,
        })),
      ),
      garminSleepScore: toSeries(
        garminSleep.map((row) => ({ day: row.sleep_day, value: row.sleep_score })),
      ),
      garminHrv: toSeries(
        garminSleep.map((row) => ({ day: row.sleep_day, value: row.overnight_hrv_ms })),
      ),
      garminStress: toSeries(garminDaily.map((row) => ({ day: row.summary_day, value: row.stress_avg }))),
      garminActiveCalories: toSeries(
        garminDaily.map((row) => ({ day: row.summary_day, value: row.active_calories })),
      ),
      activityDurationByWeek,
      sportMix,
      sourceMix,
      garminSportDuration,
    },
  };
}
