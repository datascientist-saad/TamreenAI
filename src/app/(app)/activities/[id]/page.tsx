import Link from "next/link";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/page";
import { requireUser } from "@/server/guard";
import { sourceLabel } from "@/services/wearables/core/metric-registry";

function fmtDuration(seconds: number | null | undefined) {
  if (seconds == null) return "—";
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

function fmtPace(secPerKm: number | null | undefined) {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) return "—";
  const m = Math.floor(secPerKm / 60);
  const s = Math.round(secPerKm % 60);
  return `${m}:${String(s).padStart(2, "0")} /km`;
}

export default async function ActivityDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  const { data: activity } = await supabase
    .from("wearable_external_activities")
    .select("*, wearable_activity_laps(*)")
    .eq("user_id", user.id)
    .eq("id", id)
    .maybeSingle();

  if (!activity) notFound();

  const laps = Array.isArray(activity.wearable_activity_laps)
    ? [...activity.wearable_activity_laps].sort((a, b) => a.lap_index - b.lap_index)
    : [];

  return (
    <PageFrame
      eyebrow="Activity"
      title={activity.title || activity.activity_type || activity.sport}
      lede={`Imported from ${sourceLabel(activity.provider)}. Tamreen does not invent missing samples.`}
    >
      <p className="text-sm text-muted">
        <Link className="text-maroon" href="/devices">Connected devices</Link>
        {" · "}
        {String(activity.started_at).replace("T", " ").slice(0, 16)} UTC
        {" · "}
        Match: {activity.match_status}
      </p>

      <section className="app-card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Duration" value={fmtDuration(activity.duration_seconds)} />
        <Stat label="Distance" value={activity.distance_m != null ? `${(Number(activity.distance_m) / 1000).toFixed(2)} km` : "—"} />
        <Stat label="Avg HR" value={activity.avg_heart_rate != null ? `${activity.avg_heart_rate} bpm` : "—"} />
        <Stat label="Calories" value={activity.calories != null ? String(Math.round(Number(activity.calories))) : "—"} />
      </section>

      {activity.sport === "running" ? (
        <section className="app-card grid gap-3 p-4 sm:grid-cols-3">
          <Stat label="Avg pace" value={fmtPace(activity.avg_pace_sec_per_km)} />
          <Stat label="Cadence" value={activity.avg_cadence != null ? String(activity.avg_cadence) : "—"} />
          <Stat label="Elev gain" value={activity.elevation_gain_m != null ? `${Math.round(Number(activity.elevation_gain_m))} m` : "—"} />
        </section>
      ) : null}

      {activity.sport === "cycling" ? (
        <section className="app-card grid gap-3 p-4 sm:grid-cols-3">
          <Stat label="Avg power" value={activity.avg_power_w != null ? `${Math.round(Number(activity.avg_power_w))} W` : "—"} />
          <Stat label="NP" value={activity.normalized_power_w != null ? `${Math.round(Number(activity.normalized_power_w))} W` : "—"} />
          <Stat label="TSS" value={activity.training_stress_score != null ? String(activity.training_stress_score) : "—"} />
        </section>
      ) : null}

      {activity.sport === "swimming" ? (
        <section className="app-card grid gap-3 p-4 sm:grid-cols-3">
          <Stat label="SWOLF" value={activity.swolf != null ? String(activity.swolf) : "—"} />
          <Stat label="Strokes" value={activity.swim_stroke_count != null ? String(activity.swim_stroke_count) : "—"} />
          <Stat label="Pool length" value={activity.pool_length_m != null ? `${activity.pool_length_m} m` : "—"} />
        </section>
      ) : null}

      {laps.length ? (
        <section className="app-card p-4">
          <h2 className="font-bold">Laps</h2>
          <ul className="mt-3 grid gap-2">
            {laps.map((lap) => (
              <li key={lap.id} className="flex flex-wrap justify-between gap-2 text-sm">
                <span>Lap {lap.lap_index + 1}</span>
                <span className="text-muted">
                  {fmtDuration(lap.duration_seconds)}
                  {lap.distance_m != null ? ` · ${(Number(lap.distance_m) / 1000).toFixed(2)} km` : ""}
                  {lap.avg_heart_rate != null ? ` · ${lap.avg_heart_rate} bpm` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {activity.has_polyline ? (
        <p className="text-sm text-muted">GPS route was reported by Garmin. Map rendering uses stored coordinates when available in a later view.</p>
      ) : null}
    </PageFrame>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="metric text-2xl font-bold">{value}</p>
    </div>
  );
}
