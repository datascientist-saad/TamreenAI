import Link from "next/link";
import { PageFrame } from "@/components/page";
import { GarminConnectCard } from "@/features/garmin/connect-card";
import { StravaConnect } from "@/features/settings/strava-connect";
import { WhoopConnect } from "@/features/settings/whoop-connect";
import { requireUser } from "@/server/guard";
import { garminConfiguredForOauth, garminConfiguredForPersonal, garminConfigStatus, garminServerConfig } from "@/services/wearables/garmin/config";
import { loadGarminSnapshot } from "@/services/wearables/garmin-load";
import { loadStravaSnapshot } from "@/services/wearables/strava-load";
import { loadWhoopSnapshot } from "@/services/wearables/whoop-load";
import { wearableProviders } from "@/services/wearables/providers";

export default async function DevicesPage({
  searchParams,
}: {
  searchParams: Promise<{ garmin?: string; whoop?: string; strava?: string }>;
}) {
  const query = await searchParams;
  const { supabase, user } = await requireUser();
  const config = garminServerConfig();
  const garminStatus = garminConfigStatus();
  const [garmin, whoop, strava] = await Promise.all([
    loadGarminSnapshot(supabase, user.id, 8),
    loadWhoopSnapshot(supabase, user.id, 1),
    loadStravaSnapshot(supabase, user.id),
  ]);

  const futureProviders = wearableProviders.filter(
    (p) => !["garmin", "whoop", "strava"].includes(p.id),
  );

  return (
    <PageFrame
      eyebrow="Settings"
      title="Connected devices"
      lede="Wearables feed readiness, training load, and activity history. Only authorized providers sync — Tamreen never invents metrics."
    >
      <section className="app-card p-4">
        <GarminConnectCard
          configured={garminConfiguredForOauth()}
          personalConfigured={garminConfiguredForPersonal()}
          snapshot={garmin}
          noticeCode={query.garmin}
          missingConfig={garminStatus.missing}
        />
        {garmin.connection.status === "connected" ? (
          <div className="mt-4 grid gap-2 border-t border-line pt-4 text-sm">
            <h3 className="font-semibold">Permissions & capabilities</h3>
            <p className="text-muted">
              {garmin.connection.mode === "personal"
                ? "Personal API mode is active for your Garmin account."
                : `Scopes: ${garmin.connection.grantedScopes.length ? garmin.connection.grantedScopes.join(", ") : "Default API scopes from app configuration"}`}
            </p>
            <ul className="grid gap-1 text-muted">
              {(garmin.connection.capabilities.notes ?? []).map((note) => (
                <li key={note}>· {note}</li>
              ))}
            </ul>
            <p className="text-muted">
              Health sync {garmin.connection.capabilities.healthSync ? "on" : "off"} ·
              Activities {garmin.connection.capabilities.activitySync ? "on" : "off"} ·
              Workout export {garmin.connection.capabilities.workoutExport ? "on" : "off"} ·
              Live streaming {garmin.connection.capabilities.liveStreaming ? "on" : "off (SDK required)"}
            </p>
            {garmin.connection.mode !== "personal" ? (
              <p className="text-xs text-muted">
                Webhook URL for Garmin Developer Portal: <code>/api/garmin/webhook</code>
                {config?.webhookSecret ? "" : " · set GARMIN_WEBHOOK_SECRET before production."}
              </p>
            ) : (
              <p className="text-xs text-muted">
                Personal API uses pull sync. Use Sync Now after your device uploads to Garmin Connect.
              </p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Link className="btn btn-ghost" href="/health">Body & health</Link>
              <Link className="btn btn-ghost" href="/recovery">Readiness</Link>
              <Link className="btn btn-ghost" href="/settings#export">Export / delete data</Link>
            </div>
          </div>
        ) : null}
      </section>

      <section className="app-card p-4">
        <h2 className="font-bold">WHOOP</h2>
        <WhoopConnect
          configured={Boolean(process.env.WHOOP_CLIENT_ID && process.env.WHOOP_CLIENT_SECRET)}
          connection={whoop.connection}
          metrics={whoop.metrics}
          noticeCode={query.whoop}
        />
      </section>

      <section className="app-card p-4">
        <h2 className="font-bold">Strava</h2>
        <StravaConnect
          configured={Boolean(process.env.STRAVA_CLIENT_ID && process.env.STRAVA_CLIENT_SECRET)}
          connection={strava.connection}
          noticeCode={query.strava}
        />
      </section>

      <section className="app-card p-4">
        <h2 className="font-bold">Coming later</h2>
        <p className="mb-3 text-sm text-muted">
          Architecture supports these providers. They are not connected and are not shown as working.
        </p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {futureProviders.map((provider) => (
            <li key={provider.id} className="flex items-center justify-between rounded-[var(--radius-sm)] bg-elevated px-3 py-2 text-sm">
              <span>{provider.displayName}</span>
              <span className="text-muted">Not connected</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="app-card p-4">
        <h2 className="font-bold">Privacy</h2>
        <p className="text-sm text-muted">
          Wearable tokens are encrypted at rest. Health rows are isolated with Row Level Security.
          Disconnecting Garmin deregisters the user with Garmin when possible and withdraws consent.
          Use Settings → Data export to download or request deletion of imported health data.
        </p>
      </section>
    </PageFrame>
  );
}
