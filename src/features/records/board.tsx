import Link from "next/link";
import { Suspense } from "react";
import {
  HorizontalCompareBars,
  RecordsAreaChart,
  RecordsBarChart,
  RecordsDonutChart,
} from "./charts";
import {
  SOURCE_COLORS,
  SPORT_CONFIG,
  fmtDistance,
  fmtDuration,
  normalizeSport,
  relativeWidth,
  stravaTypeLabel,
} from "./format";
import { RecordsRangeTabs, RecordsViewTabs } from "./section-tabs";
import type { RecordMark, RecordsBoardData } from "./types";

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-2 border-b border-line pb-4 last:border-b-0 last:pb-0">
      <div>
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-xs text-muted">{subtitle}</p> : null}
      </div>
      {children}
    </section>
  );
}

function KpiGrid({ kpis }: { kpis: RecordsBoardData["kpis"] }) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-md)] border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
      {kpis.map((kpi) => (
        <div key={kpi.label} className="bg-card px-3 py-3">
          <p className="metric text-xl font-bold text-ink">{kpi.value}</p>
          <p className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted">{kpi.label}</p>
          {kpi.hint ? <p className="mt-1 text-[11px] text-muted">{kpi.hint}</p> : null}
        </div>
      ))}
    </div>
  );
}

function RecordBar({
  item,
  accentColor,
  width,
}: {
  item: RecordMark;
  accentColor: string;
  width: number;
}) {
  const badgeLabel =
    item.kind === "pr" ? "PR"
      : item.kind === "volume" ? "Volume"
        : item.kind === "garmin" ? "Garmin"
          : "Baseline";

  return (
    <div className="grid gap-1.5 py-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted">{badgeLabel}</span>
            {item.source === "garmin" ? (
              <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: SOURCE_COLORS.garmin }}>
                watch
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 font-semibold capitalize leading-tight">{item.label}</p>
          {item.achievedOn ? (
            <p className="text-xs text-muted">
              {new Date(`${item.achievedOn}T00:00:00Z`).toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </p>
          ) : null}
        </div>
        <p className="metric shrink-0 text-xl font-bold" style={{ color: accentColor }}>{item.value}</p>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full" style={{ width: `${width}%`, background: accentColor }} />
      </div>
    </div>
  );
}

function OverviewView({ data }: { data: RecordsBoardData }) {
  return (
    <div className="grid gap-5">
      <KpiGrid kpis={data.kpis} />

      {data.highlights.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-sm font-semibold text-ink">Highlights</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.highlights.map((item, index) => {
              const config = SPORT_CONFIG[item.sport] ?? { label: item.sport, color: "#8a1538", bg: "rgba(138,21,56,0.06)" };
              const color = item.source === "garmin" ? SOURCE_COLORS.garmin : config.color;
              return (
                <article key={`${item.sport}-${item.key}-${item.kind}-${index}`} className="border-b border-line py-3 sm:border-0 sm:py-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                    {config.label}{item.source === "garmin" ? " · Garmin" : ""}
                  </p>
                  <p className="mt-1 font-semibold capitalize">{item.label}</p>
                  <p className="metric mt-1 text-2xl font-bold" style={{ color }}>{item.value}</p>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="app-card grid gap-5 p-4 lg:grid-cols-2">
        <ChartCard title="Weekly volume" subtitle="Garmin + Strava distance">
          <RecordsBarChart points={data.series.weeklyVolumeKm} color="#8A1538" unit="km" />
        </ChartCard>
        <ChartCard title="Sport time" subtitle="Minutes by sport">
          <RecordsDonutChart slices={data.series.sportMix} centerLabel="min" />
        </ChartCard>
        <ChartCard title="Source mix">
          <RecordsDonutChart slices={data.series.sourceMix} centerLabel="items" />
        </ChartCard>
        <ChartCard title="Body battery" subtitle="Garmin daily peak">
          <RecordsAreaChart points={data.series.garminBodyBattery} color="#007DC3" />
        </ChartCard>
      </div>
    </div>
  );
}

function MarksView({ data }: { data: RecordsBoardData }) {
  const prs = data.marks.filter((m) => m.kind === "pr");
  const baselines = data.marks.filter((m) => m.kind === "baseline" || m.kind === "volume");
  const garmin = data.marks.filter((m) => m.kind === "garmin");

  const compareItems = [...prs, ...baselines, ...garmin].slice(0, 12).map((item) => {
    const peers = data.marks.filter((row) => row.unit === item.unit);
    const config = SPORT_CONFIG[item.sport] ?? { color: "#8a1538", bg: "", label: item.sport };
    return {
      label: `${item.label} · ${config.label}`,
      value: item.raw,
      display: item.value,
      color: item.source === "garmin" ? SOURCE_COLORS.garmin : config.color,
      width: relativeWidth(peers.length ? peers : [item], item),
    };
  });

  return (
    <div className="grid gap-5">
      <div className="app-card grid gap-5 p-4">
        <ChartCard title="Comparative marks" subtitle="Relative scale within unit groups">
          <HorizontalCompareBars items={compareItems} />
        </ChartCard>
        <ChartCard title="PR timeline">
          <RecordsBarChart points={data.series.prTimeline} color="#8A1538" />
        </ChartCard>
      </div>

      {data.sports.map((sport) => {
        const config = SPORT_CONFIG[sport] ?? { label: sport, color: "#8a1538", bg: "rgba(138,21,56,0.06)" };
        const items = data.marks.filter((m) => m.sport === sport);
        if (!items.length) return null;
        return (
          <section key={sport} className="app-card grid gap-1 p-4">
            <div className="mb-2 flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: config.color }} />
              <h2 className="text-sm font-semibold" style={{ color: config.color }}>{config.label}</h2>
              <span className="ml-auto text-xs text-muted">{items.length}</span>
            </div>
            {items.map((item) => (
              <RecordBar
                key={`${item.kind}-${item.key}-${item.source ?? "x"}`}
                item={item}
                accentColor={item.source === "garmin" ? SOURCE_COLORS.garmin : config.color}
                width={relativeWidth(items, item)}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function GarminView({ data }: { data: RecordsBoardData }) {
  if (data.connection.garmin !== "connected" && !data.garminActivities.length && !data.garminDaily.length) {
    return (
      <div className="border border-dashed border-line px-4 py-8 text-center">
        <p className="font-semibold">No Garmin data yet</p>
        <p className="mt-1 text-sm text-muted">Connect and sync activities, daily summaries, and sleep.</p>
        <Link className="btn btn-primary mt-4" href="/devices">Connect Garmin</Link>
      </div>
    );
  }

  const sync = data.connection.garminLastSync
    ? new Date(data.connection.garminLastSync).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })
    : "awaiting sync";

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <div>
          <p className="text-sm font-semibold" style={{ color: "#007DC3" }}>Garmin Connect</p>
          <p className="mt-0.5 text-xs text-muted">
            Last sync {sync} · {data.garminActivities.length} activities · {data.garminDaily.length} daily rows
          </p>
        </div>
        <Link className="text-sm font-semibold text-maroon" href="/devices">Manage</Link>
      </div>

      <div className="app-card grid gap-5 p-4 lg:grid-cols-2">
        <ChartCard title="Steps">
          <RecordsAreaChart points={data.series.garminSteps} color="#007DC3" unit="steps" />
        </ChartCard>
        <ChartCard title="Resting HR">
          <RecordsAreaChart points={data.series.garminRhr} color="#8A1538" unit="bpm" />
        </ChartCard>
        <ChartCard title="Body battery">
          <RecordsAreaChart points={data.series.garminBodyBattery} color="#4BA3D9" />
        </ChartCard>
        <ChartCard title="Sleep score">
          <RecordsAreaChart points={data.series.garminSleepScore} color="#2f5d78" />
        </ChartCard>
        <ChartCard title="Overnight HRV">
          <RecordsAreaChart points={data.series.garminHrv} color="#2f6b4f" unit="ms" />
        </ChartCard>
        <ChartCard title="Training minutes">
          <RecordsBarChart points={data.series.activityDurationByWeek} color="#007DC3" unit="min" />
        </ChartCard>
      </div>

      {data.marks.filter((m) => m.kind === "garmin").length > 0 && (
        <section className="app-card grid gap-1 p-4">
          <h2 className="mb-2 text-sm font-semibold">Garmin marks</h2>
          {data.marks.filter((m) => m.kind === "garmin").map((item) => (
              <RecordBar
                key={item.key}
                item={item}
                accentColor={SOURCE_COLORS.garmin}
                width={relativeWidth(data.marks.filter((m) => m.kind === "garmin"), item)}
              />
          ))}
        </section>
      )}

      <section className="app-card grid gap-1 p-4">
        <h2 className="mb-2 text-sm font-semibold">Recent activities</h2>
        {data.garminActivities.slice(0, 10).map((activity) => (
          <Link
            key={activity.id}
            href={`/activities/${activity.id}`}
            className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-b-0 transition-colors hover:bg-elevated"
          >
            <div className="min-w-0">
              <p className="truncate font-semibold leading-tight">{activity.title || activity.activity_type || activity.sport}</p>
              <p className="text-xs text-muted">
                {(SPORT_CONFIG[normalizeSport(activity.activity_type || activity.sport)]?.label
                  ?? normalizeSport(activity.activity_type || activity.sport))}
                {" · "}
                {new Date(activity.started_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                {activity.distance_m ? ` · ${fmtDistance(Number(activity.distance_m))}` : ""}
              </p>
            </div>
            <p className="metric shrink-0 text-base font-bold" style={{ color: SOURCE_COLORS.garmin }}>
              {activity.duration_seconds ? fmtDuration(Number(activity.duration_seconds)) : "—"}
            </p>
          </Link>
        ))}
        {!data.garminActivities.length ? <p className="text-sm text-muted">No Garmin activities in this range.</p> : null}
      </section>
    </div>
  );
}

function TrendsView({ data }: { data: RecordsBoardData }) {
  return (
    <div className="app-card grid gap-5 p-4 lg:grid-cols-2">
      <ChartCard title="Weekly distance">
        <RecordsBarChart points={data.series.weeklyVolumeKm} color="#8A1538" unit="km" />
      </ChartCard>
      <ChartCard title="PR values">
        <RecordsAreaChart points={data.series.prTimeline} color="#8A1538" />
      </ChartCard>
      <ChartCard title="Steps">
        <RecordsAreaChart points={data.series.garminSteps} color="#007DC3" />
      </ChartCard>
      <ChartCard title="Sleep">
        <RecordsAreaChart points={data.series.garminSleepScore} color="#2f5d78" />
      </ChartCard>
      <ChartCard title="HRV">
        <RecordsAreaChart points={data.series.garminHrv} color="#2f6b4f" unit="ms" />
      </ChartCard>
      <ChartCard title="Body battery">
        <RecordsAreaChart points={data.series.garminBodyBattery} color="#4BA3D9" />
      </ChartCard>
    </div>
  );
}

function SportsView({ data }: { data: RecordsBoardData }) {
  return (
    <div className="grid gap-5">
      <div className="app-card grid gap-5 p-4 lg:grid-cols-2">
        <ChartCard title="Time by sport">
          <RecordsDonutChart slices={data.series.sportMix} centerLabel="min" />
        </ChartCard>
        <ChartCard title="Garmin minutes">
          <RecordsDonutChart slices={data.series.garminSportDuration} centerLabel="min" />
        </ChartCard>
      </div>

      {[...new Set([
        ...data.sports,
        ...data.garminActivities.map((a) => normalizeSport(a.activity_type || a.sport)),
        ...data.stravaActivities.map((a) => normalizeSport(a.sport_type ?? a.type)),
      ])].map((sport) => {
        const config = SPORT_CONFIG[sport] ?? { label: sport, color: "#8a1538", bg: "rgba(138,21,56,0.06)" };
        const sportMarks = data.marks.filter((m) => m.sport === sport);
        const garminActs = data.garminActivities.filter(
          (a) => normalizeSport(a.activity_type || a.sport) === sport,
        );
        const stravaActs = data.stravaActivities.filter(
          (a) => normalizeSport(a.sport_type ?? a.type) === sport,
        );
        const durationMin = garminActs.reduce((sum, row) => sum + Number(row.duration_seconds ?? 0) / 60, 0)
          + stravaActs.reduce((sum, row) => sum + row.moving_time / 60, 0);
        const distanceKm = garminActs.reduce((sum, row) => sum + Number(row.distance_m ?? 0), 0) / 1000
          + stravaActs.reduce((sum, row) => sum + row.distance, 0) / 1000;

        if (!sportMarks.length && !garminActs.length && !stravaActs.length) return null;

        return (
          <section key={sport} className="app-card grid gap-3 p-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: config.color }} />
                  <h2 className="text-sm font-semibold" style={{ color: config.color }}>{config.label}</h2>
                </div>
                <p className="mt-1 text-xs text-muted">
                  {sportMarks.length} marks · {garminActs.length + stravaActs.length} activities · {Math.round(durationMin)} min
                  {distanceKm > 0 ? ` · ${distanceKm.toFixed(1)} km` : ""}
                </p>
              </div>
            </div>

            {sportMarks.length > 0 ? (
              <HorizontalCompareBars
                items={sportMarks.map((item) => ({
                  label: item.label,
                  value: item.raw,
                  display: item.value,
                  color: item.source === "garmin" ? SOURCE_COLORS.garmin : config.color,
                  width: relativeWidth(sportMarks, item),
                }))}
              />
            ) : null}

            <div className="grid gap-1">
              {[...garminActs.slice(0, 4).map((activity) => ({
                key: activity.id,
                title: activity.title || activity.activity_type || config.label,
                meta: `${new Date(activity.started_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}${activity.distance_m ? ` · ${fmtDistance(Number(activity.distance_m))}` : ""}`,
                value: activity.duration_seconds ? fmtDuration(Number(activity.duration_seconds)) : "—",
                color: SOURCE_COLORS.garmin,
                href: `/activities/${activity.id}`,
              })),
              ...stravaActs.slice(0, 3).map((activity) => ({
                key: `strava-${activity.id}`,
                title: activity.name,
                meta: `${stravaTypeLabel(activity.sport_type ?? activity.type)} · ${new Date(activity.start_date_local ?? activity.start_date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}${activity.distance > 0 ? ` · ${fmtDistance(activity.distance)}` : ""}`,
                value: fmtDuration(activity.moving_time),
                color: SOURCE_COLORS.strava,
                href: "/more",
              }))].map((row) => (
                <Link key={row.key} href={row.href} className="flex items-center justify-between gap-3 border-b border-line py-2.5 last:border-b-0">
                  <div className="min-w-0">
                    <p className="truncate font-semibold leading-tight">{row.title}</p>
                    <p className="text-xs text-muted">{row.meta}</p>
                  </div>
                  <p className="metric shrink-0 text-base font-bold" style={{ color: row.color }}>{row.value}</p>
                </Link>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

export function RecordsBoard({ data }: { data: RecordsBoardData }) {
  const hasAnything =
    data.marks.length > 0
    || data.garminActivities.length > 0
    || data.garminDaily.length > 0
    || data.stravaActivities.length > 0;

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Suspense fallback={<div className="h-10 rounded-[var(--radius-sm)] bg-line/50" />}>
          <RecordsViewTabs view={data.view} />
        </Suspense>
        <RecordsRangeTabs view={data.view} range={data.range} />
      </div>

      {data.freshLabels.length > 0 && (
        <p className="text-sm text-muted">
          <span className="font-semibold text-maroon">New this week · </span>
          {data.freshLabels.join(" · ")}
        </p>
      )}

      {!hasAnything ? (
        <div className="border border-dashed border-line px-4 py-8 text-center">
          <p className="font-semibold">No records yet</p>
          <p className="mt-1 text-sm text-muted">
            Finish a session or connect Garmin / Strava to populate this board.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link className="btn btn-primary" href="/devices">Connect devices</Link>
            <Link className="btn btn-ghost" href="/more">More</Link>
          </div>
        </div>
      ) : (
        <>
          {data.view === "overview" ? <OverviewView data={data} /> : null}
          {data.view === "marks" ? <MarksView data={data} /> : null}
          {data.view === "garmin" ? <GarminView data={data} /> : null}
          {data.view === "trends" ? <TrendsView data={data} /> : null}
          {data.view === "sports" ? <SportsView data={data} /> : null}
        </>
      )}

      {data.connection.garmin !== "connected" && data.view !== "garmin" ? (
        <p className="text-center text-sm text-muted">
          <Link className="font-semibold text-maroon" href="/devices">Connect Garmin</Link>
          {" "}to pull watch activities, steps, sleep, and body battery.
        </p>
      ) : null}
    </div>
  );
}
