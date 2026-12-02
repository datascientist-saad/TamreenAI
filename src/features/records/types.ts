export type RecordsView = "overview" | "marks" | "garmin" | "trends" | "sports";

export const RECORDS_VIEWS: Array<{ id: RecordsView; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "marks", label: "Marks" },
  { id: "garmin", label: "Garmin" },
  { id: "trends", label: "Trends" },
  { id: "sports", label: "Sports" },
];

export type RecordKind = "baseline" | "pr" | "volume" | "garmin";

export interface RecordMark {
  key: string;
  label: string;
  value: string;
  raw: number;
  unit: string;
  kind: RecordKind;
  achievedOn?: string | null;
  dataOrigin?: string;
  sport: string;
  source?: "tamreen" | "garmin" | "strava" | "baseline";
}

export interface GarminDailyRow {
  summary_day: string;
  steps: number | null;
  distance_m: number | null;
  active_calories: number | null;
  resting_heart_rate: number | null;
  avg_heart_rate: number | null;
  max_heart_rate: number | null;
  body_battery_highest: number | null;
  body_battery_lowest: number | null;
  body_battery_current: number | null;
  stress_avg: number | null;
  active_minutes: number | null;
  intensity_minutes: number | null;
}

export interface GarminSleepRow {
  sleep_day: string;
  duration_seconds: number | null;
  sleep_score: number | null;
  deep_seconds: number | null;
  light_seconds: number | null;
  rem_seconds: number | null;
  awake_seconds: number | null;
  overnight_hrv_ms: number | null;
  average_heart_rate: number | null;
}

export interface GarminActivityRow {
  id: string;
  sport: string;
  activity_type: string | null;
  title: string | null;
  started_at: string;
  duration_seconds: number | null;
  distance_m: number | null;
  avg_heart_rate: number | null;
  max_heart_rate: number | null;
  avg_pace_sec_per_km: number | null;
  avg_power_w: number | null;
  training_stress_score: number | null;
  calories: number | null;
  elevation_gain_m: number | null;
  match_status: string;
}

export interface StravaActivityRow {
  id: number;
  name: string;
  type: string;
  sport_type?: string;
  start_date: string;
  start_date_local?: string;
  moving_time: number;
  distance: number;
  average_heartrate?: number | null;
  total_elevation_gain?: number;
}

export interface ChartPoint {
  label: string;
  value: number;
  full?: string;
  secondary?: number;
}

export interface NamedSlice {
  name: string;
  value: number;
  color: string;
}

export interface RecordsBoardData {
  view: RecordsView;
  range: string;
  today: string;
  from: string;
  connection: {
    garmin: "connected" | "disconnected" | "pending" | "error";
    strava: "connected" | "disconnected" | "pending" | "error";
    garminLastSync: string | null;
  };
  kpis: Array<{
    label: string;
    value: string;
    hint?: string;
    accent: "maroon" | "gold" | "muted" | "success" | "garmin" | "strava";
  }>;
  marks: RecordMark[];
  highlights: RecordMark[];
  freshLabels: string[];
  sports: string[];
  garminDaily: GarminDailyRow[];
  garminSleep: GarminSleepRow[];
  garminActivities: GarminActivityRow[];
  stravaActivities: StravaActivityRow[];
  series: {
    prTimeline: ChartPoint[];
    weeklyVolumeKm: ChartPoint[];
    garminSteps: ChartPoint[];
    garminRhr: ChartPoint[];
    garminBodyBattery: ChartPoint[];
    garminSleepScore: ChartPoint[];
    garminHrv: ChartPoint[];
    garminStress: ChartPoint[];
    garminActiveCalories: ChartPoint[];
    activityDurationByWeek: ChartPoint[];
    sportMix: NamedSlice[];
    sourceMix: NamedSlice[];
    garminSportDuration: NamedSlice[];
  };
}
