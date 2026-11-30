/**
 * Live wearable streaming bridge for camera-based training.
 *
 * True live samples require the Garmin Health Companion SDK on a native app
 * (Capacitor/Android/iOS). The browser cannot access the Companion SDK.
 *
 * This module defines the contract and a disconnected/no-op implementation so
 * camera analysis continues when wearables are unavailable.
 */

export type LiveSensorStatus =
  | "live"
  | "last_synchronized"
  | "synchronizing"
  | "disconnected"
  | "data_unavailable"
  | "stale";

export interface LiveSensorSample {
  metric: "heart_rate" | "respiration" | "stress" | "accelerometer" | "activity";
  value: number | null;
  unit: string;
  observedAt: string;
  quality: "high" | "medium" | "low" | "unknown";
}

export interface LiveWearableSession {
  id: string;
  status: LiveSensorStatus;
  startedAt: string;
  lastSampleAt: string | null;
  samples: LiveSensorSample[];
  message: string;
}

export interface CameraWearableTimelineEvent {
  at: string;
  source: "camera" | "wearable";
  kind: string;
  payload: Record<string, unknown>;
}

/** Align camera events and wearable samples by timestamp without inventing gaps. */
export function mergeSessionTimeline(
  cameraEvents: CameraWearableTimelineEvent[],
  wearableSamples: LiveSensorSample[],
): CameraWearableTimelineEvent[] {
  const wearableEvents: CameraWearableTimelineEvent[] = wearableSamples.map((sample) => ({
    at: sample.observedAt,
    source: "wearable",
    kind: sample.metric,
    payload: {
      value: sample.value,
      unit: sample.unit,
      quality: sample.quality,
    },
  }));
  return [...cameraEvents, ...wearableEvents].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export function classifyLiveStatus(input: {
  streaming: boolean;
  lastSampleAt: string | null;
  staleAfterMs?: number;
}): LiveSensorStatus {
  if (input.streaming && input.lastSampleAt) {
    const age = Date.now() - Date.parse(input.lastSampleAt);
    if (Number.isFinite(age) && age <= (input.staleAfterMs ?? 15_000)) return "live";
    return "stale";
  }
  if (input.streaming) return "synchronizing";
  if (input.lastSampleAt) return "last_synchronized";
  return "disconnected";
}

/**
 * Browser / PWA entrypoint — always unsupported for Companion SDK.
 * Native shells should replace this with an SDK-backed implementation.
 */
export async function startBrowserLiveWearableSession(): Promise<LiveWearableSession> {
  return {
    id: `unsupported-${Date.now()}`,
    status: "disconnected",
    startedAt: new Date().toISOString(),
    lastSampleAt: null,
    samples: [],
    message:
      "True live Garmin sensor streaming requires the authorized Health Companion SDK on Android/iOS. Cloud sync remains available; camera analysis continues without wearable samples.",
  };
}

export function liveHrZone(bpm: number | null, maxHr: number | null): number | null {
  if (bpm == null || maxHr == null || maxHr <= 0) return null;
  const pct = bpm / maxHr;
  if (pct < 0.6) return 1;
  if (pct < 0.7) return 2;
  if (pct < 0.8) return 3;
  if (pct < 0.9) return 4;
  return 5;
}
