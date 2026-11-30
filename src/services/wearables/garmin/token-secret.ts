import { createHash } from "node:crypto";

/**
 * Prefer an explicit wearable encryption secret. For Personal API-only setups
 * (no OAuth client), derive a stable secret from the Personal API key so linking
 * works without a separate WEARABLE_TOKEN_ENCRYPTION_KEY.
 */
export function resolveGarminTokenSecret(
  personalApiKey?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const explicit =
    env.WEARABLE_TOKEN_ENCRYPTION_KEY?.trim()
    || env.GARMIN_TOKEN_SECRET?.trim()
    || env.WHOOP_TOKEN_SECRET?.trim()
    || "";
  if (explicit.length >= 16) return explicit;
  const key = personalApiKey?.trim() ?? "";
  if (key.length >= 16) {
    return createHash("sha256").update(`tamreen-garmin-personal-v1:${key}`).digest("base64url");
  }
  return "";
}
