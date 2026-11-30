/**
 * Garmin Connect API client helpers.
 * Business tier is primarily push-based; pull/backfill endpoints are used when
 * the authorized access tier permits them (Enterprise / Personal).
 */

import { GarminHttpError } from "./auth";

export const GARMIN_WELLNESS_BASE = "https://apis.garmin.com/wellness-api/rest";
export const GARMIN_TRAINING_BASE = "https://apis.garmin.com/workout-service";
export const GARMIN_ACTIVITY_FILE_BASE = "https://apis.garmin.com/wellness-api/rest";

export async function garminAuthorizedGet(
  path: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  const url = path.startsWith("http") ? path : `${GARMIN_WELLNESS_BASE}${path}`;
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  if (response.status === 204) return null;
  if (!response.ok) {
    throw new GarminHttpError(response.status, `Garmin GET ${path} failed (${response.status}).`);
  }
  const text = await response.text();
  if (!text) return null;
  return JSON.parse(text) as unknown;
}

export async function garminAuthorizedFetchCallback(
  callbackUrl: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  // Ping mode: Garmin supplies a callback URL that must be fetched with the user token.
  const response = await fetchImpl(callbackUrl, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  if (!response.ok) {
    throw new GarminHttpError(response.status, `Garmin callback fetch failed (${response.status}).`);
  }
  return response.json();
}

/** Request historical backfill for a data type (Enterprise / when permitted). */
export async function requestGarminBackfill(input: {
  accessToken: string;
  type: "dailies" | "sleeps" | "activities" | "activityDetails" | "hrv";
  summaryStartTimeInSeconds: number;
  summaryEndTimeInSeconds: number;
}, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; status: number }> {
  const url = new URL(`${GARMIN_WELLNESS_BASE}/backfill/${input.type}`);
  url.searchParams.set("summaryStartTimeInSeconds", String(input.summaryStartTimeInSeconds));
  url.searchParams.set("summaryEndTimeInSeconds", String(input.summaryEndTimeInSeconds));
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${input.accessToken}` },
  });
  // 202 Accepted is typical for backfill; 409 means already requested.
  if (response.status === 202 || response.status === 200 || response.status === 409) {
    return { ok: true, status: response.status };
  }
  return { ok: false, status: response.status };
}

export async function deregisterGarminUser(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(`${GARMIN_WELLNESS_BASE}/user/registration`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok && response.status !== 404) {
    throw new GarminHttpError(response.status, `Garmin deregistration failed (${response.status}).`);
  }
}

export interface GarminWorkoutPayload {
  workoutName: string;
  description?: string;
  sport: string;
  steps: Array<Record<string, unknown>>;
}

/** Publish a structured workout via Training API when authorized. */
export async function publishGarminWorkout(
  accessToken: string,
  workout: GarminWorkoutPayload,
  fetchImpl: typeof fetch = fetch,
): Promise<{ workoutId: string }> {
  const response = await fetchImpl(`${GARMIN_TRAINING_BASE}/workout`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(workout),
  });
  const payload = await response.json().catch(() => ({})) as { workoutId?: string | number; id?: string | number };
  if (!response.ok) {
    throw new GarminHttpError(response.status, `Garmin workout publish failed (${response.status}).`);
  }
  const id = payload.workoutId ?? payload.id;
  if (id == null) throw new GarminHttpError(502, "Garmin workout publish returned no id.");
  return { workoutId: String(id) };
}

export async function deleteGarminWorkout(
  accessToken: string,
  externalWorkoutId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const response = await fetchImpl(`${GARMIN_TRAINING_BASE}/workout/${encodeURIComponent(externalWorkoutId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok && response.status !== 404) {
    throw new GarminHttpError(response.status, `Garmin workout delete failed (${response.status}).`);
  }
}
