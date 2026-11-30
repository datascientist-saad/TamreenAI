import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { garminServerConfig } from "@/services/wearables/garmin/config";
import { connectGarminPersonalMode } from "@/services/wearables/garmin/sync";

/**
 * Development-only Personal API link.
 * Completely separate from multi-user OAuth. Requires GARMIN_PERSONAL_MODE_ENABLED=true
 * and GARMIN_PERSONAL_API_KEY on the server — never exposed to the client.
 */
export async function POST(_request: NextRequest) {
  const supabase = await createClient();
  if (!supabase) return NextResponse.json({ ok: false, code: "missing-config" }, { status: 500 });
  const { data } = await supabase.auth.getUser();
  if (!data.user) return NextResponse.json({ ok: false, code: "auth" }, { status: 401 });

  const config = garminServerConfig();
  if (!config?.personalModeEnabled || !config.personalApiKey) {
    return NextResponse.json({ ok: false, code: "personal_only" }, { status: 400 });
  }

  const result = await connectGarminPersonalMode(supabase, data.user.id, config);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}

export async function GET(request: NextRequest) {
  // Convenience browser entry — same as server action.
  const supabase = await createClient();
  if (!supabase) return NextResponse.redirect(new URL("/devices?garmin=missing-config", request.url));
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", "/api/garmin/personal");
    return NextResponse.redirect(login);
  }
  const config = garminServerConfig();
  if (!config?.personalModeEnabled) {
    return NextResponse.redirect(new URL("/devices?garmin=personal_only", request.url));
  }
  const result = await connectGarminPersonalMode(supabase, data.user.id, config);
  return NextResponse.redirect(new URL(`/devices?garmin=${result.code}`, request.url));
}
