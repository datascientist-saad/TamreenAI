import { HeartPulse, Activity, Wind, Moon, Droplets } from "lucide-react";
import Link from "next/link";
import { PageFrame } from "@/components/page";
import { DeleteMeasurementButton, HealthEntryForm } from "@/features/health/forms";
import { HealthMetricsCharts } from "@/features/health/charts";
import { requireUser } from "@/server/guard";

const categoryIcons: Record<string, typeof HeartPulse> = {
  cardiovascular: HeartPulse,
  aerobic: Wind,
  sleep: Moon,
  recovery: Activity,
  lifestyle: Droplets,
  body: Activity,
};

export default async function HealthPage() {
  const { supabase, user } = await requireUser();
  const [{ data: prefs }, { data: definitions }, { data: measurements }] = await Promise.all([
    supabase.from("athlete_preferences").select("health_data_consent").eq("user_id", user.id).maybeSingle(),
    supabase.from("health_metric_definitions").select("slug, category, display_name, default_unit").order("category"),
    supabase.from("health_measurements").select("id, metric_slug, value, unit, measured_at, method, source, notes").eq("user_id", user.id).is("deleted_at", null).order("measured_at", { ascending: false }).limit(500),
  ]);

  const latest = new Map<string, NonNullable<typeof measurements>[number]>();
  for (const row of measurements ?? []) {
    if (!latest.has(row.metric_slug)) latest.set(row.metric_slug, row);
  }

  const unitBySlug = Object.fromEntries((definitions ?? []).map((def) => [def.slug, def.default_unit]));

  const byCategory = new Map<string, Array<{ slug: string; display_name: string; default_unit: string }>>();
  for (const def of definitions ?? []) {
    const list = byCategory.get(def.category) ?? [];
    list.push(def);
    byCategory.set(def.category, list);
  }

  return (
    <PageFrame
      title="Health"
      lede="Manual metrics with source and method. Missing values stay blank."
      compact
      actions={
        <Link className="btn btn-ghost btn-sm" href="/recovery?tab=checkin">
          Daily check-in
        </Link>
      }
    >
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {["resting_hr", "hrv", "vo2_max", "sleep_score"].map((slug) => {
          const def = (definitions ?? []).find((row) => row.slug === slug);
          const row = latest.get(slug);
          return (
            <article key={slug} className="app-card p-4">
              <p className="text-xs uppercase tracking-wide text-muted">{def?.display_name ?? slug}</p>
              <p className="metric mt-1 text-3xl font-bold">{row?.value ?? "—"}</p>
              <p className="text-xs text-muted">{row ? `${row.unit} · ${row.source}${row.method ? ` · ${row.method}` : ""}` : def?.default_unit}</p>
            </article>
          );
        })}
      </section>

      <HealthMetricsCharts
        definitions={(definitions ?? []).map((def) => ({
          slug: def.slug,
          display_name: def.display_name,
          default_unit: def.default_unit,
        }))}
        measurements={(measurements ?? []).map((row) => ({
          metric_slug: row.metric_slug,
          value: row.value == null ? null : Number(row.value),
          unit: row.unit,
          measured_at: row.measured_at,
        }))}
      />

      <section className="app-card grid gap-3 p-4">
        <h2 className="font-bold">Add measurement</h2>
        <HealthEntryForm consent={Boolean(prefs?.health_data_consent)} unitBySlug={unitBySlug} />
      </section>

      {[...byCategory.entries()].map(([category, defs]) => {
        const Icon = categoryIcons[category] ?? Activity;
        return (
          <section key={category} className="grid gap-2">
            <h2 className="flex items-center gap-2 font-bold capitalize"><Icon size={18} strokeWidth={1.75} /> {category}</h2>
            <ul className="grid gap-2">
              {defs.map((def) => {
                const row = latest.get(def.slug);
                return (
                  <li key={def.slug} className="app-card flex items-center justify-between gap-3 px-4 py-3 text-sm">
                    <span>
                      <span className="font-semibold">{def.display_name}</span>
                      <span className="block text-xs text-muted">
                        {row ? `${row.value ?? "—"} ${row.unit} · ${row.source}${row.method ? ` · ${row.method}` : ""} · ${row.measured_at.slice(0, 16).replace("T", " ")}` : "No entry yet"}
                      </span>
                    </span>
                    {row ? <DeleteMeasurementButton id={row.id} /> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </PageFrame>
  );
}
