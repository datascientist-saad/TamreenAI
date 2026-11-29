import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { garminAuthorizedFetchCallback } from "@/services/wearables/garmin/client";
import { garminServerConfig } from "@/services/wearables/garmin/config";
import { resolveAccessToken } from "@/services/wearables/garmin/sync";
import { processGarminWebhookPayload, verifyGarminWebhookSecret } from "@/services/wearables/garmin/webhooks";

/**
 * Garmin push/ping receiver.
 * Must return HTTP 200 quickly. Idempotent via wearable_webhook_events.dedupe_key.
 */
export async function POST(request: NextRequest) {
  const config = garminServerConfig();
  const secretHeader =
    request.headers.get("x-garmin-webhook-secret")
    ?? request.headers.get("authorization");
  if (!verifyGarminWebhookSecret(secretHeader, config?.webhookSecret)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json() as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const supabase = await createClient();
  if (!supabase) {
    // Acknowledge to avoid endless retries when the app is misconfigured; log locally.
    return NextResponse.json({ ok: true, deferred: true }, { status: 200 });
  }

  const result = await processGarminWebhookPayload(supabase, body, {
    fetchCallback: async (url, garminUserId) => {
      if (!config) throw new Error("missing-config");
      const { data: connection } = await supabase
        .from("wearable_connections")
        .select("user_id")
        .eq("provider", "garmin")
        .eq("external_athlete_id", garminUserId)
        .maybeSingle();
      if (!connection?.user_id) throw new Error("unknown_user");
      const resolved = await resolveAccessToken(supabase, connection.user_id, config, fetch, new Date());
      if ("error" in resolved) throw new Error(resolved.error);
      return garminAuthorizedFetchCallback(url, resolved.accessToken);
    },
  });

  return NextResponse.json({ ok: true, ...result }, { status: 200 });
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "tamreen-garmin-webhook",
    note: "Register this HTTPS URL in the Garmin Developer Portal endpoint configuration.",
  });
}
