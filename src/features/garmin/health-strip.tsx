import Link from "next/link";
import { Battery, Footprints, HeartPulse, Moon, Activity } from "lucide-react";
import type { GarminSnapshot } from "@/services/wearables/garmin-load";

function trendLabel(value: number | null | undefined): string {
  if (value == null) return "—";
  return String(Math.round(Number(value) * 10) / 10);
}

export function GarminHealthStrip({
  snapshot,
}: {
  snapshot: GarminSnapshot | null;
}) {
  if (!snapshot || snapshot.connection.status !== "connected") {
    return (
      <Link
        href="/devices"
        className="app-card flex min-h-12 items-center justify-between gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-elevated"
      >
        <span className="text-muted">Garmin not connected</span>
        <span className="font-semibold text-maroon">Connect</span>
      </Link>
    );
  }

  const daily = snapshot.daily;
  const sleep = snapshot.sleep;
  const sync = snapshot.connection.lastSyncAt
    ? new Date(snapshot.connection.lastSyncAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })
    : "awaiting sync";

  const items = [
    {
      href: "/health/metrics/resting_hr",
      icon: HeartPulse,
      label: "RHR",
      value: daily?.resting_heart_rate != null ? trendLabel(Number(daily.resting_heart_rate)) : "—",
      unit: "bpm",
    },
    {
      href: "/health/metrics/overnight_hrv",
      icon: Activity,
      label: "HRV",
      value: sleep?.overnight_hrv_ms != null ? trendLabel(Number(sleep.overnight_hrv_ms)) : "—",
      unit: "ms",
    },
    {
      href: "/health/metrics/sleep_score",
      icon: Moon,
      label: "Sleep",
      value: sleep?.sleep_score != null
        ? trendLabel(Number(sleep.sleep_score))
        : sleep?.duration_seconds != null
          ? trendLabel(Number(sleep.duration_seconds) / 3600)
          : "—",
      unit: sleep?.sleep_score != null ? "" : "h",
    },
    {
      href: "/health/metrics/body_battery",
      icon: Battery,
      label: "Body Battery",
      value: (() => {
        const current = daily?.body_battery_current ?? daily?.body_battery_highest;
        return current != null ? trendLabel(Number(current)) : "—";
      })(),
      unit: "",
    },
    {
      href: "/health/metrics/daily_steps",
      icon: Footprints,
      label: "Steps",
      value: daily?.steps != null ? String(daily.steps) : "—",
      unit: "",
    },
  ];

  return (
    <section className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          Garmin · last sync {sync}
          {snapshot.connection.syncStatus === "syncing" ? " · synchronizing" : ""}
        </p>
        <Link className="text-xs font-semibold text-maroon" href="/devices">Manage</Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className="rounded-[var(--radius-sm)] bg-elevated px-2.5 py-2 transition-colors hover:bg-card"
            >
              <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <Icon size={12} strokeWidth={1.75} aria-hidden />
                {item.label}
              </p>
              <p className="metric text-lg font-bold">
                {item.value}
                {item.value !== "—" && item.unit ? (
                  <span className="ml-1 text-xs font-medium text-muted">{item.unit}</span>
                ) : null}
              </p>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
