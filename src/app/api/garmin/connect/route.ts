import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createGarminPkceSession, garminAuthorizeUrl, garminRedirectUri } from "@/services/wearables/garmin/auth";
import { garminServerConfig } from "@/services/wearables/garmin/config";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  if (!supabase) return NextResponse.redirect(new URL("/login?error=config", request.url));
  const { data } = await supabase.auth.getUser();
  if (!data.user) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", "/api/garmin/connect");
    return NextResponse.redirect(login);
  }

  const config = garminServerConfig();
  if (!config || !config.integrationEnabled || config.clientId === "personal-mode") {
    return NextResponse.redirect(new URL("/devices?garmin=missing-config", request.url));
  }

  const pkce = createGarminPkceSession();
  const redirectUri = garminRedirectUri(request.nextUrl.origin, config.redirectUri);
  const destination = garminAuthorizeUrl({
    clientId: config.clientId,
    redirectUri,
    state: pkce.state,
    codeChallenge: pkce.codeChallenge,
  });

  const response = NextResponse.redirect(destination);
  // Cookie holds state + user + code_verifier (server-only).
  response.cookies.set(
    "garmin_oauth",
    `${pkce.state}.${data.user.id}.${pkce.codeVerifier}`,
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/api/garmin",
      maxAge: 600,
    },
  );
  return response;
}
