import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { garminRedirectUri } from "@/services/wearables/garmin/auth";
import { garminServerConfig } from "@/services/wearables/garmin/config";
import { completeGarminOAuth } from "@/services/wearables/garmin/sync";

function finish(request: NextRequest, code: string) {
  const response = NextResponse.redirect(new URL(`/devices?garmin=${encodeURIComponent(code)}`, request.url));
  response.cookies.set("garmin_oauth", "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/garmin",
    maxAge: 0,
  });
  return response;
}

function readOauthCookie(value: string | undefined): { state: string; userId: string; codeVerifier: string } | null {
  if (!value) return null;
  const parts = value.split(".");
  // state is base64url (no dots), uuid, then code_verifier (base64url, may be long)
  if (parts.length < 3) return null;
  const state = parts[0];
  const userId = parts[1];
  const codeVerifier = parts.slice(2).join(".");
  if (!state || !codeVerifier) return null;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  return { state, userId, codeVerifier };
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  if (!supabase) return finish(request, "missing-config");
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", "/devices");
    return NextResponse.redirect(login);
  }

  const config = garminServerConfig();
  if (!config) return finish(request, "missing-config");
  if (request.nextUrl.searchParams.get("error")) return finish(request, "denied");

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const cookie = readOauthCookie(request.cookies.get("garmin_oauth")?.value);
  if (!code || !state || !cookie || cookie.state !== state || cookie.userId !== data.user.id) {
    return finish(request, "state");
  }

  const redirectUri = garminRedirectUri(request.nextUrl.origin, config.redirectUri);
  const result = await completeGarminOAuth(supabase, data.user.id, {
    code,
    codeVerifier: cookie.codeVerifier,
    redirectUri,
  }, config);

  return finish(request, result.ok ? result.code : result.code);
}
