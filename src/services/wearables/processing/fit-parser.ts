/**
 * FIT activity file helpers.
 *
 * Production parsing should use the official Garmin FIT SDK / a maintained
 * parser once FIT binary files are delivered. This module:
 * 1) validates FIT headers,
 * 2) accepts already-decoded JSON detail payloads from Garmin Activity API,
 * 3) never invents samples when the file is missing or unsupported.
 */

export interface FitParseResult {
  ok: boolean;
  code: string;
  session?: {
    sport?: string | null;
    startTime?: string | null;
    durationSeconds?: number | null;
    distanceM?: number | null;
    avgHeartRate?: number | null;
    maxHeartRate?: number | null;
    avgCadence?: number | null;
    avgPowerW?: number | null;
    elevationGainM?: number | null;
  };
  laps?: Array<{
    lapIndex: number;
    durationSeconds?: number | null;
    distanceM?: number | null;
    avgHeartRate?: number | null;
  }>;
  records?: Array<{
    timestamp?: string | null;
    heartRate?: number | null;
    latitude?: number | null;
    longitude?: number | null;
    speedMps?: number | null;
    cadence?: number | null;
    powerW?: number | null;
    altitudeM?: number | null;
  }>;
  device?: { manufacturer?: string | null; product?: string | null };
  warnings: string[];
}

const FIT_HEADER_SIZE = 14;

/** Basic .FIT header check (does not fully decode records). */
export function inspectFitHeader(buffer: ArrayBuffer | Uint8Array): FitParseResult {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < FIT_HEADER_SIZE) {
    return { ok: false, code: "too_short", warnings: ["FIT file shorter than header."] };
  }
  const headerSize = bytes[0];
  if (headerSize < 12) {
    return { ok: false, code: "bad_header", warnings: ["Invalid FIT header size."] };
  }
  const dataType = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (dataType !== ".FIT") {
    return { ok: false, code: "not_fit", warnings: [`Expected .FIT marker, found ${dataType}`] };
  }
  return {
    ok: true,
    code: "header_ok",
    warnings: [
      "Binary FIT body not fully decoded in this build. Use Activity API JSON details or add the official FIT SDK for sample-level parsing.",
    ],
  };
}

/** Normalize Garmin activityDetails JSON (already decoded) into a FitParseResult-like shape. */
export function parseGarminActivityDetailsJson(payload: unknown): FitParseResult {
  if (!payload || typeof payload !== "object") {
    return { ok: false, code: "empty", warnings: ["No activity detail payload."] };
  }
  const root = payload as Record<string, unknown>;
  const summary = (root.summary ?? root.activitySummary ?? root) as Record<string, unknown>;
  const samples = Array.isArray(root.samples)
    ? root.samples
    : Array.isArray(root.records)
      ? root.records
      : [];
  const lapsRaw = Array.isArray(root.laps) ? root.laps : [];

  const warnings: string[] = [];
  if (!samples.length) warnings.push("No time-series samples in detail payload.");

  const records = samples.slice(0, 20_000).map((sample) => {
    const row = sample as Record<string, unknown>;
    return {
      timestamp: row.startTime != null
        ? new Date(Number(row.startTime) * 1000).toISOString()
        : row.timestamp != null
          ? String(row.timestamp)
          : null,
      heartRate: row.heartRate != null ? Number(row.heartRate) : null,
      latitude: row.latitudeInDegree != null ? Number(row.latitudeInDegree) : null,
      longitude: row.longitudeInDegree != null ? Number(row.longitudeInDegree) : null,
      speedMps: row.speedMetersPerSecond != null ? Number(row.speedMetersPerSecond) : null,
      cadence: row.bikeCadenceInRPM != null
        ? Number(row.bikeCadenceInRPM)
        : row.stepsPerMinute != null
          ? Number(row.stepsPerMinute)
          : null,
      powerW: row.powerInWatts != null ? Number(row.powerInWatts) : null,
      altitudeM: row.elevationInMeters != null ? Number(row.elevationInMeters) : null,
    };
  });

  const laps = lapsRaw.map((lap, index) => {
    const row = lap as Record<string, unknown>;
    return {
      lapIndex: index,
      durationSeconds: row.durationInSeconds != null ? Number(row.durationInSeconds) : null,
      distanceM: row.distanceInMeters != null ? Number(row.distanceInMeters) : null,
      avgHeartRate: row.averageHeartRateInBeatsPerMinute != null
        ? Number(row.averageHeartRateInBeatsPerMinute)
        : null,
    };
  });

  return {
    ok: true,
    code: "json_details",
    session: {
      sport: summary.activityType != null ? String(summary.activityType) : null,
      startTime: summary.startTimeInSeconds != null
        ? new Date(Number(summary.startTimeInSeconds) * 1000).toISOString()
        : null,
      durationSeconds: summary.durationInSeconds != null ? Number(summary.durationInSeconds) : null,
      distanceM: summary.distanceInMeters != null ? Number(summary.distanceInMeters) : null,
      avgHeartRate: summary.averageHeartRateInBeatsPerMinute != null
        ? Number(summary.averageHeartRateInBeatsPerMinute)
        : null,
      maxHeartRate: summary.maxHeartRateInBeatsPerMinute != null
        ? Number(summary.maxHeartRateInBeatsPerMinute)
        : null,
      avgCadence: summary.averageRunningCadenceInStepsPerMinute != null
        ? Number(summary.averageRunningCadenceInStepsPerMinute)
        : null,
      avgPowerW: summary.averagePowerInWatts != null ? Number(summary.averagePowerInWatts) : null,
      elevationGainM: summary.elevationGainInMeters != null ? Number(summary.elevationGainInMeters) : null,
    },
    laps,
    records,
    device: {
      manufacturer: summary.deviceName != null ? String(summary.deviceName) : "Garmin",
      product: summary.deviceName != null ? String(summary.deviceName) : null,
    },
    warnings,
  };
}
