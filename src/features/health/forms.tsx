"use client";

import { useMemo, useState } from "react";
import { deleteHealthMeasurement, saveHealthMeasurement } from "@/server/mvp-actions";

export const METRIC_UNITS: Record<string, string> = {
  resting_hr: "bpm",
  max_hr: "bpm",
  hrv: "ms",
  blood_pressure_systolic: "mmHg",
  blood_pressure_diastolic: "mmHg",
  vo2_max: "ml/kg/min",
  run_threshold_pace: "sec/km",
  cycling_ftp: "W",
  swim_threshold_pace: "sec/100m",
  sleep_duration: "hours",
  sleep_score: "score",
  sleep_quality: "1-5",
  body_weight: "kg",
  body_height: "cm",
  body_fat_pct: "%",
  waist_cm: "cm",
  fatigue: "1-5",
  energy: "1-5",
  muscle_soreness: "1-5",
  stress: "1-5",
  readiness: "1-5",
  daily_steps: "steps",
  hydration_ml: "ml",
  activity_level: "1-5",
};

const quickMetrics = [
  ["resting_hr", "Resting HR"],
  ["hrv", "HRV"],
  ["vo2_max", "VO₂ max"],
  ["sleep_score", "Sleep score"],
  ["body_weight", "Weight"],
  ["fatigue", "Fatigue (1-5)"],
  ["energy", "Energy (1-5)"],
  ["muscle_soreness", "Soreness (1-5)"],
] as const;

const extraMetrics = [
  ["max_hr", "Max HR"],
  ["blood_pressure_systolic", "BP systolic"],
  ["blood_pressure_diastolic", "BP diastolic"],
  ["cycling_ftp", "Cycling FTP"],
  ["run_threshold_pace", "Run threshold pace"],
  ["swim_threshold_pace", "Swim threshold pace"],
  ["sleep_duration", "Sleep duration"],
  ["sleep_quality", "Sleep quality (1-5)"],
  ["body_height", "Height"],
  ["body_fat_pct", "Body fat %"],
  ["waist_cm", "Waist cm"],
  ["stress", "Stress (1-5)"],
  ["readiness", "Readiness (1-5)"],
  ["daily_steps", "Steps"],
  ["hydration_ml", "Hydration ml"],
  ["activity_level", "Activity level (1-5)"],
] as const;

export function HealthEntryForm({
  consent,
  unitBySlug,
}: {
  consent: boolean;
  unitBySlug?: Record<string, string>;
}) {
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [metricSlug, setMetricSlug] = useState("resting_hr");

  const units = useMemo(() => ({ ...METRIC_UNITS, ...(unitBySlug ?? {}) }), [unitBySlug]);
  const unit = units[metricSlug] ?? "unit";

  if (!consent) {
    return <p className="text-sm text-muted">Confirm health-data consent on onboarding or profile before saving measurements.</p>;
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setPending(true);
        setError("");
        setSaved(false);
        const valueRaw = String(form.get("value") || "").trim();
        const selectedSlug = String(form.get("metricSlug") || metricSlug);
        const result = await saveHealthMeasurement({
          metricSlug: selectedSlug,
          value: valueRaw ? Number(valueRaw) : null,
          unit: units[selectedSlug] ?? String(form.get("unit") || unit),
          method: String(form.get("method") || "") || null,
          source: (String(form.get("source") || "manual") as "manual" | "lab" | "estimate" | "whoop" | "device" | "other"),
          notes: String(form.get("notes") || ""),
        });
        setPending(false);
        if (!result.ok) {
          setError(result.message);
          return;
        }
        setSaved(true);
        event.currentTarget.reset();
        setMetricSlug("resting_hr");
      }}
    >
      <label>Metric
        <select
          name="metricSlug"
          required
          value={metricSlug}
          onChange={(event) => setMetricSlug(event.target.value)}
        >
          {quickMetrics.map(([slug, label]) => <option key={slug} value={slug}>{label}</option>)}
          {extraMetrics.map(([slug, label]) => <option key={slug} value={slug}>{label}</option>)}
        </select>
      </label>
      <label>Value
        <div className="flex items-center gap-2">
          <input name="value" inputMode="decimal" required className="min-w-0 flex-1" />
          <span className="shrink-0 rounded-[var(--radius-sm)] bg-elevated px-3 py-2 text-sm font-semibold text-muted" aria-live="polite">
            {unit}
          </span>
        </div>
      </label>
      <input type="hidden" name="unit" value={unit} />
      <label>Method / source detail<input name="method" placeholder="RMSSD, lab test, subjective…" /></label>
      <label>Source
        <select name="source" defaultValue="manual">
          <option value="manual">Manual</option>
          <option value="lab">Laboratory</option>
          <option value="estimate">Estimate</option>
          <option value="device">Device (manual copy)</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label>Notes<textarea name="notes" /></label>
      {error ? <p className="text-sm text-live">{error}</p> : null}
      {saved ? <p className="text-sm">Saved.</p> : null}
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save measurement"}</button>
    </form>
  );
}

export function DeleteMeasurementButton({ id }: { id: string }) {
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      className="text-xs font-bold text-muted"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await deleteHealthMeasurement(id);
        setPending(false);
        window.location.reload();
      }}
    >
      Delete
    </button>
  );
}
