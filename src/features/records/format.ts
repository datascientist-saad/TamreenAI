import { formatClock } from "@/lib/utils";
import type { RecordMark } from "./types";

export const SPORT_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  running: { label: "Running", color: "#8a1538", bg: "rgba(138,21,56,0.08)" },
  cycling: { label: "Cycling", color: "#c9a876", bg: "rgba(201,168,118,0.15)" },
  swimming: { label: "Swimming", color: "#2f5d78", bg: "rgba(47,93,120,0.1)" },
  strength: { label: "Strength", color: "#1f1115", bg: "rgba(31,17,21,0.07)" },
  walking: { label: "Walking", color: "#4a6741", bg: "rgba(74,103,65,0.1)" },
  hiking: { label: "Hiking", color: "#5c6b4a", bg: "rgba(92,107,74,0.12)" },
  other: { label: "Other", color: "#6b7280", bg: "rgba(107,114,128,0.1)" },
};

export const SOURCE_COLORS = {
  tamreen: "#8a1538",
  garmin: "#007DC3",
  strava: "#fc4c02",
  baseline: "#c9a876",
} as const;

export function formatValue(value: number, unit: string): string {
  if (unit.includes("second")) return formatClock(value);
  if (unit === "kg") return `${value} kg`;
  if (unit === "watts") return `${value} W`;
  if (unit === "km") return `${value} km`;
  if (unit === "m") return `${value} m`;
  if (unit === "bpm") return `${Math.round(value)} bpm`;
  if (unit === "tss") return `${Math.round(value)} TSS`;
  return `${value} ${unit}`;
}

export function fmtDistance(metres: number): string {
  if (metres >= 1000) return `${(metres / 1000).toFixed(1)} km`;
  return `${Math.round(metres)} m`;
}

export function fmtDuration(seconds: number): string {
  return formatClock(seconds);
}

export function stravaTypeLabel(type: string): string {
  const map: Record<string, string> = {
    Run: "Running",
    Ride: "Cycling",
    Swim: "Swimming",
    Walk: "Walking",
    Hike: "Hiking",
    WeightTraining: "Strength",
    Workout: "Workout",
    VirtualRide: "Cycling",
    VirtualRun: "Running",
    TrailRun: "Running",
    MountainBikeRide: "Cycling",
    Rowing: "Rowing",
    HIIT: "HIIT",
    Yoga: "Yoga",
    Crossfit: "CrossFit",
    Elliptical: "Elliptical",
  };
  return map[type] ?? type;
}

export function normalizeSport(raw: string | null | undefined): string {
  const value = (raw ?? "other").toLowerCase();
  if (value.includes("run") || value === "trail_run") return "running";
  if (value.includes("ride") || value.includes("cycl") || value.includes("bike")) return "cycling";
  if (value.includes("swim")) return "swimming";
  if (value.includes("strength") || value.includes("weight") || value.includes("gym")) return "strength";
  if (value.includes("walk")) return "walking";
  if (value.includes("hike")) return "hiking";
  return value.replaceAll(" ", "_") || "other";
}

export function relativeWidth(items: RecordMark[], item: RecordMark): number {
  const peers = items.filter((row) => row.unit === item.unit && row.raw > 0);
  if (!peers.length) return 40;
  const lowerIsBetter = item.unit.includes("second") || item.unit.includes("pace");
  if (lowerIsBetter) {
    const best = Math.min(...peers.map((row) => row.raw));
    const worst = Math.max(...peers.map((row) => row.raw));
    if (worst === best) return 92;
    return Math.max(18, Math.round(100 - ((item.raw - best) / (worst - best)) * 70));
  }
  const best = Math.max(...peers.map((row) => row.raw));
  if (!best) return 40;
  return Math.max(18, Math.round((item.raw / best) * 100));
}

export function shiftIso(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekKey(isoDate: string): string {
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - day + 1);
  return date.toISOString().slice(0, 10);
}

export function shortDay(iso: string): string {
  return iso.slice(5, 10);
}
