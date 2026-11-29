/**
 * Official Garmin Connect Developer Program OAuth 2.0 PKCE.
 * Spec: https://developerportal.garmin.com/sites/default/files/OAuth2PKCE.pdf
 *
 * Authorize: GET https://connect.garmin.com/oauth2Confirm
 * Token:     POST https://connectapi.garmin.com/di-oauth2-service/oauth/token
 *
 * Personal API (single-account, non-commercial) is separate — see personal.ts.
 */

import { createOauthState, createPkceChallenge, createPkceVerifier } from "../core/crypto";

export const GARMIN_AUTHORIZE_URL = "https://connect.garmin.com/oauth2Confirm";
export const GARMIN_TOKEN_URL = "https://connectapi.garmin.com/di-oauth2-service/oauth/token";
export const GARMIN_USER_ID_URL = "https://apis.garmin.com/wellness-api/rest/user/id";
export const GARMIN_USER_PERMISSIONS_URL = "https://apis.garmin.com/wellness-api/rest/user/permissions";
export const GARMIN_DEREGISTRATION_URL = "https://apis.garmin.com/wellness-api/rest/user/registration";

/** Personal API token endpoint (own data only). */
export const GARMIN_PERSONAL_TOKEN_URL =
  "https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token";

export class GarminHttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GarminHttpError";
    this.status = status;
  }
}

export interface GarminTokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  refreshTokenExpiresIn: number | null;
  scope: string;
  jti?: string;
}

export interface GarminPkceSession {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
}

export function createGarminPkceSession(): GarminPkceSession {
  const codeVerifier = createPkceVerifier();
  return {
    state: createOauthState(),
    codeVerifier,
    codeChallenge: createPkceChallenge(codeVerifier),
  };
}

export function garminRedirectUri(origin: string, configured?: string): string {
  const override = configured?.trim();
  if (override) return override;
  return `${origin.replace(/\/$/, "")}/api/garmin/callback`;
}

export function garminAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(GARMIN_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  return url.toString();
}

function parseTokenPayload(payload: Record<string, unknown>): GarminTokenSet {
  const accessToken = String(payload.access_token ?? "");
  if (!accessToken) throw new GarminHttpError(502, "Garmin token response missing access_token.");
  const refresh = payload.refresh_token == null ? null : String(payload.refresh_token);
  const expiresIn = Number(payload.expires_in ?? 86_400);
  const refreshExpires = payload.refresh_token_expires_in == null
    ? null
    : Number(payload.refresh_token_expires_in);
  return {
    accessToken,
    refreshToken: refresh,
    expiresIn: Number.isFinite(expiresIn) ? expiresIn : 86_400,
    refreshTokenExpiresIn: refreshExpires != null && Number.isFinite(refreshExpires) ? refreshExpires : null,
    scope: String(payload.scope ?? ""),
    jti: payload.jti == null ? undefined : String(payload.jti),
  };
}

export async function exchangeGarminAuthorizationCode(input: {
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}, fetchImpl: typeof fetch = fetch): Promise<GarminTokenSet> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: input.clientId,
    client_secret: input.clientSecret,
    code: input.code,
    code_verifier: input.codeVerifier,
    redirect_uri: input.redirectUri,
  });
  const response = await fetchImpl(GARMIN_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new GarminHttpError(response.status, `Garmin token exchange failed (${response.status}).`);
  }
  return parseTokenPayload(payload);
}

export async function refreshGarminAccessToken(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}, fetchImpl: typeof fetch = fetch): Promise<GarminTokenSet> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: input.clientId,
    client_secret: input.clientSecret,
    refresh_token: input.refreshToken,
  });
  const response = await fetchImpl(GARMIN_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new GarminHttpError(response.status, `Garmin token refresh failed (${response.status}).`);
  }
  return parseTokenPayload(payload);
}

export async function fetchGarminUserId(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const response = await fetchImpl(GARMIN_USER_ID_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new GarminHttpError(response.status, `Garmin user id lookup failed (${response.status}).`);
  }
  const payload = await response.json() as { userId?: string | number };
  const id = payload.userId == null ? "" : String(payload.userId);
  if (!id) throw new GarminHttpError(502, "Garmin user id missing.");
  return id;
}

export async function fetchGarminPermissions(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  const response = await fetchImpl(GARMIN_USER_PERMISSIONS_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    // Permissions endpoint may be unavailable on some tiers; do not invent scopes.
    if (response.status === 404 || response.status === 403) return [];
    throw new GarminHttpError(response.status, `Garmin permissions lookup failed (${response.status}).`);
  }
  const payload = await response.json().catch(() => null);
  if (Array.isArray(payload)) return payload.map(String);
  if (payload && typeof payload === "object" && Array.isArray((payload as { permissions?: unknown }).permissions)) {
    return ((payload as { permissions: unknown[] }).permissions).map(String);
  }
  return [];
}

/** Obtain a short-lived access token from a Personal API key (own account only). */
export async function exchangePersonalApiKey(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GarminTokenSet> {
  const response = await fetchImpl(GARMIN_PERSONAL_TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `ApiKey ${apiKey}` },
  });
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new GarminHttpError(response.status, `Garmin personal token exchange failed (${response.status}).`);
  }
  // Personal tokens last ~24h; no refresh token.
  if (payload.access_token) return parseTokenPayload({ ...payload, refresh_token: null, expires_in: payload.expires_in ?? 86_400 });
  // Some responses nest the token.
  const nested = payload.accessToken ?? payload.token;
  if (typeof nested === "string" && nested) {
    return {
      accessToken: nested,
      refreshToken: null,
      expiresIn: Number(payload.expires_in ?? 86_400),
      refreshTokenExpiresIn: null,
      scope: "personal",
    };
  }
  throw new GarminHttpError(502, "Garmin personal token response missing access token.");
}

export function garminNotice(code: string | undefined): string | null {
  if (!code) return null;
  const messages: Record<string, string> = {
    connected: "Garmin connected. Initial synchronization will begin when push or backfill data arrives.",
    synced: "Garmin sync job recorded.",
    disconnected: "Garmin disconnected. Imported history remains until you delete it.",
    denied: "Garmin authorization was denied.",
    state: "Garmin authorization state did not match. Try connecting again.",
    exchange: "Garmin could not exchange the authorization code.",
    profile: "Garmin connected but the user id could not be verified.",
    "missing-config": "Garmin integration is not configured on this server.",
    disabled: "Garmin integration is disabled (GARMIN_INTEGRATION_ENABLED).",
    revoked: "Garmin access was revoked. Reconnect to continue syncing.",
    expired: "Garmin authorization expired. Reconnect to continue.",
    personal_only: "Personal API mode is for your own Garmin account only — not multi-user OAuth.",
    personal_connected: "Personal Garmin API linked for development. Keep this separate from commercial OAuth.",
    export_disabled: "Workout export to Garmin is disabled until Training API access is enabled.",
    live_unsupported: "True live streaming requires authorized Companion SDK access on a native app.",
  };
  return messages[code] ?? null;
}
