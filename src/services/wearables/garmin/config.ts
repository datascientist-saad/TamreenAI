import "server-only";
import { resolveGarminTokenSecret } from "./token-secret";

export interface GarminServerConfig {
  clientId: string;
  clientSecret: string;
  tokenSecret: string;
  redirectUri?: string;
  webhookSecret?: string;
  integrationEnabled: boolean;
  personalModeEnabled: boolean;
  liveStreamingEnabled: boolean;
  workoutExportEnabled: boolean;
  personalApiKey?: string;
}

export type GarminConfigGap =
  | "personal_api_key"
  | "personal_mode_flag"
  | "encryption_key"
  | "oauth_client"
  | "integration_flag";

export interface GarminConfigStatus {
  oauthReady: boolean;
  personalReady: boolean;
  missing: GarminConfigGap[];
}

export { resolveGarminTokenSecret } from "./token-secret";

/**
 * Business / multi-user Connect Developer Program credentials.
 * Personal mode uses GARMIN_PERSONAL_API_KEY separately and must stay isolated.
 */
export function garminServerConfig(): GarminServerConfig | null {
  const integrationEnabled = process.env.GARMIN_INTEGRATION_ENABLED === "true";
  const personalModeEnabled = process.env.GARMIN_PERSONAL_MODE_ENABLED === "true";
  const liveStreamingEnabled = process.env.GARMIN_LIVE_STREAMING_ENABLED === "true";
  const workoutExportEnabled = process.env.GARMIN_WORKOUT_EXPORT_ENABLED === "true";

  const clientId = process.env.GARMIN_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GARMIN_CLIENT_SECRET?.trim() ?? "";
  const personalApiKey = process.env.GARMIN_PERSONAL_API_KEY?.trim() || undefined;
  const tokenSecret = resolveGarminTokenSecret(personalApiKey);
  const redirectUri = process.env.GARMIN_REDIRECT_URI?.trim() || undefined;
  const webhookSecret = process.env.GARMIN_WEBHOOK_SECRET?.trim() || undefined;

  // Personal-only mode can run without OAuth client credentials.
  if (personalModeEnabled && personalApiKey && tokenSecret.length >= 16) {
    return {
      clientId: clientId || "personal-mode",
      clientSecret: clientSecret || "personal-mode",
      tokenSecret,
      redirectUri,
      webhookSecret,
      integrationEnabled: integrationEnabled || personalModeEnabled,
      personalModeEnabled,
      liveStreamingEnabled,
      workoutExportEnabled,
      personalApiKey,
    };
  }

  if (!clientId || !clientSecret || tokenSecret.length < 16) return null;

  return {
    clientId,
    clientSecret,
    tokenSecret,
    redirectUri,
    webhookSecret,
    integrationEnabled,
    personalModeEnabled,
    liveStreamingEnabled,
    workoutExportEnabled,
    personalApiKey,
  };
}

export function garminConfiguredForOauth(): boolean {
  const config = garminServerConfig();
  return Boolean(config && config.clientId !== "personal-mode" && config.integrationEnabled);
}

export function garminConfiguredForPersonal(): boolean {
  const config = garminServerConfig();
  return Boolean(config?.personalModeEnabled && config.personalApiKey);
}

/** Server-side checklist for UI copy — never returns secret values. */
export function garminConfigStatus(): GarminConfigStatus {
  const personalModeEnabled = process.env.GARMIN_PERSONAL_MODE_ENABLED === "true";
  const personalApiKey = process.env.GARMIN_PERSONAL_API_KEY?.trim() || "";
  const clientId = process.env.GARMIN_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.GARMIN_CLIENT_SECRET?.trim() || "";
  const integrationEnabled = process.env.GARMIN_INTEGRATION_ENABLED === "true";
  const explicitEncryption =
    (process.env.WEARABLE_TOKEN_ENCRYPTION_KEY?.trim()
      || process.env.GARMIN_TOKEN_SECRET?.trim()
      || process.env.WHOOP_TOKEN_SECRET?.trim()
      || "").length >= 16;
  const canDerive = personalApiKey.length >= 16;
  const encryptionOk = explicitEncryption || canDerive;

  const missing: GarminConfigGap[] = [];
  if (!personalApiKey) missing.push("personal_api_key");
  if (!personalModeEnabled) missing.push("personal_mode_flag");
  if (!encryptionOk) missing.push("encryption_key");
  if (!clientId || !clientSecret) missing.push("oauth_client");
  if (!integrationEnabled && !personalModeEnabled) missing.push("integration_flag");

  return {
    oauthReady: garminConfiguredForOauth(),
    personalReady: garminConfiguredForPersonal(),
    missing,
  };
}
