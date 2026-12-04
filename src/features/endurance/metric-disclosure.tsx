"use client";

import { useState } from "react";
import type { DetailLevel, ExperienceTier, MetricKey } from "@/services/training/logging-disclosure";
import { isMetricVisible } from "@/services/training/logging-disclosure";

const STORAGE_PREFIX = "tamreen-log-detail:";

function readStoredDetail(sport: string): DetailLevel | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${sport}`);
    if (raw === "essential" || raw === "standard" || raw === "advanced") return raw;
  } catch {
    // ignore
  }
  return null;
}

export function useLoggingDetail(sport: string, experience: ExperienceTier = "intermediate") {
  const [expanded, setExpanded] = useState(false);
  const [override, setOverride] = useState<DetailLevel | null>(() => readStoredDetail(sport));

  function remember(level: DetailLevel) {
    setOverride(level);
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${sport}`, level);
    } catch {
      // ignore
    }
  }

  function visible(metric: MetricKey) {
    return isMetricVisible(sport, metric, experience, { override, expanded });
  }

  return { expanded, setExpanded, override, remember, visible, experience };
}

export function MetricDisclosureControls({
  detail,
}: {
  detail: ReturnType<typeof useLoggingDetail>;
}) {
  const current =
    detail.override
    ?? (detail.experience === "beginner"
      ? "essential"
      : detail.experience === "advanced" || detail.experience === "elite"
        ? "advanced"
        : "standard");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button className="btn btn-ghost btn-sm min-h-11" type="button" onClick={() => detail.setExpanded((value) => !value)}>
        {detail.expanded ? "Hide extra metrics" : "More metrics"}
      </button>
      <label className="text-sm text-muted">
        Detail
        <select
          className="ml-2"
          value={current}
          onChange={(event) => detail.remember(event.target.value as DetailLevel)}
        >
          <option value="essential">Essential</option>
          <option value="standard">Standard</option>
          <option value="advanced">Advanced</option>
        </select>
      </label>
    </div>
  );
}
