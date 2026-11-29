import Link from "next/link";
import {
  formatMilliHours,
  formatOptionalNumber,
  formatPercent,
  formatStrain,
  type WhoopMetricView,
} from "@/services/wearables/whoop";

function Tile({
  label,
  value,
  href,
}: {
  label: string;
  value: string;
  href?: string;
}) {
  const body = (
    <>
      <p className="text-xs text-muted">{label}</p>
      <p className="metric text-xl font-bold">{value}</p>
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="min-w-0 rounded-xl bg-paper px-3 py-2 transition-colors hover:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-maroon"
        aria-label={`${label}: ${value}. Open details.`}
      >
        {body}
      </Link>
    );
  }

  return <div className="min-w-0 rounded-xl bg-paper px-3 py-2">{body}</div>;
}

export function WhoopMetrics({
  metrics,
  compact = false,
}: {
  metrics: WhoopMetricView[];
  compact?: boolean;
}) {
  const latest = metrics[0];
  if (!latest) {
    return <p className="text-sm text-muted">No WHOOP days are stored yet. Sync to load recovery, strain, and sleep.</p>;
  }
  const tiles = [
    { label: "Recovery", value: formatPercent(latest.recoveryScore), href: "/analytics?metric=whoop&range=7d" },
    { label: "Strain", value: formatStrain(latest.strain), href: "/analytics?metric=load&range=7d" },
    { label: "Sleep", value: formatPercent(latest.sleepPerformancePercentage), href: "/health/metrics/sleep_score" },
    { label: "Asleep", value: formatMilliHours(latest.asleepMilli), href: "/health/metrics/sleep_score" },
    { label: "HRV", value: formatOptionalNumber(latest.hrvRmssdMilli, 0, " ms"), href: "/health/metrics/hrv" },
    { label: "Resting HR", value: formatOptionalNumber(latest.restingHeartRate, 0, " bpm"), href: "/health/metrics/resting_hr" },
  ];
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted">WHOOP · {latest.day}</p>
        {latest.userCalibrating ? <p className="text-sm text-muted">WHOOP is still calibrating recovery.</p> : null}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tiles.slice(0, compact ? 4 : tiles.length).map((tile) => (
          <Tile key={tile.label} label={tile.label} value={tile.value} href={tile.href} />
        ))}
      </div>
      {compact ? null : (
        <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Tile label="SpO2" value={formatPercent(latest.spo2Percentage)} href="/health" />
          <Tile label="Skin temp" value={formatOptionalNumber(latest.skinTempCelsius, 1, " °C")} href="/health" />
          <Tile label="Respiratory rate" value={formatOptionalNumber(latest.respiratoryRate, 1)} href="/health" />
          <Tile label="Sleep efficiency" value={formatPercent(latest.sleepEfficiencyPercentage)} href="/health/metrics/sleep_score" />
        </div>
      )}
      {compact || metrics.length < 2 ? null : (
        <ul className="grid gap-2">
          {metrics.slice(1, 8).map((metric) => (
            <li key={metric.cycleId}>
              <Link
                href="/analytics?metric=whoop&range=30d"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-paper px-3 py-2 text-sm transition-colors hover:bg-elevated"
              >
                <span className="font-semibold">{metric.day}</span>
                <span>Recovery {formatPercent(metric.recoveryScore)} · Strain {formatStrain(metric.strain)} · Sleep {formatMilliHours(metric.asleepMilli)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {compact ? <Link className="text-sm font-bold text-maroon" href="/recovery">Open recovery</Link> : null}
    </div>
  );
}
