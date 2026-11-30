"use client";

import { useMemo, useState } from "react";
import { TrendChart } from "@/features/analytics/trend";

type Measurement = {
  metric_slug: string;
  value: number | null;
  unit: string;
  measured_at: string;
};

type Definition = {
  slug: string;
  display_name: string;
  default_unit: string;
};

type RangeKey = "7d" | "1m" | "30d" | "90d" | "custom";

const RANGE_OPTIONS: Array<{ key: RangeKey; label: string; days?: number }> = [
  { key: "7d", label: "7 days", days: 7 },
  { key: "1m", label: "1 month" },
  { key: "30d", label: "30 days", days: 30 },
  { key: "90d", label: "90 days", days: 90 },
  { key: "custom", label: "Custom" },
];

function startOfDayIso(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function daysAgoIso(days: number) {
  const date = startOfDayIso(new Date());
  date.setDate(date.getDate() - (days - 1));
  return date.toISOString();
}

function startOfMonthIso() {
  const date = startOfDayIso(new Date());
  date.setDate(1);
  return date.toISOString();
}

export function HealthMetricsCharts({
  definitions,
  measurements,
}: {
  definitions: Definition[];
  measurements: Measurement[];
}) {
  const available = useMemo(() => {
    const withData = new Set(
      measurements.filter((row) => row.value != null).map((row) => row.metric_slug),
    );
    const defs = definitions.filter((def) => withData.has(def.slug));
    if (defs.length) return defs;
    return definitions.slice(0, 8);
  }, [definitions, measurements]);

  const [metricSlug, setMetricSlug] = useState(available[0]?.slug ?? "hrv");
  const [range, setRange] = useState<RangeKey>("7d");
  const [customFrom, setCustomFrom] = useState(() => daysAgoIso(30).slice(0, 10));
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));

  const selected = definitions.find((def) => def.slug === metricSlug) ?? available[0];

  const points = useMemo(() => {
    let fromMs: number;
    let toMs = Number.POSITIVE_INFINITY;
    if (range === "custom") {
      fromMs = Date.parse(`${customFrom}T00:00:00`);
      toMs = Date.parse(`${customTo}T23:59:59.999`);
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) return [];
    } else if (range === "1m") {
      fromMs = Date.parse(startOfMonthIso());
    } else {
      const days = RANGE_OPTIONS.find((option) => option.key === range)?.days ?? 7;
      fromMs = Date.parse(daysAgoIso(days));
    }

    return measurements
      .filter((row) => {
        if (row.metric_slug !== metricSlug || row.value == null) return false;
        const at = Date.parse(row.measured_at);
        return Number.isFinite(at) && at >= fromMs && at <= toMs;
      })
      .slice()
      .sort((a, b) => a.measured_at.localeCompare(b.measured_at))
      .map((row) => ({
        label: row.measured_at.slice(5, 10),
        value: Number(row.value),
        full: row.measured_at.slice(0, 16).replace("T", " "),
      }));
  }, [measurements, metricSlug, range, customFrom, customTo]);

  if (!definitions.length) {
    return null;
  }

  return (
    <section className="app-card grid gap-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-bold">Metric trends</h2>
          <p className="text-sm text-muted">
            {selected ? `${selected.display_name} · ${selected.default_unit}` : "Pick a metric"}
          </p>
        </div>
        <label className="text-sm font-semibold">
          Metric
          <select
            className="mt-1 block min-w-[12rem]"
            value={metricSlug}
            onChange={(event) => setMetricSlug(event.target.value)}
          >
            {definitions.map((def) => (
              <option key={def.slug} value={def.slug}>{def.display_name}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Time range">
        {RANGE_OPTIONS.map((option) => (
          <button
            key={option.key}
            type="button"
            className={`btn btn-sm ${range === option.key ? "btn-primary" : "btn-ghost"}`}
            aria-pressed={range === option.key}
            onClick={() => setRange(option.key)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {range === "custom" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">
            From
            <input
              type="date"
              className="mt-1 block w-full"
              value={customFrom}
              max={customTo}
              onChange={(event) => setCustomFrom(event.target.value)}
            />
          </label>
          <label className="text-sm font-semibold">
            To
            <input
              type="date"
              className="mt-1 block w-full"
              value={customTo}
              min={customFrom}
              onChange={(event) => setCustomTo(event.target.value)}
            />
          </label>
        </div>
      ) : null}

      {points.length > 1 ? (
        <TrendChart points={points} dataKey="value" />
      ) : points.length === 1 ? (
        <p className="text-sm text-muted">
          Only one point in this range ({points[0].value} {selected?.default_unit}). Add another measurement to chart a trend.
        </p>
      ) : (
        <p className="text-sm text-muted">No measurements for this metric in the selected range.</p>
      )}
    </section>
  );
}
