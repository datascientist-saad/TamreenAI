import Link from "next/link";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/page";
import { requireUser } from "@/server/guard";
import { metricDefinition, sourceLabel, unavailableMetric } from "@/services/wearables/core/metric-registry";
import { computeBaseline, relativeToBaseline } from "@/services/wearables/processing/baselines";

export default async function MetricDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ range?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const def = metricDefinition(slug);
  if (!def && !["sleep_quality", "fatigue", "muscle_soreness", "energy", "readiness"].includes(slug)) {
    // Still allow health_metric_definitions slugs from DB
  }

  const rangeDays = [7, 14, 30, 90].includes(Number(query.range)) ? Number(query.range) : 30;
  const { supabase, user } = await requireUser();
  const from = new Date(Date.now() - rangeDays * 86_400_000).toISOString();

  const [{ data: rows }, { data: catalog }] = await Promise.all([
    supabase
      .from("health_measurements")
      .select("value, value_text, unit, measured_at, source, method, notes")
      .eq("user_id", user.id)
      .eq("metric_slug", slug)
      .is("deleted_at", null)
      .gte("measured_at", from)
      .order("measured_at", { ascending: true })
      .limit(500),
    supabase.from("health_metric_definitions").select("*").eq("slug", slug).maybeSingle(),
  ]);

  const title = def?.displayName ?? catalog?.display_name ?? slug;
  const unit = def?.unit ?? catalog?.default_unit ?? "";
  const latest = rows?.length ? rows[rows.length - 1] : null;

  if (!latest && !catalog && !def) notFound();

  const observations = (rows ?? [])
    .filter((r) => r.value != null)
    .map((r) => ({ day: String(r.measured_at).slice(0, 10), value: Number(r.value) }));
  const today = new Date().toISOString().slice(0, 10);
  const baseline = computeBaseline(slug, observations, rangeDays <= 7 ? 7 : rangeDays <= 14 ? 14 : 28, today);
  const rel = relativeToBaseline(latest?.value == null ? null : Number(latest.value), baseline);

  return (
    <PageFrame
      eyebrow="Health metric"
      title={title}
      lede={def?.description ?? catalog?.description ?? "Athlete metric detail."}
    >
      <div className="flex flex-wrap gap-2 text-sm">
        {[7, 14, 30, 90].map((days) => (
          <Link
            key={days}
            className={`btn ${rangeDays === days ? "btn-primary" : "btn-ghost"}`}
            href={`/health/metrics/${slug}?range=${days}`}
          >
            {days}d
          </Link>
        ))}
        <Link className="btn btn-ghost" href="/health">All metrics</Link>
      </div>

      <section className="app-card grid gap-4 p-4 sm:grid-cols-[1fr_1fr]">
        <div>
          <p className="eyebrow">Current</p>
          <p className="metric mt-1 text-5xl font-bold">
            {latest?.value == null && !latest?.value_text
              ? "—"
              : latest?.value_text ?? latest?.value}
            {latest?.value != null ? <span className="ml-2 text-base font-medium text-muted">{latest.unit || unit}</span> : null}
          </p>
          {latest ? (
            <p className="mt-2 text-sm text-muted">
              {sourceLabel(latest.source)} · {new Date(latest.measured_at).toLocaleString("en-GB")}
              {latest.method ? ` · ${latest.method}` : ""}
            </p>
          ) : (
            <p className="mt-2 text-sm text-muted">{unavailableMetric(slug, "awaiting_synchronization").note}</p>
          )}
        </div>
        <div>
          <p className="eyebrow">Personal baseline ({baseline.windowDays}d)</p>
          <p className="metric mt-1 text-3xl font-bold">
            {baseline.mean == null ? "—" : baseline.mean}
            {baseline.mean != null ? <span className="ml-2 text-sm font-medium text-muted">{unit}</span> : null}
          </p>
          <p className="mt-2 text-sm text-muted">
            Confidence: {baseline.confidence} · n={baseline.sampleCount}
            {rel.direction !== "unknown" && rel.pct != null
              ? ` · currently ${rel.direction} baseline (${rel.pct > 0 ? "+" : ""}${rel.pct.toFixed(1)}%)`
              : ""}
          </p>
          <p className="mt-1 text-xs text-muted">Baselines are personal, not generic medical reference ranges.</p>
        </div>
      </section>

      <section className="app-card p-4">
        <h2 className="font-bold">History</h2>
        {!rows?.length ? (
          <p className="mt-2 text-sm text-muted">No measurements in this range.</p>
        ) : (
          <ul className="mt-3 grid gap-1">
            {[...rows].reverse().slice(0, 30).map((row, index) => (
              <li key={`${row.measured_at}-${index}`} className="flex flex-wrap justify-between gap-2 text-sm">
                <span>{new Date(row.measured_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</span>
                <span>
                  {row.value_text ?? row.value ?? "—"} {row.unit}
                  <span className="ml-2 text-muted">{sourceLabel(row.source)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="app-card p-4">
        <h2 className="font-bold">How Tamreen uses this</h2>
        <p className="mt-2 text-sm text-muted">
          {def?.howTamreenUsesIt
            ?? "Used as context for readiness, adaptation, nutrition, or performance when the value is present and recent."}
        </p>
        {def?.proprietary ? (
          <p className="mt-2 text-sm text-muted">
            Proprietary Garmin metric — shown only when Garmin provides it. Never fabricated.
          </p>
        ) : null}
      </section>
    </PageFrame>
  );
}
