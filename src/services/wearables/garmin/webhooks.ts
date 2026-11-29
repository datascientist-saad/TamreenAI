import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  upsertGarminActivities,
  upsertGarminDailies,
  upsertGarminHrv,
  upsertGarminSleeps,
  upsertGarminUserMetrics,
} from "./sync";

export type GarminWebhookKind =
  | "dailies"
  | "sleeps"
  | "activities"
  | "activityDetails"
  | "hrv"
  | "epochs"
  | "bodyComps"
  | "stressDetails"
  | "pulseox"
  | "allDayRespiration"
  | "userMetrics"
  | "bloodPressures"
  | "healthSnapshot"
  | "moveIQActivities"
  | "mct"
  | "deregistrations"
  | "userPermissionsChange"
  | "unknown";

function dedupeKey(providerUserId: string, kind: string, fragment: string): string {
  return createHash("sha256").update(`${providerUserId}:${kind}:${fragment}`).digest("hex").slice(0, 48);
}

export function verifyGarminWebhookSecret(
  headerValue: string | null | undefined,
  configuredSecret: string | undefined,
): boolean {
  if (!configuredSecret) {
    // When no secret is configured, accept only in non-production for local wiring tests.
    return process.env.NODE_ENV !== "production";
  }
  if (!headerValue) return false;
  const a = Buffer.from(headerValue);
  const b = Buffer.from(configuredSecret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function extractUserId(entry: unknown): string | null {
  if (!entry || typeof entry !== "object") return null;
  const row = entry as Record<string, unknown>;
  const id = row.userId ?? row.user_id;
  return id == null ? null : String(id);
}

async function resolveTamreenUser(
  supabase: SupabaseClient,
  garminUserId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("wearable_connections")
    .select("user_id")
    .eq("provider", "garmin")
    .eq("external_athlete_id", garminUserId)
    .eq("status", "connected")
    .maybeSingle();
  return data?.user_id ?? null;
}

async function recordWebhookEvent(
  supabase: SupabaseClient,
  input: {
    kind: string;
    garminUserId: string | null;
    userId: string | null;
    dedupe: string;
    status: "received" | "queued" | "processed" | "failed" | "ignored";
    error?: string | null;
  },
) {
  await supabase.from("wearable_webhook_events").upsert({
    provider: "garmin",
    event_type: input.kind,
    garmin_user_id: input.garminUserId,
    user_id: input.userId,
    dedupe_key: input.dedupe,
    processing_status: input.status,
    error_sanitized: input.error ?? null,
    processed_at: input.status === "processed" || input.status === "ignored" ? new Date().toISOString() : null,
    attempt_count: 1,
  }, { onConflict: "provider,dedupe_key" });
}

/**
 * Process a Garmin push/ping payload.
 * Respond quickly from the route; this function should stay lean.
 * Does not store raw sensitive webhook bodies long-term.
 */
export async function processGarminWebhookPayload(
  supabase: SupabaseClient,
  body: Record<string, unknown>,
  options: {
    fetchCallback?: (url: string, garminUserId: string) => Promise<unknown>;
  } = {},
): Promise<{ processed: number; ignored: number; failed: number }> {
  let processed = 0;
  let ignored = 0;
  let failed = 0;

  const handlers: Array<{
    key: GarminWebhookKind;
    upsert: (supabase: SupabaseClient, userId: string, rows: unknown[]) => Promise<number>;
  }> = [
    { key: "dailies", upsert: upsertGarminDailies },
    { key: "sleeps", upsert: upsertGarminSleeps },
    { key: "activities", upsert: upsertGarminActivities },
    { key: "activityDetails", upsert: upsertGarminActivities },
    { key: "hrv", upsert: upsertGarminHrv },
    { key: "userMetrics", upsert: upsertGarminUserMetrics },
  ];

  for (const handler of handlers) {
    const entries = asArray(body[handler.key]);
    for (const entry of entries) {
      const garminUserId = extractUserId(entry);
      if (!garminUserId) {
        ignored += 1;
        continue;
      }
      const row = entry as Record<string, unknown>;
      const callbackURL = typeof row.callbackURL === "string" ? row.callbackURL : null;
      const fragment = callbackURL
        ?? String(row.summaryId ?? row.activityId ?? row.calendarDate ?? JSON.stringify(row).slice(0, 200));
      const dedupe = dedupeKey(garminUserId, handler.key, fragment);
      const userId = await resolveTamreenUser(supabase, garminUserId);
      if (!userId) {
        await recordWebhookEvent(supabase, {
          kind: handler.key,
          garminUserId,
          userId: null,
          dedupe,
          status: "ignored",
          error: "unknown_garmin_user",
        });
        ignored += 1;
        continue;
      }

      try {
        let rows: unknown[] = [entry];
        if (callbackURL && options.fetchCallback) {
          const fetched = await options.fetchCallback(callbackURL, garminUserId);
          rows = Array.isArray(fetched) ? fetched : [fetched];
        } else if (callbackURL && !options.fetchCallback) {
          // Ping without fetch capability — queue for later.
          await supabase.from("wearable_sync_jobs").upsert({
            user_id: userId,
            provider: "garmin",
            job_type: `ping_${handler.key}`,
            status: "queued",
            idempotency_key: dedupe,
            payload_meta: { callbackURL, garminUserId },
          }, { onConflict: "provider,idempotency_key" });
          await recordWebhookEvent(supabase, {
            kind: handler.key,
            garminUserId,
            userId,
            dedupe,
            status: "queued",
          });
          processed += 1;
          continue;
        }

        const count = await handler.upsert(supabase, userId, rows);
        await supabase.from("wearable_connections").update({
          last_sync_at: new Date().toISOString(),
          sync_status: "idle",
          last_error: null,
        }).eq("user_id", userId).eq("provider", "garmin");
        await recordWebhookEvent(supabase, {
          kind: handler.key,
          garminUserId,
          userId,
          dedupe,
          status: "processed",
        });
        processed += count > 0 ? count : 1;
      } catch (error) {
        failed += 1;
        await recordWebhookEvent(supabase, {
          kind: handler.key,
          garminUserId,
          userId,
          dedupe,
          status: "failed",
          error: error instanceof Error ? error.message.slice(0, 200) : "webhook_failed",
        });
      }
    }
  }

  // Deregistrations
  for (const entry of asArray(body.deregistrations)) {
    const garminUserId = extractUserId(entry);
    if (!garminUserId) continue;
    const userId = await resolveTamreenUser(supabase, garminUserId);
    const dedupe = dedupeKey(garminUserId, "deregistrations", "revoke");
    if (userId) {
      await supabase.from("garmin_credentials").delete().eq("user_id", userId);
      await supabase.from("wearable_connections").update({
        status: "error",
        last_error: "revoked",
        sync_status: "failed",
        external_athlete_id: garminUserId,
      }).eq("user_id", userId).eq("provider", "garmin");
    }
    await recordWebhookEvent(supabase, {
      kind: "deregistrations",
      garminUserId,
      userId,
      dedupe,
      status: "processed",
    });
    processed += 1;
  }

  return { processed, ignored, failed };
}
