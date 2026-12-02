import Link from "next/link";
import { Activity, Moon, RefreshCw, Watch } from "lucide-react";
import { connectGarminPersonalAction, disconnectGarminAction, syncGarminAction } from "@/server/garmin-actions";
import { garminNotice } from "@/services/wearables/garmin/auth";
import type { GarminSnapshot } from "@/services/wearables/garmin-load";

function syncedLabel(value: string | null) {
  if (!value) return "Not synced yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not synced yet";
  return `Last sync ${date.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}`;
}

function statusLabel(status: string, syncStatus: string, mode: string) {
  if (status === "connected" && syncStatus === "syncing") return "Synchronizing";
  if (status === "connected" && mode === "personal") return "Connected (Personal API)";
  if (status === "connected" && syncStatus === "awaiting_push") return "Connected · awaiting Garmin push";
  if (status === "connected" && syncStatus === "idle" && mode === "personal") return "Connected (Personal API)";
  if (status === "connected") return "Connected";
  if (status === "error") return "Needs reconnection";
  if (status === "pending") return "Pending";
  return "Not connected";
}

function missingConfigCopy(missing: string[] | undefined): string {
  const gaps = new Set(missing ?? []);
  const lines: string[] = [];
  if (gaps.has("personal_api_key")) lines.push("GARMIN_PERSONAL_API_KEY");
  if (gaps.has("personal_mode_flag")) lines.push("GARMIN_PERSONAL_MODE_ENABLED=true");
  if (gaps.has("encryption_key") && gaps.has("personal_api_key")) {
    lines.push("WEARABLE_TOKEN_ENCRYPTION_KEY (16+ chars) — or a Personal API key alone once the key is set");
  } else if (gaps.has("encryption_key")) {
    lines.push("WEARABLE_TOKEN_ENCRYPTION_KEY (16+ chars)");
  }
  if (!lines.length) {
    return "Garmin env vars are missing on this server. Add them in Vercel → Settings → Environment Variables (Production + Preview), then redeploy.";
  }
  return `Add these on Vercel (Production + Preview), then redeploy: ${lines.join(", ")}.`;
}

export function GarminConnectCard({
  configured,
  personalConfigured,
  snapshot,
  noticeCode,
  compact = false,
  missingConfig,
}: {
  configured: boolean;
  personalConfigured: boolean;
  snapshot: GarminSnapshot;
  noticeCode?: string;
  compact?: boolean;
  /** Non-secret checklist codes from garminConfigStatus().missing */
  missingConfig?: string[];
}) {
  const notice = garminNotice(noticeCode);
  const { connection, daily, sleep, recentActivities } = snapshot;
  const linked = connection.status === "connected" || connection.status === "error" || connection.status === "pending";
  const personalOnly = personalConfigured && !configured;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-bold">
            <Watch size={18} strokeWidth={1.75} aria-hidden />
            Garmin
          </p>
          <p className="mt-1 text-sm text-muted">
            {statusLabel(connection.status, connection.syncStatus, connection.mode)}
            {" · "}
            {syncedLabel(connection.lastSyncAt)}
          </p>
          {connection.mode === "personal" || personalOnly ? (
            <p className="mt-1 text-xs text-muted">Personal API — your Garmin account only.</p>
          ) : null}
        </div>
      </div>

      {!compact ? (
        <p className="text-sm text-muted">
          {personalOnly
            ? "Link your Garmin Personal API key to import your health and activity data. Passwords are never collected. Metrics appear only from your authorized Garmin account."
            : "Tamreen requests health and activity access so readiness and training can use your real Garmin data. Passwords are never collected. Metrics are never fabricated."}
        </p>
      ) : null}

      {notice ? <p className="text-sm">{notice}</p> : null}
      {connection.lastError ? <p className="text-sm text-danger">Last error: {connection.lastError}</p> : null}

      {linked && daily ? (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="Resting HR" value={daily.resting_heart_rate as number | null} unit="bpm" />
          <Metric
            label="Body Battery"
            value={(daily.body_battery_current ?? daily.body_battery_highest) as number | null}
            unit=""
          />
          <Metric label="Steps" value={daily.steps as number | null} unit="" />
          <Metric label="Stress" value={daily.stress_avg as number | null} unit="" />
        </dl>
      ) : null}

      {linked && sleep ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Moon size={14} strokeWidth={1.75} aria-hidden />
          Sleep {sleep.duration_seconds != null ? `${Math.round(Number(sleep.duration_seconds) / 3600 * 10) / 10} h` : "—"}
          {sleep.sleep_score != null ? ` · score ${sleep.sleep_score}` : ""}
          {sleep.overnight_hrv_ms != null ? ` · HRV ${sleep.overnight_hrv_ms} ms` : ""}
        </p>
      ) : null}

      {linked && recentActivities.length ? (
        <ul className="grid gap-1">
          {recentActivities.slice(0, 3).map((activity) => (
            <li key={String(activity.id)}>
              <Link className="flex items-center gap-2 text-sm hover:text-maroon" href={`/activities/${activity.id}`}>
                <Activity size={14} strokeWidth={1.75} aria-hidden />
                <span className="truncate">{String(activity.title ?? activity.sport)}</span>
                <span className="caption">{String(activity.started_at).slice(0, 10)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {personalConfigured && (!linked || connection.mode === "personal" || personalOnly) ? (
          <form action={connectGarminPersonalAction}>
            <button className="btn btn-primary" type="submit">
              {linked ? "Reconnect Personal API" : "Link Personal API"}
            </button>
          </form>
        ) : null}

        {configured ? (
          <a className={personalConfigured ? "btn btn-ghost" : "btn btn-primary"} href="/api/garmin/connect">
            {linked && connection.mode !== "personal" ? "Reconnect Garmin OAuth" : "Connect Garmin OAuth"}
          </a>
        ) : null}

        {!configured && !personalConfigured ? (
          <p className="text-sm text-muted">{missingConfigCopy(missingConfig)}</p>
        ) : null}

        {linked ? (
          <form action={syncGarminAction}>
            <button className="btn btn-ghost" type="submit">
              <RefreshCw size={14} strokeWidth={1.75} className="mr-1 inline" aria-hidden />
              Sync Now
            </button>
          </form>
        ) : null}
        {linked ? (
          <form action={disconnectGarminAction}>
            <button className="btn btn-ghost" type="submit">Disconnect</button>
          </form>
        ) : null}
        <Link className="btn btn-ghost" href="/devices">Device details</Link>
      </div>
    </div>
  );
}

function Metric({ label, value, unit }: { label: string; value: number | null | undefined; unit: string }) {
  return (
    <div className="rounded-[var(--radius-sm)] bg-elevated px-2.5 py-2">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className="metric text-lg font-bold">
        {value == null ? "—" : value}
        {value != null && unit ? <span className="ml-1 text-xs font-medium text-muted">{unit}</span> : null}
      </dd>
    </div>
  );
}
