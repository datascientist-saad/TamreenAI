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
    <section className="app-card grid gap-3 p-4">
      <div>
        <h2 className="text-sm font-extrabold uppercase tracking-widest text-muted">{title}</h2>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {children}
    </section>
  );
}

function KpiGrid({ kpis }: { kpis: RecordsBoardData["kpis"] }) {
  const accents: Record<RecordsBoardData["kpis"][number]["accent"], string> = {
    maroon: "bg-maroon/10 text-maroon",
    gold: "bg-gold/20 text-[#6d5428] dark:text-gold",
    muted: "bg-line text-muted",
    success: "bg-success-soft text-success",
    garmin: "bg-[#007DC3]/10 text-[#007DC3]",
    strava: "bg-[#fc4c02]/10 text-[#fc4c02]",
  };
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {kpis.map((kpi) => (
        <div key={kpi.label} className={`rounded-2xl px-3 py-3 ${accents[kpi.accent]}`}>
          <p className="metric text-2xl font-extrabold">{kpi.value}</p>
          <p className="text-xs font-semibold uppercase tracking-wide opacity-80">{kpi.label}</p>
          {kpi.hint ? <p className="mt-1 text-[11px] opacity-70">{kpi.hint}</p> : null}
        </div>
      ))}
    </div>
  );
}

function RecordBar({
  item,
  accentColor,
  accentBg,
  width,
}: {
  item: RecordMark;
  accentColor: string;
  accentBg: string;
  width: number;
}) {
  const badgeLabel =
    item.kind === "pr" ? "PR"
      : item.kind === "volume" ? "Volume"
        : item.kind === "garmin" ? "Garmin"
          : "Baseline";
  const badgeStyle =
    item.kind === "pr" || item.kind === "garmin"
      ? { background: accentColor, color: "white" }
      : item.kind === "volume"
        ? { background: "rgba(201,168,118,0.3)", color: "#6d5428" }
        : { background: accentBg, color: accentColor };

  return (
    <div className="grid gap-2 rounded-2xl bg-paper px-3 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-block shrink-0 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-widest" style={badgeStyle}>
              {badgeLabel}
            </span>
            {item.dataOrigin === "demo" ? <span className="text-[10px] font-semibold uppercase tracking-wider text-muted">demo</span> : null}
            {item.source === "garmin" ? <span className="text-[10px] font-semibold uppercase tracking-wider" style={{ color: SOURCE_COLORS.garmin }}>watch</span> : null}
          </div>
          <p className="mt-1 font-bold capitalize leading-tight">{item.label}</p>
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
        <p className="metric shrink-0 text-2xl font-extrabold" style={{ color: accentColor }}>{item.value}</p>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-line/70">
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
        <section className="grid gap-3">
          <h2 className="text-sm font-extrabold uppercase tracking-widest text-muted">Highlight board</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.highlights.map((item, index) => {
              const config = SPORT_CONFIG[item.sport] ?? { label: item.sport, color: "#8a1538", bg: "rgba(138,21,56,0.06)" };
              const color = item.source === "garmin" ? SOURCE_COLORS.garmin : config.color;
              return (
                <article
                  key={`${item.sport}-${item.key}-${item.kind}-${index}`}
                  className="relative overflow-hidden rounded-[1.4rem] border border-line bg-card p-4"
                  style={{ background: `linear-gradient(160deg, ${config.bg}, transparent 70%)` }}
                >
                  <p className="text-xs font-bold uppercase tracking-widest text-muted">
                    #{index + 1} · {config.label}
                    {item.source === "garmin" ? " · Garmin" : ""}
                  </p>
                  <p className="mt-2 font-bold capitalize">{item.label}</p>
                  <p className="metric mt-3 text-3xl font-extrabold" style={{ color }}>{item.value}</p>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Weekly volume" subtitle="Distance from Garmin + Strava activities">
          <RecordsBarChart points={data.series.weeklyVolumeKm} color="#8A1538" unit="km" />
        </ChartCard>
        <ChartCard title="Source mix" subtitle="Where this board’s data comes from">
          <RecordsDonutChart slices={data.series.sourceMix} centerLabel="items" />
        </ChartCard>
        <ChartCard title="Sport time" subtitle="Minutes by sport in range">
          <RecordsDonutChart slices={data.series.sportMix} centerLabel="min" />
        </ChartCard>
        <ChartCard title="Garmin body battery" subtitle="Daily peak when Garmin provides it">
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
      <ChartCard title="Comparative marks" subtitle="Relative scale within unit groups">
        <HorizontalCompareBars items={compareItems} />
      </ChartCard>

      <ChartCard title="PR timeline" subtitle="Logged personal records over the selected window">
        <RecordsBarChart points={data.series.prTimeline} color="#8A1538" />
      </ChartCard>

      {data.sports.map((sport) => {
        const config = SPORT_CONFIG[sport] ?? { label: sport, color: "#8a1538", bg: "rgba(138,21,56,0.06)" };
        const items = data.marks.filter((m) => m.sport === sport);
        if (!items.length) return null;
        return (
          <section key={sport} className="app-card grid gap-3 p-4">
            <div className="flex items-center gap-2">
              <span className="inline-block h-3 w-3 rounded-full" style={{ background: config.color }} />
              <h2 className="text-sm font-extrabold uppercase tracking-widest" style={{ color: config.color }}>
                {config.label}
              </h2>
              <span className="ml-auto text-xs font-semibold text-muted">{items.length} marks</span>
            </div>
            <div className="grid gap-3">
              {items.map((item) => (
                <RecordBar
                  key={`${item.kind}-${item.key}-${item.source ?? "x"}`}
                  item={item}
                  accentColor={item.source === "garmin" ? SOURCE_COLORS.garmin : config.color}
                  accentBg={config.bg}
                  width={relativeWidth(items, item)}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function GarminView({ data }: { data: RecordsBoardData }) {
  if (data.connection.garmin !== "connected" && !data.garminActivities.length && !data.garminDaily.length) {
    return (
      <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
        <p className="font-bold">No Garmin data on this board yet.</p>
        <p className="mt-1 text-sm text-muted">Connect Garmin and sync activities, daily summaries, and sleep.</p>
        <Link className="btn btn-primary mt-4" href="/devices">Connect Garmin</Link>
      </div>
    );
  }

  const sync = data.connection.garminLastSync
    ? new Date(data.connection.garminLastSync).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })
    : "awaiting sync";

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#007DC3]/10 px-4 py-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest" style={{ color: "#007DC3" }}>Garmin Connect</p>
          <p className="mt-1 text-sm text-muted">Last sync {sync} · {data.garminActivities.length} activities · {data.garminDaily.length} daily rows</p>
        </div>
        <Link className="text-sm font-bold" style={{ color: "#007DC3" }} href="/devices">Manage</Link>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Steps" subtitle="Daily steps from Garmin">
          <RecordsAreaChart points={data.series.garminSteps} color="#007DC3" unit="steps" />
        </ChartCard>
        <ChartCard title="Resting heart rate" subtitle="Provider values only — never fabricated">
          <RecordsAreaChart points={data.series.garminRhr} color="#8A1538" unit="bpm" />
        </ChartCard>
        <ChartCard title="Body battery peak" subtitle="Highest body battery each day">
          <RecordsAreaChart points={data.series.garminBodyBattery} color="#4BA3D9" />
        </ChartCard>
        <ChartCard title="Sleep score" subtitle="Overnight sleep score when Garmin supplies it">
          <RecordsAreaChart points={data.series.garminSleepScore} color="#2f5d78" />
        </ChartCard>
        <ChartCard title="Overnight HRV" subtitle="Milliseconds when available">
          <RecordsAreaChart points={data.series.garminHrv} color="#2f6b4f" unit="ms" />
        </ChartCard>
        <ChartCard title="Stress average" subtitle="Daily stress average">
          <RecordsAreaChart points={data.series.garminStress} color="#9a6b1f" />
        </ChartCard>
        <ChartCard title="Active calories" subtitle="Calories attributed to activity">
          <RecordsBarChart points={data.series.garminActiveCalories} color="#007DC3" unit="kcal" />
        </ChartCard>
        <ChartCard title="Training minutes by week" subtitle="Garmin activity duration">
          <RecordsBarChart points={data.series.activityDurationByWeek} color="#007DC3" unit="min" />
        </ChartCard>
        <ChartCard title="Garmin sport mix" subtitle="Minutes by sport from Garmin activities">
          <RecordsDonutChart slices={data.series.garminSportDuration} centerLabel="min" />
        </ChartCard>
      </div>

      {data.marks.filter((m) => m.kind === "garmin").length > 0 && (
        <ChartCard title="Garmin-derived marks" subtitle="Best distance, duration, pace, power, and TSS in range">
          <div className="grid gap-3 sm:grid-cols-2">
            {data.marks.filter((m) => m.kind === "garmin").map((item) => {
              const config = SPORT_CONFIG[item.sport] ?? { label: item.sport, color: SOURCE_COLORS.garmin, bg: "rgba(0,125,195,0.08)" };
              return (
                <RecordBar
                  key={item.key}
                  item={item}
                  accentColor={SOURCE_COLORS.garmin}
                  accentBg={config.bg}
                  width={relativeWidth(data.marks.filter((m) => m.kind === "garmin"), item)}
                />
              );
            })}
          </div>
        </ChartCard>
      )}

      <ChartCard title="Recent Garmin activities" subtitle="Pulled from wearable_external_activities">
        <div className="grid gap-2">
          {data.garminActivities.slice(0, 12).map((activity) => (
            <Link
              key={activity.id}
              href={`/activities/${activity.id}`}
              className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-3 py-3 transition-colors hover:bg-elevated"
            >
              <div className="min-w-0">
                <p className="truncate font-bold leading-tight">{activity.title || activity.activity_type || activity.sport}</p>
                <p className="text-xs text-muted">
                  {(SPORT_CONFIG[activity.sport]?.label ?? activity.sport)}
                  {" · "}
                  {new Date(activity.started_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                  {activity.distance_m ? ` · ${fmtDistance(Number(activity.distance_m))}` : ""}
                  {activity.avg_heart_rate ? ` · ${activity.avg_heart_rate} bpm` : ""}
                </p>
              </div>
              <p className="metric shrink-0 text-lg font-extrabold" style={{ color: SOURCE_COLORS.garmin }}>
                {activity.duration_seconds ? fmtDuration(Number(activity.duration_seconds)) : "—"}
              </p>
            </Link>
          ))}
          {!data.garminActivities.length ? <p className="text-sm text-muted">No Garmin activities in this range.</p> : null}
        </div>
      </ChartCard>
    </div>
  );
}

function TrendsView({ data }: { data: RecordsBoardData }) {
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <ChartCard title="Weekly distance" subtitle="Combined Garmin + Strava volume">
        <RecordsBarChart points={data.series.weeklyVolumeKm} color="#8A1538" unit="km" />
      </ChartCard>
      <ChartCard title="PR values over time" subtitle="Numeric PR values as logged">
        <RecordsAreaChart points={data.series.prTimeline} color="#8A1538" />
      </ChartCard>
      <ChartCard title="Steps trend" subtitle="Garmin daily steps">
        <RecordsAreaChart points={data.series.garminSteps} color="#007DC3" />
      </ChartCard>
      <ChartCard title="Sleep score trend" subtitle="Garmin overnight score">
        <RecordsAreaChart points={data.series.garminSleepScore} color="#2f5d78" />
      </ChartCard>
      <ChartCard title="HRV trend" subtitle="Overnight HRV when present">
        <RecordsAreaChart points={data.series.garminHrv} color="#2f6b4f" unit="ms" />
      </ChartCard>
      <ChartCard title="RHR trend" subtitle="Resting heart rate">
        <RecordsAreaChart points={data.series.garminRhr} color="#8A1538" unit="bpm" />
      </ChartCard>
      <ChartCard title="Body battery" subtitle="Daily peak">
        <RecordsAreaChart points={data.series.garminBodyBattery} color="#4BA3D9" />
      </ChartCard>
      <ChartCard title="Active calories" subtitle="Garmin active energy">
        <RecordsBarChart points={data.series.garminActiveCalories} color="#c9a876" unit="kcal" />
      </ChartCard>
    </div>
  );
}

function SportsView({ data }: { data: RecordsBoardData }) {
  return (
    <div className="grid gap-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Time by sport" subtitle="Minutes across Garmin + Strava">
          <RecordsDonutChart slices={data.series.sportMix} centerLabel="min" />
        </ChartCard>
        <ChartCard title="Garmin sport minutes" subtitle="Watch-recorded sessions only">
          <RecordsDonutChart slices={data.series.garminSportDuration} centerLabel="min" />
        </ChartCard>
      </div>

      {[...new Set([
        ...data.sports,
        ...data.garminActivities.map((a) => normalizeSport(a.sport || a.activity_type)),
        ...data.stravaActivities.map((a) => normalizeSport(a.sport_type ?? a.type)),
      ])].map((sport) => {
        const config = SPORT_CONFIG[sport] ?? { label: sport, color: "#8a1538", bg: "rgba(138,21,56,0.06)" };
        const sportMarks = data.marks.filter((m) => m.sport === sport);
        const garminActs = data.garminActivities.filter(
          (a) => normalizeSport(a.sport || a.activity_type) === sport,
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
          <section key={sport} className="app-card grid gap-4 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-block h-3 w-3 rounded-full" style={{ background: config.color }} />
                  <h2 className="text-sm font-extrabold uppercase tracking-widest" style={{ color: config.color }}>
                    {config.label}
                  </h2>
                </div>
                <p className="mt-1 text-sm text-muted">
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

            <div className="grid gap-2">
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
                <Link key={row.key} href={row.href} className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-bold leading-tight">{row.title}</p>
                    <p className="text-xs text-muted">{row.meta}</p>
                  </div>
                  <p className="metric shrink-0 text-lg font-extrabold" style={{ color: row.color }}>{row.value}</p>
                </Link>
              ))}
            </div>
          </section>
        );
      })}

      {data.stravaActivities.length > 0 && (
        <ChartCard title="Strava feed" subtitle="Activities overlapping this range">
          <div className="grid gap-2">
            {data.stravaActivities.slice(0, 6).map((activity) => (
              <div key={activity.id} className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-3 py-3">
                <div className="min-w-0">
                  <p className="truncate font-bold leading-tight">{activity.name}</p>
                  <p className="text-xs text-muted">
                    {stravaTypeLabel(activity.sport_type ?? activity.type)}
                    {" · "}
                    {new Date(activity.start_date_local ?? activity.start_date).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                    })}
                    {activity.distance > 0 ? ` · ${fmtDistance(activity.distance)}` : ""}
                  </p>
                </div>
                <p className="metric shrink-0 text-lg font-extrabold" style={{ color: SOURCE_COLORS.strava }}>
                  {fmtDuration(activity.moving_time)}
                </p>
              </div>
            ))}
          </div>
        </ChartCard>
      )}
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
    <div className="grid gap-5">
      <Suspense fallback={<div className="h-10 rounded-full bg-line/50" />}>
        <RecordsViewTabs view={data.view} />
      </Suspense>
      <RecordsRangeTabs view={data.view} range={data.range} />

      {data.freshLabels.length > 0 && (
        <div className="rounded-2xl bg-gradient-to-r from-gold/30 to-maroon/10 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-widest text-maroon">New this week</p>
          <p className="mt-1 font-bold">{data.freshLabels.join(" · ")}</p>
        </div>
      )}

      {!hasAnything ? (
        <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
          <p className="font-bold">No records yet.</p>
          <p className="mt-1 text-sm text-muted">
            Finish a lift, timed run, FTP test, or swim — and connect Garmin or Strava to pull activity history into this analytical board.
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
        <div className="rounded-2xl border border-dashed border-line px-4 py-4 text-center">
          <p className="text-sm font-semibold">Connect Garmin on Devices to pull watch activities, steps, sleep, and body battery into Records.</p>
        </div>
      ) : null}
    </div>
  );
}
